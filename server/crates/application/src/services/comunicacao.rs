//! Comunicação com hóspedes e equipe — dispatcher da matriz, worker da
//! fila persistente, automações (FNRH/check-out/pesquisa/cobrança) e
//! reputação (avaliações, NPS). Senders são `Emissor` plugáveis — sem
//! credenciais configuradas o item falha e volta pra fila com backoff,
//! sem derrubar nada.

use std::fmt::Write;
use std::sync::Arc;

use crate::actor::Ator;
use chrono::{DateTime, Duration, Utc};
use clarituz_domain::entities::*;
use clarituz_domain::enums::{CanalEnvio, StatusAvaliacao, StatusEnvio, StatusReserva};
use clarituz_domain::error::DomainError;
use clarituz_domain::events::{Aviso, TipoAviso};
use clarituz_domain::ports::*;
use clarituz_domain::value_objects::telefone;
use clarituz_shared::money;

use crate::dto::RespostaAvaliacaoInput;
use crate::error::AppResult;

const MAX_LOTE: i64 = 50;
const LEMBRETE_DIAS: i64 = 3;
const EXPIRAR_AVALIACAO_DIAS: i64 = 14;

// -- pós-reserva: comunicação transacional ------------------------------------

/// Mensagem de reserva registrada aguardando pagamento/análise.
pub const TPL_RESERVA_AGUARDANDO: &str = "reserva_aguardando";
/// Confirmação efetiva da reserva (uma única vez por transição real).
pub const TPL_RESERVA_CONFIRMADA: &str = "reserva_confirmada";
/// Aviso de cancelamento (manual ou hold expirado).
pub const TPL_RESERVA_CANCELADA: &str = "reserva_cancelada";
/// Versão dos templates pós-reserva — bump ao mudar texto/campos.
const VERSAO_POS_RESERVA: i32 = 1;
/// Prefixo dos templates transacionais de reserva — marca quais itens
/// passam por verificação de estado pré-envio e tratamento de ambiguidade.
const TPL_POS_RESERVA_PREFIX: &str = "reserva_";
/// Janela mínima entre reenvios manuais da mesma reserva.
const REENVIO_JANELA_SEG: i64 = 120;

/// Resultado do processamento de um item da fila — distingue envio
/// aceito de supressão por verificação pré-envio.
enum OutcomeEnvio {
    /// Provedor aceitou — `provider_msg_id` quando devolvido.
    Enviado(Option<String>),
    /// Intenção obsoleta ou destino inválido — item vira 'suprimido'.
    Suprimido(String),
}

/// Roteamento pós-resposta da avaliação — a rota decide o efeito
/// (atendimento privado na crítica; link do Google no promotor).
pub struct AvaliacaoFeedback {
    pub reserva: ReservaAuto,
    pub critica: bool,
    pub promotor: bool,
}

pub struct ComunicacaoService {
    fila: Arc<dyn FilaEnvioRepository>,
    push: Arc<dyn PushRepository>,
    avaliacoes: Arc<dyn AvaliacaoRepository>,
    automacao: Arc<dyn AutomacaoRepository>,
    emissores: Vec<Arc<dyn Emissor>>,
    eventos: Arc<dyn EventoPublisher>,
    /// Base pública dos links de hóspede — ex.: https://espiritodomar.up.railway.app
    site_base: String,
    /// URL pública da API + segredo do link de descadastro (art. 8º LGPD).
    api_base: Option<String>,
    link_secret: String,
    pousada: String,
    lgpd: Arc<dyn LgpdRepository>,
    campanhas: Arc<dyn CampanhaRepository>,
    marca_pdf: Arc<super::marca_pdf::MarcaPdfService>,
    /// Seleção explícita do provedor WhatsApp — `None` em testes legados.
    com_resolver: Option<Arc<dyn ComunicacaoResolver>>,
}

impl ComunicacaoService {
    #[allow(clippy::too_many_arguments)]
    pub fn new(
        fila: Arc<dyn FilaEnvioRepository>,
        push: Arc<dyn PushRepository>,
        avaliacoes: Arc<dyn AvaliacaoRepository>,
        automacao: Arc<dyn AutomacaoRepository>,
        emissores: Vec<Arc<dyn Emissor>>,
        eventos: Arc<dyn EventoPublisher>,
        site_base: &str,
        api_base: Option<String>,
        link_secret: String,
        pousada: String,
        lgpd: Arc<dyn LgpdRepository>,
        campanhas: Arc<dyn CampanhaRepository>,
        com_resolver: Option<Arc<dyn ComunicacaoResolver>>,
        marca_pdf: Arc<super::marca_pdf::MarcaPdfService>,
    ) -> Self {
        Self {
            fila,
            push,
            avaliacoes,
            automacao,
            emissores,
            eventos,
            site_base: site_base.trim_end_matches('/').into(),
            api_base: api_base.map(|u| u.trim_end_matches('/').to_string()),
            link_secret,
            pousada,
            lgpd,
            campanhas,
            com_resolver,
            marca_pdf,
        }
    }

    // ------------------------------------------------------------------
    // dispatcher: evento interno → canais externos conforme a matriz
    // ------------------------------------------------------------------

    /// Avisa a equipe por todos os canais que a matriz marca para o evento.
    /// `inbox` publica um Aviso no EventBus (vira notificacao interna + SSE).
    pub async fn avisar_equipe(
        &self,
        evento: &str,
        assunto: &str,
        mensagem: &str,
        idreserva: Option<i64>,
    ) -> AppResult<()> {
        for regra in self.fila.regras_do_evento(evento).await? {
            match regra.canal {
                // Canais de hóspede — alerta interno não sai por eles.
                CanalEnvio::Whatsapp | CanalEnvio::Sms => {}
                CanalEnvio::Inbox => {
                    let mut aviso = Aviso::novo(TipoAviso::Info, assunto, mensagem)
                        .dados(serde_json::json!({"idreserva": idreserva}));
                    aviso.ate_nivel = regra.papel;
                    self.eventos.avisar(aviso);
                }
                CanalEnvio::Email => {
                    self.fila
                        .enfileirar(NovoEnvio {
                            canal: CanalEnvio::Email,
                            destino: format!("papel:{}", regra.papel),
                            template: "alerta_equipe".into(),
                            payload: serde_json::json!({
                                "assunto": assunto,
                                "html": Self::html_equipe(assunto, mensagem, &self.pousada),
                            }),
                            idreserva,
                            idcliente: None,
                            idfuncionario: None,
                            agendado_para: Utc::now(),
                        })
                        .await?;
                }
                CanalEnvio::Push => {
                    for sub in self.push.por_papel(regra.papel).await? {
                        self.fila
                            .enfileirar(NovoEnvio {
                                canal: CanalEnvio::Push,
                                destino: sub.endpoint.clone(),
                                template: "alerta_equipe".into(),
                                payload: serde_json::json!({"titulo": assunto}),
                                idreserva,
                                idcliente: None,
                                idfuncionario: Some(sub.idfuncionario),
                                agendado_para: Utc::now(),
                            })
                            .await?;
                    }
                }
            }
        }
        Ok(())
    }

    // ------------------------------------------------------------------
    // worker — drena a fila (chamado pelo tokio task no boot)
    // ------------------------------------------------------------------

    pub async fn drenar_fila(&self) -> AppResult<u32> {
        let itens = self.fila.proximos(Utc::now(), MAX_LOTE).await?;
        let mut processados = 0;
        for item in itens {
            processados += 1;
            match self.enviar_item(&item).await {
                Ok(OutcomeEnvio::Enviado(provider_id)) => {
                    self.fila.marcar_enviado(item.id, provider_id).await?;
                }
                Ok(OutcomeEnvio::Suprimido(motivo)) => {
                    self.fila.marcar_suprimido(item.id, &motivo).await?;
                    tracing::info!(id = item.id, motivo = %motivo, "fila_envio: suprimido");
                }
                Err(e) => {
                    // Sem resposta do provedor em template transacional de
                    // reserva: o envio pode ter chegado — resultado ambíguo
                    // vira 'desconhecido' (nunca retry cego; reconciliação
                    // ou reenvio manual auditado).
                    if e == DomainError::Infra
                        && matches!(item.canal, CanalEnvio::Whatsapp | CanalEnvio::Sms)
                        && (item.template.starts_with(TPL_POS_RESERVA_PREFIX)
                            || item.template == "atendimento_wa_resposta")
                    {
                        self.fila
                            .marcar_desconhecido(item.id, &e.to_string())
                            .await?;
                        tracing::warn!(id = item.id, "fila_envio: resultado ambíguo");
                    } else {
                        let backoff = 60i64 * (1 << item.tentativas.min(5));
                        self.fila
                            .marcar_falha(item.id, &e.to_string(), backoff)
                            .await?;
                        tracing::warn!(id = item.id, erro = %e, "fila_envio: falha");
                    }
                }
            }
        }
        Ok(processados)
    }

    async fn enviar_item(&self, item: &ItemFila) -> Result<OutcomeEnvio, DomainError> {
        if item.template == "atendimento_wa_resposta" {
            if item.payload["janela_ate"].as_i64().unwrap_or_default() <= Utc::now().timestamp() {
                return Ok(OutcomeEnvio::Suprimido(
                    "Janela de resposta encerrada.".into(),
                ));
            }
            let phone = std::env::var("WHATSAPP_PHONE_ID").ok();
            if item.provedor.as_deref() != Some("meta")
                || phone.as_deref().filter(|v| !v.is_empty()) != item.payload["phone_id"].as_str()
                || phone.is_none()
            {
                return Ok(OutcomeEnvio::Suprimido(
                    "Conta de WhatsApp não conferida.".into(),
                ));
            }
        }
        if item.canal == CanalEnvio::Email && self.fila.email_suprimido(&item.destino).await? {
            return Ok(OutcomeEnvio::Suprimido(
                "destino suprimido (bounce/complaint)".into(),
            ));
        }
        // Templates pós-reserva: o estado pode ter transitado entre o
        // enfileiramento e o envio — pendência vira 'suprimido' quando a
        // confirmação (ou cancelamento) já ocorreu; opt-in e telefone do
        // hóspede são re-checados na hora do disparo.
        if item.template.starts_with(TPL_POS_RESERVA_PREFIX) {
            if let Some(motivo) = self.motivo_supressao(item).await? {
                return Ok(OutcomeEnvio::Suprimido(motivo));
            }
        }
        // LGPD: opt-out suprime templates não-transacionais (pesquisa,
        // campanhas) — o operacional da estadia continua.
        let mut payload = item.payload.clone();
        if let Some(idc) = item.idcliente {
            if crate::services::lgpd::TEMPLATES_SUPRIMIVEIS.contains(&item.template.as_str()) {
                if self.lgpd.cliente_opt_out(idc).await? {
                    return Ok(OutcomeEnvio::Suprimido("opt-out LGPD".into()));
                }
                // Todo e-mail suprimível carrega o link de descadastro
                // assinado (art. 8º — revogação tão fácil quanto o consent).
                if let Some(f) = self.footer_descadastro(idc) {
                    if let Some(html) = payload.get_mut("html").and_then(|h| h.as_str()) {
                        payload["html"] = serde_json::Value::String(format!("{html}{f}"));
                    }
                }
            }
        }
        // WhatsApp/SMS/E-mail: seleção explícita — provedor gravado no
        // item tem precedência; quando vazio, o resolver decide e o
        // resultado é persistido pra que retries nunca troquem de conta.
        if matches!(
            item.canal,
            CanalEnvio::Whatsapp | CanalEnvio::Sms | CanalEnvio::Email
        ) {
            if let Some(resolver) = &self.com_resolver {
                let r = match item.canal {
                    CanalEnvio::Whatsapp => resolver.whatsapp(item.provedor.as_deref()).await?,
                    CanalEnvio::Sms => resolver.sms(item.provedor.as_deref()).await?,
                    _ => resolver.email(item.provedor.as_deref()).await?,
                };
                if item.provedor.is_none() {
                    self.fila
                        .vincular_provedor(item.id, &r.provedor, r.idintegracao)
                        .await?;
                }
                return r
                    .emissor
                    .enviar(&item.destino, &item.template, &payload)
                    .await
                    .map(OutcomeEnvio::Enviado);
            }
        }
        let emissor = self
            .emissores
            .iter()
            .find(|e| e.canal() == item.canal)
            .ok_or_else(|| DomainError::regra("canal sem emissor configurado"))?;
        emissor
            .enviar(&item.destino, &item.template, &payload)
            .await
            .map(OutcomeEnvio::Enviado)
    }

    /// Verificação pré-envio dos templates pós-reserva — devolve o motivo
    /// quando a intenção virou obsoleta/inválida (`Some` = suprimir).
    async fn motivo_supressao(&self, item: &ItemFila) -> Result<Option<String>, DomainError> {
        let Some(idr) = item.idreserva else {
            return Ok(Some("sem reserva associada".into()));
        };
        let Some(snap) = self.automacao.reserva_pos_reserva(idr).await? else {
            return Ok(Some("reserva não encontrada".into()));
        };
        if matches!(item.canal, CanalEnvio::Whatsapp | CanalEnvio::Sms) {
            if !snap.whatsapp_optin {
                return Ok(Some(
                    "hóspede não autorizou mensagens transacionais no celular".into(),
                ));
            }
            if telefone::normalizar_whatsapp(&item.destino).is_none() {
                return Ok(Some("telefone do hóspede inválido".into()));
            }
        }
        let obsoleto = match item.template.as_str() {
            // Aguardando pagamento/análise só vale enquanto a reserva segue
            // pendente e sem pagamento liquidado.
            TPL_RESERVA_AGUARDANDO => {
                snap.status != StatusReserva::Pendente || snap.pago_centavos > 0
            }
            TPL_RESERVA_CONFIRMADA => snap.status == StatusReserva::Cancelada,
            TPL_RESERVA_CANCELADA => snap.status != StatusReserva::Cancelada,
            _ => false,
        };
        Ok(obsoleto.then(|| {
            let lbl = match snap.status {
                StatusReserva::Pendente => "pendente",
                StatusReserva::Iniciada => "em estadia",
                StatusReserva::Cancelada => "cancelada",
                StatusReserva::Finalizada => "finalizada",
            };
            format!(
                "estado mudou após enfileirar (status {lbl}, pago ¢{})",
                snap.pago_centavos
            )
        }))
    }

    /// Marcos de entrega/leitura — chamados pelo webhook Z-API.
    pub async fn marcar_entrega(&self, provedor: &str, provider_msg_id: &str) -> AppResult<u64> {
        Ok(self.fila.marcar_entrega(provedor, provider_msg_id).await?)
    }
    pub async fn marcar_lido(&self, provedor: &str, provider_msg_id: &str) -> AppResult<u64> {
        Ok(self.fila.marcar_lido(provedor, provider_msg_id).await?)
    }

    /// Rodapé LGPD com link de descadastro assinado (HMAC `lgpd:{id}`).
    fn footer_descadastro(&self, idcliente: i64) -> Option<String> {
        use hmac::{Hmac, Mac};
        use sha2::Sha256;
        let base = self.api_base.as_deref()?;
        let mut mac = Hmac::<Sha256>::new_from_slice(self.link_secret.as_bytes()).ok()?;
        mac.update(format!("lgpd:{idcliente}").as_bytes());
        let sig = hex::encode(mac.finalize().into_bytes());
        Some(format!(
            "<hr style='margin-top:24px;border:none;border-top:1px solid #eee'>\
             <p style='font-size:11px;color:#999'>Não quer mais receber estas \
             mensagens? <a href='{base}/api/v1/publico/lgpd/descadastrar?c={idcliente}&s={sig}'>\
             Descadastrar</a></p>"
        ))
    }

    // ------------------------------------------------------------------
    // automações — rodadas diárias (cron no boot, mesma técnica do sweeper)
    // ------------------------------------------------------------------

    /// Rodada do agendador: lembretes FNRH (-24h), check-out (dia),
    /// pesquisa pós-estadia, reenvio +3d e expiração de pendências.
    pub async fn rodar_lembretes(&self) -> AppResult<()> {
        let amanha = (Utc::now() + Duration::days(1)).date_naive();
        let hoje = Utc::now().date_naive();

        // FNRH — check-in amanhã, pré-ficha pendente, ainda não lembrado.
        for r in self.automacao.checkins_sem_fnrh(amanha).await? {
            if self
                .automacao
                .existe_envio(r.idreserva, "lembrete_fnrh", CanalEnvio::Email)
                .await?
            {
                continue;
            }
            self.enviar_fnrh(&r, "lembrete_fnrh").await;
        }

        // Check-out — no dia, ainda iniciada.
        for r in self.automacao.checkouts_do_dia(hoje).await? {
            if self
                .automacao
                .existe_envio(r.idreserva, "lembrete_checkout", CanalEnvio::Email)
                .await?
            {
                continue;
            }
            self.enviar_checkout(&r).await;
        }

        // Pesquisa — finalizadas recentemente sem avaliação.
        let desde = Utc::now() - Duration::days(1);
        for r in self.automacao.finalizadas_sem_avaliacao(desde).await? {
            match self
                .avaliacoes
                .criar(r.idreserva, r.idcliente, "direto")
                .await
            {
                Ok(av) => {
                    self.enviar_pesquisa(&r, &av, false).await;
                }
                Err(e) => {
                    tracing::warn!(idreserva = r.idreserva, erro = %e, "avaliação: criar falhou");
                }
            }
        }

        // Lembrete +3d para pendentes.
        let limite = Utc::now() - Duration::days(LEMBRETE_DIAS);
        for av in self.avaliacoes.pendentes_lembrete(limite).await? {
            if let Ok(Some(r)) = self.reserva_auto(av.idreserva).await {
                self.enviar_pesquisa(&r, &av, true).await;
            }
            self.avaliacoes.marcar_lembrete(av.id).await?;
        }

        // Expira pendências antigas — NPS não conta o que nunca respondeu.
        let expira = Utc::now() - Duration::days(EXPIRAR_AVALIACAO_DIAS);
        for av in self.avaliacoes.pendentes_expirar(expira).await? {
            self.avaliacoes.expirar(av.id).await?;
        }

        Ok(())
    }

    async fn reserva_auto(&self, idreserva: i64) -> Result<Option<ReservaAuto>, DomainError> {
        // Reuso: o repositório de automação resolve por token; aqui a
        // avaliação já traz idreserva — busca via consulta direta do repo.
        self.automacao.reserva_por_id(idreserva).await
    }

    // ------------------------------------------------------------------
    // envio direto ao hóspede (também usável por rotas manuais)
    // ------------------------------------------------------------------

    /// Link público da pré-ficha — menu "2-Check-in" e reenvios manuais.
    pub fn link_fnrh(&self, r: &ReservaAuto) -> Option<String> {
        r.token_publico
            .map(|t| format!("{}/fnrh#{}", self.site_base, t))
    }

    /// Link da pré-ficha — chamado na confirmação da reserva e no cron.
    /// Monta o link público e enfileira. Retorna quantas mensagens
    /// entraram na fila (0 quando a reserva não tem token público).
    pub async fn enviar_fnrh(&self, r: &ReservaAuto, template: &str) -> usize {
        let Some(token) = r.token_publico else {
            return 0;
        };
        let link = format!("{}/fnrh#{}", self.site_base, token);
        let corpo = serde_json::json!({
            "assunto": format!("Complete sua ficha de hospedagem — {}", self.pousada),
            "html": self.html_fnrh(r, &link),
            "tipo": "texto",
            "texto": format!(
                "Olá, {}! Complete sua ficha de hospedagem antes do check-in ({}): {}",
                primeiro_nome(&r.cliente_nome),
                r.entradaprevista.format("%d/%m"),
                link
            ),
        });
        self.enfileirar_hospede(r, template, corpo).await
    }

    async fn enviar_checkout(&self, r: &ReservaAuto) {
        let Some(token) = r.token_publico else { return };
        let link = format!("{}/checkout-online#{}", self.site_base, token);
        let corpo = serde_json::json!({
            "assunto": format!("Lembrete de check-out — {}", self.pousada),
            "html": self.html_checkout(r, &link),
            "tipo": "texto",
            "texto": format!(
                "Olá, {}! Seu check-out é hoje — libere o quarto até o horário combinado: {}",
                primeiro_nome(&r.cliente_nome),
                link
            ),
        });
        self.enfileirar_hospede(r, "lembrete_checkout", corpo).await;
    }

    /// Cobrança — recepção dispara manualmente com o link de pagamento.
    pub async fn enviar_cobranca(&self, r: &ReservaAuto, link_pagamento: &str) {
        let corpo = serde_json::json!({
            "assunto": format!("Pagamento da sua reserva — {}", self.pousada),
            "html": self.html_cobranca(r, link_pagamento),
            "tipo": "texto",
            "texto": format!(
                "Olá, {}! Para confirmar sua reserva, pague por aqui: {}",
                primeiro_nome(&r.cliente_nome),
                link_pagamento
            ),
        });
        self.enfileirar_hospede(r, "cobranca", corpo).await;
    }

    /// Pesquisa pós-estadia — link único por avaliação (token próprio).
    pub async fn enviar_pesquisa(&self, r: &ReservaAuto, av: &Avaliacao, lembrete: bool) {
        let link = format!("{}/avaliacao#{}", self.site_base, av.token);
        let assunto = if lembrete {
            format!("Como foi sua estadia? — {}", self.pousada)
        } else {
            format!(
                "Obrigado pela estadia, {}! — {}",
                primeiro_nome(&r.cliente_nome),
                self.pousada
            )
        };
        let corpo = serde_json::json!({
            "assunto": assunto,
            "html": self.html_pesquisa(r, &link, lembrete),
            "tipo": "texto",
            "texto": format!(
                "Olá, {}! Conte em 1 minuto como foi sua estadia: {}",
                primeiro_nome(&r.cliente_nome),
                link
            ),
        });
        // Pesquisa usa template próprio do lembrete pra dedup separado.
        let template = if lembrete {
            "pesquisa_lembrete"
        } else {
            "pesquisa"
        };
        self.enfileirar_hospede(r, template, corpo).await;
        let _ = self.avaliacoes.marcar_enviada(av.id).await;
    }

    /// Enfileira para e-mail + WhatsApp do hóspede (supressão checada no envio).
    /// WhatsApp texto livre pra um telefone — usado por mensagens
    /// agendadas de atendimento e respostas determinísticas (menu).
    pub async fn enviar_whatsapp_texto(
        &self,
        destino: &str,
        texto: &str,
        agendado_para: DateTime<Utc>,
        idreserva: Option<i64>,
        idcliente: Option<i64>,
    ) -> AppResult<()> {
        self.fila
            .enfileirar(NovoEnvio {
                canal: CanalEnvio::Whatsapp,
                destino: destino.to_string(),
                template: "atendimento_msg".into(),
                payload: serde_json::json!({"tipo": "texto", "texto": texto}),
                idreserva,
                idcliente,
                idfuncionario: None,
                agendado_para,
            })
            .await?;
        Ok(())
    }

    /// Enfileira nos canais disponíveis do hóspede. Retorna quantas
    /// mensagens entraram na fila — o envio manual usa isso pra não
    /// responder sucesso quando nenhuma foi gravada.
    async fn enfileirar_hospede(
        &self,
        r: &ReservaAuto,
        template: &str,
        corpo: serde_json::Value,
    ) -> usize {
        let agora = Utc::now();
        let mut enfileiradas = 0usize;
        if let Some(email) = &r.cliente_email {
            match self
                .fila
                .enfileirar(NovoEnvio {
                    canal: CanalEnvio::Email,
                    destino: email.clone(),
                    template: template.into(),
                    payload: corpo.clone(),
                    idreserva: Some(r.idreserva),
                    idcliente: Some(r.idcliente),
                    idfuncionario: None,
                    agendado_para: agora,
                })
                .await
            {
                Ok(_) => enfileiradas += 1,
                Err(e) => tracing::warn!(
                    idreserva = r.idreserva,
                    erro = %e,
                    "comunicação: enfileirar e-mail falhou"
                ),
            }
        }
        // WhatsApp só com consentimento transacional gravado — e-mail
        // continua sendo o canal default quando o hóspede não optou.
        if r.whatsapp_optin {
            if let Some(fone) = &r.cliente_telefone {
                match self
                    .fila
                    .enfileirar(NovoEnvio {
                        canal: CanalEnvio::Whatsapp,
                        destino: fone.clone(),
                        template: template.into(),
                        payload: corpo.clone(),
                        idreserva: Some(r.idreserva),
                        idcliente: Some(r.idcliente),
                        idfuncionario: None,
                        agendado_para: agora,
                    })
                    .await
                {
                    Ok(_) => enfileiradas += 1,
                    Err(e) => tracing::warn!(
                        idreserva = r.idreserva,
                        erro = %e,
                        "comunicação: enfileirar WhatsApp falhou"
                    ),
                }
            }
        }
        enfileiradas
    }

    // ------------------------------------------------------------------
    // comunicação transacional pós-reserva
    // ------------------------------------------------------------------

    /// Reserva persistida pelo site — chamado pós-commit pelo serviço de
    /// reservas. Enfileira o aviso de pendência (pagamento/análise) de
    /// acordo com o estado atual; rollback da reserva nunca chega aqui.
    pub async fn sinalizar_reserva_criada(&self, idreserva: i64) -> AppResult<()> {
        let Some(snap) = self.automacao.reserva_pos_reserva(idreserva).await? else {
            return Ok(());
        };
        match snap.status {
            StatusReserva::Pendente => {
                self.enfileirar_pos_reserva(&snap, TPL_RESERVA_AGUARDANDO)
                    .await
            }
            // Criada já efetiva (ex.: pagamento no local confirmado na
            // recepção) — vai direto a confirmação.
            StatusReserva::Iniciada | StatusReserva::Finalizada => {
                self.enfileirar_pos_reserva(&snap, TPL_RESERVA_CONFIRMADA)
                    .await
            }
            StatusReserva::Cancelada => Ok(()),
        }
    }

    /// Transição real para confirmada — chamada só quando a evidência é
    /// backend-validada (pagamento liquidado, confirmação manual). A
    /// `dedup_key` garante exatamente uma confirmação por reserva/canal;
    /// chamadas repetidas (webhook duplicado, conciliação) são no-ops.
    pub async fn sinalizar_reserva_confirmada(&self, idreserva: i64) -> AppResult<()> {
        let Some(snap) = self.automacao.reserva_pos_reserva(idreserva).await? else {
            return Ok(());
        };
        if snap.status == StatusReserva::Cancelada {
            return Ok(());
        }
        // Pendência ainda na fila ficou obsoleta — suprime antes de
        // enfileirar a confirmação (ordem: suprimir → enfileirar).
        let _ = self
            .fila
            .suprimir_pendentes(idreserva, &[TPL_RESERVA_AGUARDANDO], "reserva confirmada")
            .await?;
        self.enfileirar_pos_reserva(&snap, TPL_RESERVA_CONFIRMADA)
            .await
    }

    /// Cancelamento manual ou hold expirado — suprime pendências e
    /// enfileira o aviso uma única vez.
    pub async fn sinalizar_reserva_cancelada(&self, idreserva: i64) -> AppResult<()> {
        let Some(snap) = self.automacao.reserva_pos_reserva(idreserva).await? else {
            return Ok(());
        };
        if snap.status != StatusReserva::Cancelada {
            return Ok(());
        }
        let _ = self
            .fila
            .suprimir_pendentes(
                idreserva,
                &[TPL_RESERVA_AGUARDANDO, TPL_RESERVA_CONFIRMADA],
                "reserva cancelada",
            )
            .await?;
        self.enfileirar_pos_reserva(&snap, TPL_RESERVA_CANCELADA)
            .await
    }

    /// Enfileira o template pós-reserva para os canais do hóspede —
    /// e-mail sempre que houver endereço; WhatsApp somente com o
    /// consentimento transacional gravado (re-checado no envio).
    async fn enfileirar_pos_reserva(&self, r: &ReservaPosReserva, template: &str) -> AppResult<()> {
        let corpo = self.corpo_pos_reserva(r, template);
        let agora = Utc::now();
        if let Some(email) = &r.cliente_email {
            self.fila
                .enfileirar_dedup(
                    &NovoEnvio {
                        canal: CanalEnvio::Email,
                        destino: email.clone(),
                        template: template.into(),
                        payload: corpo.clone(),
                        idreserva: Some(r.idreserva),
                        idcliente: Some(r.idcliente),
                        idfuncionario: None,
                        agendado_para: agora,
                    },
                    &dedup_pos_reserva(r.idreserva, template, CanalEnvio::Email),
                    VERSAO_POS_RESERVA,
                )
                .await?;
        }
        if r.whatsapp_optin {
            if let Some(fone) = &r.cliente_telefone {
                // Normaliza já na intenção (DDI) — inválido entra como veio
                // e a verificação pré-envio suprime com motivo auditável.
                let destino = telefone::normalizar_whatsapp(fone).unwrap_or_else(|| fone.clone());
                self.fila
                    .enfileirar_dedup(
                        &NovoEnvio {
                            canal: CanalEnvio::Whatsapp,
                            destino: destino.clone(),
                            template: template.into(),
                            payload: corpo,
                            idreserva: Some(r.idreserva),
                            idcliente: Some(r.idcliente),
                            idfuncionario: None,
                            agendado_para: agora,
                        },
                        &dedup_pos_reserva(r.idreserva, template, CanalEnvio::Whatsapp),
                        VERSAO_POS_RESERVA,
                    )
                    .await?;
                // SMS: mesma janela de consentimento (mensagem no celular);
                // o toggle por evento da integração decide se o canal
                // entra — custo por segmento, opt-in do operador, texto
                // compacto próprio (versão WhatsApp estouraria o teto).
                if let Some(com) = &self.com_resolver {
                    if com.sms_evento_ativo(template).await.unwrap_or(false) {
                        let texto_sms = self.texto_sms_pos_reserva(r, template);
                        self.fila
                            .enfileirar_dedup(
                                &NovoEnvio {
                                    canal: CanalEnvio::Sms,
                                    destino,
                                    template: template.into(),
                                    payload: serde_json::json!({"texto": texto_sms}),
                                    idreserva: Some(r.idreserva),
                                    idcliente: Some(r.idcliente),
                                    idfuncionario: None,
                                    agendado_para: agora,
                                },
                                &dedup_pos_reserva(r.idreserva, template, CanalEnvio::Sms),
                                VERSAO_POS_RESERVA,
                            )
                            .await?;
                    }
                }
            }
        }
        Ok(())
    }

    /// Texto compacto do SMS pós-reserva — essencial + link, sem
    /// acentos quando dá (GSM-7 cabe mais; o teto de segmentos é
    /// enforce pelo emissor).
    fn texto_sms_pos_reserva(&self, r: &ReservaPosReserva, template: &str) -> String {
        let link = self
            .link_portal(r)
            .unwrap_or_else(|| self.site_base.clone());
        match template {
            TPL_RESERVA_CONFIRMADA => format!(
                "{}: reserva #{} CONFIRMADA! Check-in {}, check-out {}. Detalhes: {}",
                self.pousada,
                r.idreserva,
                r.entradaprevista.format("%d/%m"),
                r.saidaprevista.format("%d/%m"),
                link,
            ),
            TPL_RESERVA_CANCELADA => format!(
                "{}: reserva #{} cancelada. Detalhes: {}",
                self.pousada, r.idreserva, link,
            ),
            _ => format!(
                "{}: recebemos sua reserva #{} (check-in {}). Acompanhe: {}",
                self.pousada,
                r.idreserva,
                r.entradaprevista.format("%d/%m"),
                link,
            ),
        }
    }

    /// Histórico de comunicações da reserva — seção "Comunicações" do
    /// detalhe (qualquer ator autenticado; o item já é registro do CRM).
    pub async fn comunicacoes_reserva(
        &self,
        _ator: &Ator,
        idreserva: i64,
    ) -> AppResult<Vec<ItemFila>> {
        Ok(self.fila.por_reserva(idreserva).await?)
    }

    /// Reenvio manual — admin, limitado e auditado. O item original é
    /// preservado; o reenvio cria um NOVO item (`dedup :re{id}`) com
    /// ciclo de vida próprio — nunca sobrescreve a tentativa anterior.
    /// Item 'desconhecido' exige justamente esta decisão do operador
    /// após reconciliar com o provedor.
    pub async fn reenviar_comunicacao(
        &self,
        ator: &Ator,
        idreserva: i64,
        item_id: i64,
    ) -> AppResult<ItemFila> {
        ator.exigir_admin()?;
        let Some(item) = self.fila.buscar(item_id).await? else {
            return Err(DomainError::nao_encontrado("Comunicação não encontrada.").into());
        };
        if item.idreserva != Some(idreserva) {
            return Err(DomainError::validacao("Item não pertence à reserva.").into());
        }
        if matches!(item.status, StatusEnvio::Pendente | StatusEnvio::Enviando) {
            return Err(DomainError::regra("Comunicação ainda em processamento.").into());
        }
        if self
            .fila
            .reenvios_recentes(idreserva, REENVIO_JANELA_SEG)
            .await?
            >= 1
        {
            return Err(DomainError::regra(
                "Reenvio manual recente — aguarde antes de tentar novamente.",
            )
            .into());
        }
        let base = item.dedup_key.clone().unwrap_or_else(|| {
            format!(
                "pos:{}:{}:{}:v{}",
                idreserva,
                item.template,
                canal_rotulo(item.canal),
                item.template_versao
            )
        });
        let Some(novo_id) = self
            .fila
            .enfileirar_dedup(
                &NovoEnvio {
                    canal: item.canal,
                    destino: item.destino.clone(),
                    template: item.template.clone(),
                    payload: item.payload.clone(),
                    idreserva: Some(idreserva),
                    idcliente: item.idcliente,
                    idfuncionario: Some(ator.id),
                    agendado_para: Utc::now(),
                },
                &format!("{base}:re{item_id}"),
                item.template_versao,
            )
            .await?
        else {
            return Err(DomainError::conflito("Esta comunicação já foi reenviada.").into());
        };
        self.eventos.avisar(
            Aviso::novo(
                TipoAviso::Info,
                "Reenvio manual de comunicação",
                format!(
                    "{} reenviou a comunicação #{item_id} como nova intenção #{novo_id} (reserva Nº{idreserva}).",
                    ator.nome
                ),
            )
            .de_ator(ator.id, &ator.nome)
            .dados(serde_json::json!({
                "idreserva": idreserva,
                "item_origem": item_id,
                "item_novo": novo_id,
                "status_origem": serde_json::to_value(item.status).ok(),
            })),
        );
        tracing::info!(
            ator = ator.id,
            item = item_id,
            novo = novo_id,
            idreserva,
            "reenvio manual de comunicação"
        );
        Ok(self.fila.buscar(novo_id).await?.unwrap_or(item))
    }

    /// Payload do template pós-reserva — mesmo formato dos demais
    /// envios (`assunto`+`html` p/ e-mail, `texto` p/ WhatsApp).
    fn corpo_pos_reserva(&self, r: &ReservaPosReserva, template: &str) -> serde_json::Value {
        let (assunto, texto) = match template {
            TPL_RESERVA_CONFIRMADA => (
                format!("Reserva confirmada — {}", self.pousada),
                self.texto_confirmada(r),
            ),
            TPL_RESERVA_CANCELADA => (
                format!("Reserva cancelada — {}", self.pousada),
                self.texto_cancelada(r),
            ),
            _ => (
                format!("Recebemos sua reserva — {}", self.pousada),
                self.texto_aguardando(r),
            ),
        };
        serde_json::json!({
            "assunto": assunto,
            "html": self.html_pos_reserva(&texto),
            "tipo": "texto",
            "texto": texto,
        })
    }

    /// "Sua reserva foi registrada" — pagamento pendente (link + prazo)
    /// ou aguardando análise da recepção, conforme o estado.
    fn texto_aguardando(&self, r: &ReservaPosReserva) -> String {
        let mut s = format!(
            "Olá, {}! Recebemos sua reserva na {}.\n\n\
             Reserva Nº #{}\n\
             Check-in: {}\n\
             Check-out: {} ({})\n\
             Acomodação: {}\n\
             Hóspedes: {}\n\
             Total: {}",
            primeiro_nome(&r.cliente_nome),
            self.pousada,
            r.idreserva,
            r.entradaprevista.format("%d/%m/%Y"),
            r.saidaprevista.format("%d/%m/%Y"),
            rotulo_diarias(r.entradaprevista, r.saidaprevista),
            r.acomodacao_nome.as_deref().unwrap_or("acomodação"),
            r.quantidade_hospedes,
            brl_decimal(r.valor_total),
        );
        if r.pendente_centavos > 0 {
            let _ = write!(
                s,
                "\n\nPagamento pendente: {}",
                brl_centavos(r.pendente_centavos)
            );
            if let Some(exp) = r.expira_em {
                let _ = write!(
                    s,
                    "\nSua acomodação fica garantida até {}.",
                    exp.format("%d/%m/%Y às %H:%M (UTC)")
                );
            }
        } else {
            s += "\n\nNossa recepção vai analisar e confirmar em seguida.";
        }
        if let Some(link) = self.link_portal(r) {
            let _ = write!(s, "\n\nAcompanhe sua reserva: {link}");
        }
        s += "\nQualquer dúvida, responda esta mensagem.";
        s
    }

    /// "Reserva confirmada" — dados completos da estadia + valores.
    fn texto_confirmada(&self, r: &ReservaPosReserva) -> String {
        let mut s = format!(
            "Olá, {}! Sua reserva na {} está CONFIRMADA.\n\n\
             Reserva Nº #{}\n\
             Check-in: {}\n\
             Check-out: {} ({})\n\
             Acomodação: {}\n\
             Hóspedes: {}\n\
             Total: {}",
            primeiro_nome(&r.cliente_nome),
            self.pousada,
            r.idreserva,
            r.entradaprevista.format("%d/%m/%Y"),
            r.saidaprevista.format("%d/%m/%Y"),
            rotulo_diarias(r.entradaprevista, r.saidaprevista),
            r.acomodacao_nome.as_deref().unwrap_or("acomodação"),
            r.quantidade_hospedes,
            brl_decimal(r.valor_total),
        );
        if r.pago_centavos > 0 {
            let restante = (r.valor_total * rust_decimal::Decimal::from(100))
                .round()
                .to_string()
                .parse::<i64>()
                .unwrap_or(0)
                .saturating_sub(r.pago_centavos);
            let _ = write!(s, "\nPago: {}", brl_centavos(r.pago_centavos));
            if restante > 0 {
                let _ = write!(s, " | Restante: {}", brl_centavos(restante));
            }
        }
        if let Some(link) = self.link_portal(r) {
            let _ = write!(s, "\n\nDetalhes da estadia: {link}");
        }
        if let Some(token) = r.token_publico {
            let _ = write!(
                s,
                "\n\nAdiante seu check-in preenchendo a ficha de hospedagem \
                 (dados + foto do documento): {}/fnrh#{}",
                self.site_base, token
            );
        }
        s += "\nQualquer dúvida, responda esta mensagem.";
        s
    }

    /// "Reserva cancelada" — motivo genérico (manual ou hold expirado).
    fn texto_cancelada(&self, r: &ReservaPosReserva) -> String {
        let mut s = format!(
            "Olá, {}. Sua reserva Nº #{} na {} ({} a {}) foi cancelada.",
            primeiro_nome(&r.cliente_nome),
            r.idreserva,
            self.pousada,
            r.entradaprevista.format("%d/%m/%Y"),
            r.saidaprevista.format("%d/%m/%Y"),
        );
        if r.expira_em.is_some() && r.pago_centavos == 0 {
            let _ = write!(
                s,
                "\n\nSe expirou o prazo de pagamento, você pode reservar novamente em {}/reservar",
                self.site_base
            );
        }
        if let Some(link) = self.link_portal(r) {
            let _ = write!(s, "\nDetalhes: {link}");
        }
        s += "\nQualquer dúvida, responda esta mensagem.";
        s
    }

    /// Link seguro do portal do hóspede — token UUID não-enumerável
    /// (adivinhar o Nº da reserva não revela nada).
    fn link_portal(&self, r: &ReservaPosReserva) -> Option<String> {
        r.token_publico
            .map(|t| format!("{}/portal#{}", self.site_base, t))
    }

    /// Envelope HTML simples — quebras de linha viram <br> (mesmo
    /// padrão dos demais e-mails transacionais do módulo).
    fn html_pos_reserva(&self, texto: &str) -> String {
        let corpo = texto
            .replace('&', "&amp;")
            .replace('<', "&lt;")
            .replace('>', "&gt;")
            .replace('\n', "<br>");
        format!(
            "<div style='font-family:sans-serif;max-width:560px;margin:0 auto'>\
             <h2 style='color:#054054'>{}</h2><p style='font-size:15px;line-height:1.55'>{corpo}</p>\
             <p><small>{}</small></p></div>",
            self.pousada, self.pousada
        )
    }

    // ------------------------------------------------------------------
    // avaliações — público (token) e admin
    // ------------------------------------------------------------------

    pub async fn avaliacao_publica(&self, token: uuid::Uuid) -> AppResult<Avaliacao> {
        let av = self.avaliacoes.por_token(token).await?;
        match av.status {
            StatusAvaliacao::Pendente | StatusAvaliacao::Respondida => Ok(av),
            StatusAvaliacao::Expirada => Err(DomainError::regra("avaliação expirada").into()),
        }
    }

    /// Grava a resposta e devolve o roteamento de reputação:
    /// `critica` (nota ≤2 ou NPS ≤6) → atendimento privado imediato;
    /// `promotor` (nota ≥4) → convite a avaliar no Google. A reserva do
    /// hóspede vem junto pro atendimento/abrir não repetir consulta.
    pub async fn responder_avaliacao_hospede(
        &self,
        token: uuid::Uuid,
        input: &RespostaAvaliacaoInput,
    ) -> AppResult<AvaliacaoFeedback> {
        if !(1..=5).contains(&input.nota_geral) {
            return Err(DomainError::validacao("nota_geral deve ser 1–5").into());
        }
        let av = self.avaliacoes.por_token(token).await?;
        self.avaliacoes
            .gravar_resposta_hospede(
                av.id,
                &RespostaAvaliacao {
                    nota_geral: input.nota_geral,
                    nota_limpeza: input.nota_limpeza,
                    nota_atendimento: input.nota_atendimento,
                    nota_custo: input.nota_custo,
                    nota_localizacao: input.nota_localizacao,
                    nps: input.nps,
                    comentario: input.comentario.clone(),
                },
            )
            .await?;
        let critica = input.nota_geral <= 2 || input.nps.is_some_and(|n| n <= 6);
        if critica {
            let _ = self
                .avisar_equipe(
                    "avaliacao.critica",
                    "Avaliação crítica recebida",
                    &format!(
                        "Reserva #{}: nota geral {} — responder no CRM.",
                        av.idreserva, input.nota_geral
                    ),
                    Some(av.idreserva),
                )
                .await;
        }
        let reserva = self
            .automacao
            .reserva_por_id(av.idreserva)
            .await?
            .ok_or_else(|| DomainError::nao_encontrado("reserva não encontrada"))?;
        Ok(AvaliacaoFeedback {
            reserva,
            critica,
            promotor: !critica && input.nota_geral >= 4,
        })
    }

    // ------------------------------------------------------------------
    // voucher público da reserva — documento do hóspede por token opaco
    // ------------------------------------------------------------------

    /// Monta o voucher completo (reserva + hóspede + acomodação + totais +
    /// pagamento + estabelecimento + políticas). Token opaco = único acesso;
    /// reserva cancelada aparece marcada como tal.
    pub async fn voucher(&self, token: uuid::Uuid) -> AppResult<serde_json::Value> {
        let d = self
            .automacao
            .voucher_por_token(token)
            .await?
            .ok_or_else(|| DomainError::nao_encontrado("voucher não encontrado"))?;

        let noites = (d.saidaprevista - d.entradaprevista).num_days().max(1);
        let diarias = rust_decimal::Decimal::from(noites);
        // Base = diária média × noites; a estadia (consumo.valor_estadia) já
        // embute early/late. Sem consumo ainda, total = base.
        let base = money::round2(d.valordiaria * diarias);
        let estadia = d.valor_estadia.map_or(base, money::round2);
        let base = if d.early_checkin || d.late_checkout {
            base
        } else {
            estadia
        };
        let taxas = money::round2((estadia - base).max(rust_decimal::Decimal::ZERO));
        let itens = d.valor_itens.map_or_default(money::round2);
        let adicionais = d.valor_adicional.map_or_default(money::round2);
        let desconto = d.total_desconto.map_or_default(money::round2);
        let extras = itens + adicionais;
        let pago = money::round2(
            rust_decimal::Decimal::from(d.pago_centavos) / rust_decimal::Decimal::from(100),
        );
        let total_consumo = d.valor_final.map(money::round2);
        let total_reserva = money::round2(estadia + extras - desconto);
        let saldo = (total_reserva - pago).max(rust_decimal::Decimal::ZERO);

        let status_pagamento = if pago <= rust_decimal::Decimal::ZERO {
            "Pendente"
        } else if saldo > rust_decimal::Decimal::ZERO {
            "Pagamento parcial"
        } else {
            "Pago"
        };
        let metodo = match d.metodo_pagamento.as_deref() {
            Some("card") => Some("Cartão de crédito".to_string()),
            Some("pix") => Some("Pix".to_string()),
            _ => d.forma_pagamento_nome.clone(),
        };
        let canal = d
            .operadora_nome
            .clone()
            .unwrap_or_else(|| "Venda direta".into());
        let status_reserva = match d.status {
            StatusReserva::Pendente => "Reservada",
            StatusReserva::Iniciada => "Em hospedagem",
            StatusReserva::Cancelada => "Cancelada",
            StatusReserva::Finalizada => "Finalizada",
        };

        let avisos = orientacoes_voucher(
            d.est_politica_cancelamento.as_ref(),
            d.est_info_servicos.as_deref(),
        );
        let config = d
            .est_politica_cancelamento
            .as_ref()
            .and_then(|p| p.get("voucher"));
        let campo = |k: &str| {
            config
                .and_then(|c| c.get(k))
                .and_then(serde_json::Value::as_str)
                .map(str::trim)
                .filter(|s| !s.is_empty())
        };
        let mut pagamento = Vec::new();
        if saldo > rust_decimal::Decimal::ZERO && d.status != StatusReserva::Cancelada {
            let prazo = campo("saldo")
                .map(str::to_owned)
                .or_else(|| d.vencimento.map(|dia| dia.format("%d/%m/%Y").to_string()));
            pagamento.push(format!(
                "Vencimento do saldo: {}.",
                prazo
                    .as_deref()
                    .unwrap_or("confirme o prazo da oferta com a recepção")
            ));
            pagamento.push(format!(
                "Formas de pagamento: {}.",
                campo("meios")
                    .or(d.meios.as_deref())
                    .unwrap_or("consulte a recepção")
            ));
        }
        let endereco = [
            d.end_logradouro.clone().unwrap_or_default(),
            d.end_numero.clone().map_or_default(|n| n.clone()),
            d.end_complemento.clone().unwrap_or_default(),
            d.end_bairro.clone().unwrap_or_default(),
            d.end_cidade.clone().unwrap_or_default(),
            d.end_cep.clone().unwrap_or_default(),
        ]
        .into_iter()
        .filter(|s| !s.trim().is_empty())
        .collect::<Vec<_>>()
        .join(", ");

        Ok(serde_json::json!({
            "reserva": {
                "id": d.idreserva,
                "criado_em": d.criado_em,
                "entrada": d.entradaprevista,
                "saida": d.saidaprevista,
                "noites": noites,
                "hospedes": d.quantidade_hospedes,
                "canal": canal,
                "status": status_reserva,
                "status_pagamento": status_pagamento,
                "metodo_pagamento": metodo,
            },
            "estabelecimento": {
                "nome": d.est_nome.as_deref().unwrap_or(EMISSOR_VOUCHER),
                "cnpj": d.est_cnpj.as_deref().or_else(|| d.est_nome.is_none().then_some(CNPJ_VOUCHER)),
                "email": d.est_email,
                "telefone": d.est_telefone,
                "celular": d.est_celular,
                "site": d.est_site,
                "endereco": if endereco.is_empty() { ENDERECO_VOUCHER } else { &endereco },
            },
            "hospede": {
                "nome": d.cliente_nome,
            },
            "acomodacao": {
                "nome": d.acomodacao_nome,
                "capacidade": d.acomodacao_capacidade,
                "quarto": d.quarto_numero,
                "quantidade": 1,
                "early_checkin": d.early_checkin,
                "late_checkout": d.late_checkout,
            },
            "valores": {
                "diaria_media": base / diarias,
                "noites": noites,
                "base": base,
                "taxas_horario": taxas,
                "extras": extras,
                "desconto": desconto,
                "estadia": estadia,
                "total_reserva": total_reserva,
                "total_consumo": total_consumo,
                "total_pago": pago,
                "saldo": saldo,
            },
            "condicoes": {
                "checkin": d.est_horario_checkin.as_deref().unwrap_or("14:00"),
                "checkout": d.est_horario_checkout.as_deref().unwrap_or("12:00"),
                "orientacoes": avisos,
                "pagamento": pagamento,
                "cafe": d.est_horario_cafe,
                "info_servicos": d.est_info_servicos,
            },
        }))
    }

    // ------------------------------------------------------------------
    // pré-ficha FNRH pública
    // ------------------------------------------------------------------

    pub async fn pre_ficha(&self, token: uuid::Uuid) -> AppResult<Option<ReservaAuto>> {
        Ok(self.automacao.reserva_publica_por_token(token).await?)
    }

    pub async fn gravar_pre_ficha(
        &self,
        token: uuid::Uuid,
        dados: &serde_json::Value,
    ) -> AppResult<()> {
        let r = self
            .automacao
            .reserva_publica_por_token(token)
            .await?
            .ok_or_else(|| DomainError::nao_encontrado("reserva não encontrada"))?;
        self.automacao.gravar_pre_ficha(r.idreserva, dados).await?;
        self.avisar_equipe(
            "reserva.fnrh_preenchida",
            "Pré-ficha preenchida",
            &format!(
                "{} completou a ficha da reserva #{}.",
                r.cliente_nome, r.idreserva
            ),
            Some(r.idreserva),
        )
        .await?;
        Ok(())
    }

    /// Resolve o token e retorna o idreserva — o handler público monta a
    /// chave do objeto antes de fazer upload do documento.
    pub async fn pre_ficha_idreserva(&self, token: uuid::Uuid) -> AppResult<i64> {
        self.automacao
            .reserva_publica_por_token(token)
            .await?
            .map(|r| r.idreserva)
            .ok_or_else(|| DomainError::nao_encontrado("ficha não encontrada").into())
    }

    /// Devolve a chave anterior (para o handler apagar o objeto velho)
    /// e grava a nova.
    pub async fn gravar_documento_pre_ficha(
        &self,
        token: uuid::Uuid,
        caminho: &str,
    ) -> AppResult<Option<String>> {
        let r = self
            .automacao
            .reserva_publica_por_token(token)
            .await?
            .ok_or_else(|| DomainError::nao_encontrado("ficha não encontrada"))?;
        self.automacao
            .gravar_documento_pre_ficha(r.idreserva, caminho)
            .await?;
        self.avisar_equipe(
            "reserva.fnrh_documento",
            "Documento recebido",
            &format!(
                "{} enviou a foto do documento da reserva #{}.",
                r.cliente_nome, r.idreserva
            ),
            Some(r.idreserva),
        )
        .await?;
        Ok(r.fnrh_documento_key)
    }

    /// Chave do documento da pré-ficha — consumo do staff (viewer auth).
    pub async fn documento_pre_ficha(&self, idreserva: i64) -> AppResult<Option<String>> {
        Ok(self.automacao.documento_pre_ficha(idreserva).await?)
    }

    /// Envio manual pela recepção — mesma mensagem do lembrete, na hora.
    /// Falha explicita quando não há o que enviar: sem o link (token) ou
    /// sem canal alcançável (e-mail/WhatsApp) o 202 anterior era um
    /// sucesso falso — a recepção não sabia que nada foi enfileirado.
    pub async fn enviar_fnrh_manual(&self, idreserva: i64) -> AppResult<()> {
        let Some(r) = self.reserva_auto(idreserva).await? else {
            return Err(DomainError::nao_encontrado("Reserva não encontrada.").into());
        };
        if r.token_publico.is_none() {
            return Err(DomainError::regra(
                "Reserva sem link público de pré-check-in — use o QR Code para o hóspede preencher no celular.",
            )
            .into());
        }
        let tem_whatsapp = r.whatsapp_optin && r.cliente_telefone.is_some();
        if r.cliente_email.is_none() && !tem_whatsapp {
            return Err(DomainError::regra(
                "Hóspede sem e-mail nem WhatsApp com opt-in — cadastre um contato no cliente ou use o QR Code.",
            )
            .into());
        }
        let enfileiradas = self.enviar_fnrh(&r, "fnrh_link").await;
        if enfileiradas == 0 {
            return Err(DomainError::regra(
                "Não foi possível enfileirar o envio — tente novamente em instantes.",
            )
            .into());
        }
        Ok(())
    }

    // ------------------------------------------------------------------
    // dados do titular — PDF + envio por e-mail/WhatsApp (art. 18 LGPD)
    // ------------------------------------------------------------------

    /// Export LGPD do titular (reuso do mesmo escopo do endpoint JSON).
    async fn export_por_token(&self, token: uuid::Uuid) -> AppResult<serde_json::Value> {
        let r = self
            .automacao
            .reserva_publica_por_token(token)
            .await?
            .ok_or_else(|| DomainError::nao_encontrado("reserva não encontrada"))?;
        Ok(self.lgpd.exportar_cliente(r.idcliente).await?)
    }

    /// PDF legível dos dados do titular — baixado direto pelo portal.
    pub async fn lgpd_pdf_publico(&self, token: uuid::Uuid) -> AppResult<Vec<u8>> {
        let export = self.export_por_token(token).await?;
        let marca = self.marca_pdf.carregar(&self.pousada).await;
        crate::services::lgpd_pdf::render_export(&export, &marca)
    }

    /// Enfileira o documento do titular — e-mail com PDF anexo ou
    /// WhatsApp com o link único do PDF (mesmo token do portal).
    pub async fn lgpd_enviar_publico(&self, token: uuid::Uuid, canal: CanalEnvio) -> AppResult<()> {
        let r = self
            .automacao
            .reserva_publica_por_token(token)
            .await?
            .ok_or_else(|| DomainError::nao_encontrado("reserva não encontrada"))?;

        let link_pdf = match &self.api_base {
            Some(base) => format!(
                "{}/api/v1/publico/lgpd/{token}/dados.pdf",
                base.trim_end_matches('/')
            ),
            None => {
                return Err(DomainError::Infra.into());
            }
        };
        let export = self.lgpd.exportar_cliente(r.idcliente).await?;
        let marca = self.marca_pdf.carregar(&self.pousada).await;
        let pdf = crate::services::lgpd_pdf::render_export(&export, &marca)?;
        let pdf_b64 = {
            use base64::Engine;
            base64::engine::general_purpose::STANDARD.encode(&pdf)
        };

        let corpo = serde_json::json!({
            "assunto": format!("Seus dados — {}", self.pousada),
            "html": format!(
                "<p>Olá, {}!</p>\
                 <p>Segue em anexo o documento com seus dados pessoais \
                 (art. 18, LGPD), conforme solicitado no portal do hóspede.</p>\
                 <p>Qualquer dúvida, responda este e-mail.</p>",
                primeiro_nome(&r.cliente_nome)
            ),
            "tipo": "texto",
            "texto": format!(
                "Olá, {}! Seus dados pessoais estão neste documento: {}",
                primeiro_nome(&r.cliente_nome),
                link_pdf
            ),
            "anexos": [{
                "nome": "meus-dados.pdf",
                "conteudo_b64": pdf_b64,
            }],
        });

        let (canal_envio, destino) = match canal {
            CanalEnvio::Email => (
                CanalEnvio::Email,
                r.cliente_email
                    .clone()
                    .ok_or_else(|| DomainError::validacao("hóspede sem e-mail cadastrado"))?,
            ),
            CanalEnvio::Whatsapp => {
                if !r.whatsapp_optin {
                    return Err(DomainError::validacao(
                        "hóspede não autorizou WhatsApp — use o e-mail",
                    )
                    .into());
                }
                (
                    CanalEnvio::Whatsapp,
                    r.cliente_telefone
                        .clone()
                        .ok_or_else(|| DomainError::validacao("hóspede sem telefone cadastrado"))?,
                )
            }
            _ => return Err(DomainError::validacao("canal inválido").into()),
        };

        self.fila
            .enfileirar(NovoEnvio {
                canal: canal_envio,
                destino,
                template: "lgpd_dados".into(),
                payload: corpo,
                idreserva: Some(r.idreserva),
                idcliente: Some(r.idcliente),
                idfuncionario: None,
                agendado_para: Utc::now(),
            })
            .await?;
        Ok(())
    }

    // ------------------------------------------------------------------
    // push subscriptions
    // ------------------------------------------------------------------

    pub async fn gravar_subscription(&self, sub: &PushSubscription) -> AppResult<()> {
        Ok(self.push.gravar(sub).await?)
    }

    pub async fn remover_subscription(&self, endpoint: &str) -> AppResult<()> {
        Ok(self.push.remover(endpoint).await?)
    }

    // ------------------------------------------------------------------
    // admin — listagem/monitor
    // ------------------------------------------------------------------

    pub async fn listar_fila(&self, limite: i64) -> AppResult<Vec<ItemFila>> {
        Ok(self.fila.listar(limite).await?)
    }

    pub async fn listar_matriz(&self) -> AppResult<Vec<RegraMatriz>> {
        Ok(self.fila.listar_matriz().await?)
    }

    pub async fn gravar_regra(&self, regra: &RegraMatriz) -> AppResult<()> {
        Ok(self.fila.gravar_regra(regra).await?)
    }

    /// Webhook Resend — bounce/complaint entra na supressão na hora.
    pub async fn suprimir_email(&self, email: &str, motivo: &str) -> AppResult<()> {
        Ok(self.fila.suprimir_email(email, motivo).await?)
    }

    /// Reserva enxuta por id — cobrança manual da recepção.
    pub async fn reserva_auto_publica(&self, idreserva: i64) -> AppResult<Option<ReservaAuto>> {
        Ok(self.automacao.reserva_por_id(idreserva).await?)
    }

    // ------------------------------------------------------------------
    // campanhas de marketing — blast WhatsApp para opt-ins LGPD
    // ------------------------------------------------------------------

    /// Dispara uma campanha WhatsApp para todos os hóspedes com
    /// `consent_marketing` e sem opt-out. Cada destinatário vira um item
    /// da fila comum com dedup `campanha:{id}:cliente:{id}` — retry,
    /// supressão e relatório vêm de graça. `{nome}` no texto vira o
    /// primeiro nome do hóspede.
    pub async fn criar_campanha(
        &self,
        ator: &Ator,
        nome: &str,
        texto: &str,
    ) -> AppResult<CampanhaView> {
        ator.exigir_gerencial()?;
        let nome = nome.trim();
        let texto = texto.trim();
        if nome.is_empty() {
            return Err(DomainError::validacao("campanha precisa de nome").into());
        }
        if texto.is_empty() || texto.len() > 1000 {
            return Err(DomainError::validacao(
                "texto da campanha vazio ou longo demais (máx. 1000)",
            )
            .into());
        }
        let elegiveis = self.campanhas.elegiveis_marketing().await?;
        let id = self.campanhas.criar(nome, texto, ator.id).await?;
        let agora = Utc::now();
        let mut enfileirados = 0i64;
        // Anti-ban: cada destinatário num slot de 10s + jitter determinístico
        // de 0–2s dentro do slot — ~5 msg/min, ordem garantida, nunca rajada.
        // Essencial pro Z-API não-oficial; agendado_para = worker não bloqueia.
        for (i, d) in elegiveis.iter().enumerate() {
            let corpo = serde_json::json!({
                "tipo": "texto",
                "texto": texto.replace("{nome}", primeiro_nome(&d.nome)),
            });
            let dedup = format!("campanha:{id}:cliente:{}", d.idcliente);
            let jitter_ms = (d.idcliente.wrapping_mul(2_654_435_761) % 2_000).unsigned_abs();
            let quando =
                agora + Duration::seconds(10 * i as i64) + Duration::milliseconds(jitter_ms as i64);
            if self
                .fila
                .enfileirar_dedup(
                    &NovoEnvio {
                        canal: CanalEnvio::Whatsapp,
                        destino: d.telefone.clone(),
                        template: "campanha".into(),
                        payload: corpo,
                        idreserva: None,
                        idcliente: Some(d.idcliente),
                        idfuncionario: Some(ator.id),
                        agendado_para: quando,
                    },
                    &dedup,
                    1,
                )
                .await?
                .is_some()
            {
                enfileirados += 1;
            }
        }
        self.campanhas.marcar_disparada(id).await?;
        Ok(CampanhaView {
            id,
            nome: nome.into(),
            texto: texto.into(),
            criado_em: agora,
            disparada_em: Some(agora),
            destinatarios: enfileirados,
            enviados: 0,
            falhas: 0,
            pendentes: enfileirados,
        })
    }

    /// Relatório — campanhas com contadores da fila, mais recente antes.
    pub async fn listar_campanhas(&self, ator: &Ator) -> AppResult<Vec<CampanhaView>> {
        ator.exigir_gerencial()?;
        Ok(self.campanhas.listar().await?)
    }

    // ------------------------------------------------------------------
    // templates HTML (e-mail do hóspede — texto claro, sem dependências)
    // ------------------------------------------------------------------

    fn html_equipe(assunto: &str, mensagem: &str, pousada: &str) -> String {
        format!(
            "<div style='font-family:sans-serif;max-width:560px'>\
             <h2 style='color:#1a6f8a'>{assunto}</h2><p>{mensagem}</p>\
             <hr><small>{pousada} — notificação interna</small></div>"
        )
    }

    fn html_fnrh(&self, r: &ReservaAuto, link: &str) -> String {
        format!(
            "<div style='font-family:sans-serif;max-width:560px'>\
             <h2 style='color:#1a6f8a'>Complete sua ficha de hospedagem</h2>\
             <p>Olá, {}! Seu check-in em {} está chegando. Preencha a ficha \
             agora e chegue só para descansar:</p>\
             <p><a href='{link}' style='background:#1a6f8a;color:#fff;padding:12px 24px;\
             border-radius:8px;text-decoration:none;display:inline-block'>Preencher ficha</a></p>\
             <p><small>{} — check-in {}{}</small></p></div>",
            primeiro_nome(&r.cliente_nome),
            r.entradaprevista.format("%d/%m/%Y"),
            self.pousada,
            r.entradaprevista.format("%d/%m"),
            r.acomodacao_nome
                .as_ref()
                .map_or_default(|n| format!(" — {n}"))
        )
    }

    fn html_checkout(&self, r: &ReservaAuto, link: &str) -> String {
        format!(
            "<div style='font-family:sans-serif;max-width:560px'>\
             <h2 style='color:#1a6f8a'>Hoje é seu check-out</h2>\
             <p>Olá, {}! Lembrete: a liberação do quarto é até o horário \
             combinado. Precisa de mais tempo? Fale com a recepção:</p>\
             <p><a href='{link}' style='background:#1a6f8a;color:#fff;padding:12px 24px;\
             border-radius:8px;text-decoration:none;display:inline-block'>Check-out online</a></p>\
             <p><small>{}</small></p></div>",
            primeiro_nome(&r.cliente_nome),
            self.pousada
        )
    }

    fn html_cobranca(&self, r: &ReservaAuto, link: &str) -> String {
        format!(
            "<div style='font-family:sans-serif;max-width:560px'>\
             <h2 style='color:#1a6f8a'>Pagamento da sua reserva</h2>\
             <p>Olá, {}! Para confirmar sua reserva em {}, finalize o \
             pagamento pelo link seguro:</p>\
             <p><a href='{link}' style='background:#1a6f8a;color:#fff;padding:12px 24px;\
             border-radius:8px;text-decoration:none;display:inline-block'>Pagar agora</a></p>\
             <p><small>{}</small></p></div>",
            primeiro_nome(&r.cliente_nome),
            r.entradaprevista.format("%d/%m"),
            self.pousada
        )
    }

    fn html_pesquisa(&self, r: &ReservaAuto, link: &str, lembrete: bool) -> String {
        let intro = if lembrete {
            "Ainda dá tempo de contar como foi!"
        } else {
            "Obrigado por se hospedar conosco!"
        };
        format!(
            "<div style='font-family:sans-serif;max-width:560px'>\
             <h2 style='color:#1a6f8a'>{intro}</h2>\
             <p>Olá, {}! Em 1 minuto, sua avaliação ajuda a melhorar a \
             pousada e orienta outros hóspedes:</p>\
             <p><a href='{link}' style='background:#1a6f8a;color:#fff;padding:12px 24px;\
             border-radius:8px;text-decoration:none;display:inline-block'>Avaliar estadia</a></p>\
             <p><small>{}</small></p></div>",
            primeiro_nome(&r.cliente_nome),
            self.pousada
        )
    }
}

fn primeiro_nome(nome: &str) -> &str {
    nome.split_whitespace().next().unwrap_or(nome)
}

/// Chave idempotente da intenção pós-reserva — uma por transição,
/// canal e versão de template. Reenvios manuais sufixam `:re{id}`.
fn dedup_pos_reserva(idreserva: i64, template: &str, canal: CanalEnvio) -> String {
    format!(
        "pos:{}:{}:{}:v{}",
        idreserva,
        template,
        canal_rotulo(canal),
        VERSAO_POS_RESERVA
    )
}

fn canal_rotulo(canal: CanalEnvio) -> &'static str {
    match canal {
        CanalEnvio::Email => "email",
        CanalEnvio::Whatsapp => "whatsapp",
        CanalEnvio::Push => "push",
        CanalEnvio::Inbox => "inbox",
        CanalEnvio::Sms => "sms",
    }
}

/// "3 diárias" / "1 diária" — rótulo das noites entre entrada e saída.
fn rotulo_diarias(entrada: chrono::NaiveDate, saida: chrono::NaiveDate) -> String {
    let n = (saida - entrada).num_days().max(1);
    if n == 1 {
        "1 diária".into()
    } else {
        format!("{n} diárias")
    }
}

/// Centavos → "R$ 1.234,56" (formato brasileiro, sem símbolo de milhar faltando).
fn brl_centavos(centavos: i64) -> String {
    let neg = centavos < 0;
    let v = centavos.unsigned_abs();
    let inteiro = v / 100;
    let cent = v % 100;
    let milhar = {
        let s = inteiro.to_string();
        let mut out = String::with_capacity(s.len() + 4);
        for (i, c) in s.chars().enumerate() {
            if i > 0 && (s.len() - i).is_multiple_of(3) {
                out.push('.');
            }
            out.push(c);
        }
        out
    };
    format!("{}R$ {milhar},{cent:02}", if neg { "-" } else { "" })
}

/// Decimal → "R$ 1.234,56" (arredonda para centavos).
fn brl_decimal(v: rust_decimal::Decimal) -> String {
    let centavos = (v * rust_decimal::Decimal::from(100))
        .round()
        .to_string()
        .parse::<i64>()
        .unwrap_or(0);
    brl_centavos(centavos)
}

// ===========================================================================
// avaliações — visão administrativa
// ===========================================================================

pub struct AvaliacoesService {
    avaliacoes: Arc<dyn AvaliacaoRepository>,
}

impl AvaliacoesService {
    pub fn new(avaliacoes: Arc<dyn AvaliacaoRepository>) -> Self {
        Self { avaliacoes }
    }

    pub async fn listar(
        &self,
        status: Option<StatusAvaliacao>,
        limite: i64,
    ) -> AppResult<Vec<Avaliacao>> {
        Ok(self.avaliacoes.listar(status, limite).await?)
    }

    pub async fn responder(&self, id: i64, resposta: &str, ator: &Ator) -> AppResult<()> {
        ator.exigir_gerencial()?;
        self.avaliacoes.responder(id, resposta, ator.id).await?;
        Ok(())
    }

    /// Dashboard: médias por categoria, NPS, distribuição por plataforma.
    pub async fn dashboard(&self) -> AppResult<serde_json::Value> {
        let todas = self.avaliacoes.listar(None, 1000).await?;
        let respondidas: Vec<&Avaliacao> = todas
            .iter()
            .filter(|a| a.status == StatusAvaliacao::Respondida)
            .collect();
        let n = respondidas.len() as f64;
        let media_de = |sel: fn(&Avaliacao) -> Option<i16>| -> Option<f64> {
            let xs: Vec<f64> = respondidas
                .iter()
                .filter_map(|a| sel(a).map(|v| v as f64))
                .collect();
            (!xs.is_empty()).then(|| xs.iter().sum::<f64>() / xs.len() as f64)
        };
        let mut plataformas = serde_json::Map::new();
        for a in &respondidas {
            let e = plataformas
                .entry(a.plataforma.clone())
                .or_insert(serde_json::json!({"total":0,"soma":0}));
            e["total"] = serde_json::json!(e["total"].as_i64().unwrap_or(0) + 1);
            e["soma"] = serde_json::json!(
                e["soma"].as_i64().unwrap_or(0) + a.nota_geral.unwrap_or(0) as i64
            );
        }
        let nps: Vec<i16> = respondidas.iter().filter_map(|a| a.nps).collect();
        let nps_score = if nps.is_empty() {
            None
        } else {
            let promotores = nps.iter().filter(|&&v| v >= 9).count() as f64;
            let detratores = nps.iter().filter(|&&v| v <= 6).count() as f64;
            Some(((promotores - detratores) / nps.len() as f64) * 100.0)
        };
        Ok(serde_json::json!({
            "total": todas.len(),
            "respondidas": respondidas.len(),
            "taxa_resposta": if n > 0.0 { respondidas.len() as f64 / todas.len().max(1) as f64 } else { 0.0 },
            "media_geral": media_de(|a| a.nota_geral),
            "media_limpeza": media_de(|a| a.nota_limpeza),
            "media_atendimento": media_de(|a| a.nota_atendimento),
            "media_custo": media_de(|a| a.nota_custo),
            "media_localizacao": media_de(|a| a.nota_localizacao),
            "nps": nps_score,
            "plataformas": plataformas,
        }))
    }
}

// ===========================================================================
// fidelidade
// ===========================================================================

pub struct FidelidadeService {
    fidelidade: Arc<dyn FidelidadeRepository>,
}

impl FidelidadeService {
    pub fn new(fidelidade: Arc<dyn FidelidadeRepository>) -> Self {
        Self { fidelidade }
    }

    pub async fn niveis(&self) -> AppResult<Vec<NivelFidelidade>> {
        Ok(self.fidelidade.niveis().await?)
    }

    pub async fn gravar_nivel(&self, nivel: &NivelFidelidade, ator: &Ator) -> AppResult<i64> {
        ator.exigir_gerencial()?;
        Ok(self.fidelidade.gravar_nivel(nivel).await?)
    }

    pub async fn remover_nivel(&self, id: i64, ator: &Ator) -> AppResult<()> {
        ator.exigir_gerencial()?;
        Ok(self.fidelidade.remover_nivel(id).await?)
    }

    pub async fn do_cliente(&self, idcliente: i64) -> AppResult<Option<FidelidadeCliente>> {
        Ok(self.fidelidade.do_cliente(idcliente).await?)
    }

    pub async fn recomputar(&self, idcliente: i64) -> AppResult<()> {
        Ok(self.fidelidade.recomputar(idcliente).await?)
    }

    /// Perfil 360 — KPIs do hóspede + fidelidade numa resposta.
    pub async fn perfil360(&self, idcliente: i64) -> AppResult<serde_json::Value> {
        let kpis = self.fidelidade.kpis_cliente(idcliente).await?;
        let fid = self.fidelidade.do_cliente(idcliente).await?;
        Ok(serde_json::json!({ "kpis": kpis, "fidelidade": fid }))
    }
}

// ---------------------------------------------------------------------------
// Respostas rápidas — catálogo '/atalho' dos campos de resposta.
// Leitura liberada a qualquer funcionário (autocomplete); escrita gerencial.
// ---------------------------------------------------------------------------

pub struct RespostaRapidaService {
    repo: Arc<dyn RespostaRapidaRepository>,
}

impl RespostaRapidaService {
    pub fn new(repo: Arc<dyn RespostaRapidaRepository>) -> Self {
        Self { repo }
    }

    pub async fn listar(&self) -> AppResult<Vec<RespostaRapida>> {
        Ok(self.repo.listar().await?)
    }

    /// Upsert por atalho — normaliza ('/WiFi ' → 'wifi') e valida antes
    /// de persistir; atalho é a chave natural do autocomplete.
    pub async fn gravar(&self, r: &RespostaRapida, ator: &Ator) -> AppResult<i64> {
        ator.exigir_gerencial()?;
        Ok(self.repo.gravar(&validar_resposta_rapida(r)?).await?)
    }

    pub async fn remover(&self, id: i64, ator: &Ator) -> AppResult<()> {
        ator.exigir_gerencial()?;
        Ok(self.repo.remover(id).await?)
    }
}

/// Normaliza e valida a resposta — pura pra teste (atalho é a chave
/// natural do autocomplete: '/WiFi ' → 'wifi').
fn validar_resposta_rapida(r: &RespostaRapida) -> Result<RespostaRapida, DomainError> {
    let atalho = r.atalho.trim().trim_start_matches('/').to_lowercase();
    let atalho_ok = !atalho.is_empty()
        && atalho.chars().count() <= 30
        && atalho
            .chars()
            .all(|c| c.is_ascii_alphanumeric() || c == '-' || c == '_');
    if !atalho_ok {
        return Err(DomainError::validacao(
            "Atalho inválido — use letras, números, '-' ou '_' (máx. 30).",
        ));
    }
    if r.titulo.trim().is_empty() || r.titulo.chars().count() > 60 {
        return Err(DomainError::validacao(
            "Título obrigatório (máx. 60 caracteres).",
        ));
    }
    if r.texto.trim().is_empty() || r.texto.chars().count() > 2000 {
        return Err(DomainError::validacao(
            "Texto obrigatório (máx. 2.000 caracteres).",
        ));
    }
    Ok(RespostaRapida {
        atalho,
        titulo: r.titulo.trim().to_string(),
        ..r.clone()
    })
}

// Dados do emissor do site para uso enquanto o cadastro comercial estiver vazio.
pub(super) const EMISSOR_VOUCHER: &str = "POUSADA ESPIRITO DO MAR CABO FRIO RJ LTDA";
pub(super) const CNPJ_VOUCHER: &str = "66.718.385/0001-35";
pub(super) const ENDERECO_VOUCHER: &str =
    "Rua Anequim, s/n, Quadra 29, Lote 109, Peró, Cabo Frio - RJ, CEP 28923-420";

fn faixas_voucher(politica: Option<&serde_json::Value>) -> Option<String> {
    let mut faixas = politica?
        .get("faixas")?
        .as_array()?
        .iter()
        .map(|f| {
            let dias = f.get("ate_dias")?.as_u64()?;
            let pct = f.get("pct")?.as_u64()?;
            (pct <= 100).then_some((dias, pct))
        })
        .collect::<Option<Vec<_>>>()?;
    faixas.sort_unstable_by_key(|a| std::cmp::Reverse(a.0));
    if faixas.len() < 2
        || faixas.last()?.0 != 0
        || faixas.windows(2).any(|par| par[0].0 == par[1].0)
    {
        return None;
    }
    let mut textos = Vec::new();
    for (i, &(dias, pct)) in faixas.iter().enumerate() {
        let intervalo = if i == 0 {
            format!("{dias} dias ou mais")
        } else if dias == 0 {
            format!("menos de {} dias", faixas[i - 1].0)
        } else {
            format!("de {dias} a menos de {} dias", faixas[i - 1].0)
        };
        textos.push(format!("{intervalo}: {pct}%"));
    }
    Some(textos.join(" / "))
}

pub(super) fn orientacoes_voucher(
    politica: Option<&serde_json::Value>,
    servicos: Option<&str>,
) -> Vec<String> {
    let config = politica.and_then(|p| p.get("voucher"));
    let campo = |k: &str| {
        config
            .and_then(|c| c.get(k))
            .and_then(serde_json::Value::as_str)
            .map(str::trim)
            .filter(|s| !s.is_empty())
    };
    let mut avisos = vec![
        "Contratação à distância. Você pode desistir em sete dias a contar da assinatura ou do recebimento do serviço, conforme o art. 49 do CDC. A devolução dos valores pagos é integral, imediata e monetariamente atualizada. Na contratação eletrônica, você pode usar o mesmo canal da compra. Você tem direito à confirmação imediata do recebimento do pedido.".to_owned(),
        "Para solicitar cancelamento ou reembolso, informe o número da reserva no canal da contratação ou à recepção. Fora do arrependimento legal, valem as condições da oferta aceita. Solicite a memória de cálculo, a forma e o prazo de devolução. Em caso de não comparecimento, qualquer retenção depende da oferta e da legislação aplicável.".to_owned(),
    ];
    if let (Some(faixas), Some(base)) = (faixas_voucher(politica), campo("base")) {
        avisos.push(format!("Política geral, aplicável somente se pactuada. Reembolso por antecedência ao check-in: {faixas}. Base de cálculo: {base}. Prevalecem a oferta aceita e os direitos legais."));
    }
    for (chave, titulo) in [
        ("canal", "Solicitações"),
        ("devolucao", "Forma e prazo da devolução contratual"),
        ("ausencia", "Não comparecimento, se pactuado"),
    ] {
        if let Some(valor) = campo(chave) {
            avisos.push(format!("{titulo}: {valor}"));
        }
    }
    if let Some(cortesia) = campo("cortesia") {
        avisos.push(format!(
            "Cortesia infantil, quando incluída na oferta: {cortesia}"
        ));
    }
    avisos.push("Limpeza e arrumação incluídas na diária. Tempo estimado de 2 horas, dentro do limite de 3 horas.".to_owned());
    if let Some(info) = servicos.filter(|s| !s.trim().is_empty()) {
        let texto = if campo("cortesia").is_some() && info.starts_with("Criança de até 5 anos:") {
            info.split_once(". ").map_or("", |(_, outros)| outros)
        } else {
            info
        };
        if !texto.is_empty() {
            avisos.push(format!(
                "Serviços e cortesias conforme a oferta contratada. {texto}"
            ));
        }
    }
    avisos
}

#[cfg(test)]
mod tests {
    use super::*;

    fn rr(atalho: &str, titulo: &str, texto: &str) -> RespostaRapida {
        RespostaRapida {
            id: 0,
            atalho: atalho.into(),
            titulo: titulo.into(),
            texto: texto.into(),
            ordem: 0,
            ativo: true,
        }
    }

    #[test]
    fn atalho_normaliza_barra_espaco_e_maiuscula() {
        let r = validar_resposta_rapida(&rr("  /WiFi ", "Wi-Fi", "rede x, senha y")).unwrap();
        assert_eq!(r.atalho, "wifi");
    }

    #[test]
    fn atalho_rejeita_caracteres_fora_do_padrao() {
        assert!(validar_resposta_rapida(&rr("wi fi", "t", "x")).is_err());
        assert!(validar_resposta_rapida(&rr("wi.fi", "t", "x")).is_err());
        assert!(validar_resposta_rapida(&rr("", "t", "x")).is_err());
        assert!(validar_resposta_rapida(&rr("/", "t", "x")).is_err());
        assert!(validar_resposta_rapida(&rr(&"a".repeat(31), "t", "x")).is_err());
        // hífen e underscore são aceitos
        assert!(validar_resposta_rapida(&rr("wi-fi_2", "t", "x")).is_ok());
    }

    #[test]
    fn titulo_e_texto_obrigatorios_com_teto() {
        assert!(validar_resposta_rapida(&rr("wifi", " ", "x")).is_err());
        assert!(validar_resposta_rapida(&rr("wifi", "t", " ")).is_err());
        assert!(validar_resposta_rapida(&rr("wifi", &"t".repeat(61), "x")).is_err());
        assert!(validar_resposta_rapida(&rr("wifi", "t", &"x".repeat(2001))).is_err());
        let ok = validar_resposta_rapida(&rr("wifi", &"t".repeat(60), &"x".repeat(2000)));
        assert!(ok.is_ok());
    }
}

#[cfg(test)]
mod testes_faixas_voucher {
    use super::faixas_voucher;
    #[test]
    fn ordena_sem_sobreposicao() {
        let p = serde_json::json!({"faixas":[{"ate_dias":0,"pct":0},{"ate_dias":15,"pct":100},{"ate_dias":7,"pct":50}]});
        assert_eq!(
            faixas_voucher(Some(&p)).as_deref(),
            Some("15 dias ou mais: 100% / de 7 a menos de 15 dias: 50% / menos de 7 dias: 0%")
        );
    }
    #[test]
    fn rejeita_faixas_ambiguas() {
        let p = serde_json::json!({"faixas":[{"ate_dias":0,"pct":0},{"ate_dias":0,"pct":50}]});
        assert!(faixas_voucher(Some(&p)).is_none());
    }
}
