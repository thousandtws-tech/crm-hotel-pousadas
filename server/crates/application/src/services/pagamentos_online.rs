//! Casos de uso de pagamentos online (Stripe).
//!
//! Autoridade de valores: o servidor calcula `valor_centavos` a partir do
//! `valor_estadia` persistido — o site informa apenas *o quê* pagar
//! (integral|sinal|saldo), nunca *quanto*. A confirmação da reserva depende
//! exclusivamente de evidência do provedor (webhook validado ou consulta
//! direta na conciliação) — a página de sucesso é só cosmética.
//!
//! Idempotência em três camadas:
//! - sessão Stripe com `Idempotency-Key` (retry-safe no provedor);
//! - inbox `pagamento_webhook_evento.event_id` UNIQUE (evento duplicado é no-op);
//! - `confirmar_pago` guardado por `status != 'pago'` (efeito único).

use crate::actor::Ator;
use crate::dto::{
    CheckoutPublicoInput, CheckoutPublicoOutput, PagamentoResumoPublico, ReembolsarPagamentoInput,
    ReembolsoOutput, StatusPublicoOutput, SyncPendentesOutput,
};
use crate::error::AppResult;
use clarituz_domain::entities::{AmbienteIntegracao, ProvedorIntegracao};
use clarituz_domain::entities::{NovaAuditoriaPagamento, PagamentoOnline, WebhookEvento};
use clarituz_domain::enums::{
    PagamentoReservaSite, StatusPagamento, StatusProcWebhook, StatusReserva, TipoPagamento,
};
use clarituz_domain::events::{Aviso, TipoAviso};
use clarituz_domain::ports::{
    EventoPublisher, FiltroPagamento, GatewayResolver, IntegracaoRepository, NovaCheckout,
    NovaTentativa, NovoEventoWebhook, NovoPagamento, PagamentoRepository, PagamentoView,
    PaymentGateway, ReceitaAcomodacao, ReservaRepository, ResolucaoGateway, ResumoFinanceiro,
    StatusPi, ESCOPO_PAGAMENTOS_SITE,
};
use clarituz_domain::DomainError;
use clarituz_shared::{Page, PageParams};
use rust_decimal::Decimal;
use serde_json::json;
use std::sync::Arc;
use tracing::{info, instrument, warn};
use uuid::Uuid;

pub struct PagamentosOnlineService {
    pagamentos: Arc<dyn PagamentoRepository>,
    reservas: Arc<dyn ReservaRepository>,
    /// Gateway Stripe do ambiente — fallback enquanto não houver
    /// `integracao` persistida habilitada (comportamento legado).
    gateway_env: Option<Arc<dyn PaymentGateway>>,
    /// Resolução dinâmica de configuração persistida — `None` sem vault.
    resolver: Option<Arc<dyn GatewayResolver>>,
    integracoes: Option<Arc<dyn IntegracaoRepository>>,
    eventos: Arc<dyn EventoPublisher>,
    sinal_percentual: u32,
    hold_minutos: i64,
    success_url: String,
    cancel_url: String,
    /// URL pública da API — origem das `notification_url` por sessão.
    public_api_url: Option<String>,
    /// Comunicação transacional pós-reserva — confirmação/cancelamento
    /// sinalizados somente na transição real de estado.
    comunicacao: Option<Arc<crate::services::comunicacao::ComunicacaoService>>,
    /// A chave Stripe do env é de produção (`sk_live_`). Sem integração
    /// persistida, só credencial live expõe checkout público — em modo
    /// teste a reserva segue registrada e o pagamento fica na recepção.
    env_live: bool,
}

/// Gateway + identidade a gravar no pagamento.
struct Resolvido {
    gateway: Arc<dyn PaymentGateway>,
    provedor: ProvedorIntegracao,
    ambiente: Option<AmbienteIntegracao>,
    idintegracao: Option<i64>,
}

impl PagamentosOnlineService {
    #[allow(clippy::too_many_arguments)]
    pub fn new(
        pagamentos: Arc<dyn PagamentoRepository>,
        reservas: Arc<dyn ReservaRepository>,
        gateway_env: Option<Arc<dyn PaymentGateway>>,
        resolver: Option<Arc<dyn GatewayResolver>>,
        integracoes: Option<Arc<dyn IntegracaoRepository>>,
        eventos: Arc<dyn EventoPublisher>,
        sinal_percentual: u32,
        hold_minutos: i64,
        success_url: String,
        cancel_url: String,
        public_api_url: Option<String>,
        comunicacao: Option<Arc<crate::services::comunicacao::ComunicacaoService>>,
        env_live: bool,
    ) -> Self {
        Self {
            pagamentos,
            reservas,
            gateway_env,
            resolver,
            integracoes,
            eventos,
            sinal_percentual,
            hold_minutos,
            success_url,
            cancel_url,
            public_api_url,
            comunicacao,
            env_live,
        }
    }

    /// Checkout público só existe com pagamento realmente em produção:
    /// integração padrão do site em `producao` resolvendo gateway
    /// próprio, ou — sem integração — a chave `sk_live_` do env. Em
    /// modo teste o site registra a pré-reserva e direciona o
    /// pagamento à recepção.
    pub async fn pagamento_online_ativo(&self) -> bool {
        if let (Some(resolver), Some(integracoes)) = (&self.resolver, &self.integracoes) {
            match integracoes.padrao(ESCOPO_PAGAMENTOS_SITE).await {
                Ok(Some((provedor, ambiente, _))) => {
                    if ambiente != AmbienteIntegracao::Producao {
                        return false;
                    }
                    return match resolver.resolver(provedor, ambiente).await {
                        Ok(ResolucaoGateway::Persistida(_)) => true,
                        // Integração producao caindo no gateway do env:
                        // só é live se a própria chave do env for live.
                        Ok(ResolucaoGateway::Ambiente(_)) => self.env_live,
                        _ => false,
                    };
                }
                Ok(None) => {}
                Err(e) => {
                    warn!(erro = %e, "consulta à integração padrão de pagamentos falhou");
                    return false;
                }
            }
        }
        self.gateway_env.is_some() && self.env_live
    }

    /// Efeito colateral da liquidação real — chamado só quando
    /// `confirmar_pago` reportou transição. Extra aplica seu efeito na
    /// reserva (early/late/upgrade + receita) e avisa a recepção;
    /// estadia sinaliza a confirmação transacional ao hóspede.
    async fn pos_liquidacao(&self, p: &PagamentoOnline) -> AppResult<()> {
        if p.tipo != TipoPagamento::Extra {
            self.sinalizar_confirmacao(p.idreserva).await;
            return Ok(());
        }
        let ctx = p.contexto.clone().unwrap_or_else(|| json!({}));
        // Falha propaga → evento marcado 'falhou' e reprocessável; o
        // dinheiro já está liquidado e a reserva fica visível na trilha.
        self.reservas
            .aplicar_extra(
                p.idreserva,
                &ctx,
                p.valor_centavos,
                clarituz_domain::entities::NovoLog {
                    idfuncionario: None,
                    acao: "extra_pago".into(),
                    obs: format!(
                        "Extra pago online — {}",
                        ctx["oferta"].as_str().unwrap_or("?")
                    ),
                    tabela: "reserva",
                    idtabela: p.idreserva,
                    dados: Some(ctx.clone()),
                },
            )
            .await?;
        self.eventos.avisar(
            Aviso::novo(
                TipoAviso::Sucesso,
                "Extra vendido pelo portal",
                format!(
                    "Reserva #{} — {} (R$ {:.2})",
                    p.idreserva,
                    ctx["oferta"].as_str().unwrap_or("extra"),
                    p.valor_reais()
                ),
            )
            .dados(json!({"idreserva": p.idreserva, "idpagamento": p.id})),
        );
        Ok(())
    }

    /// Dispara a comunicação de confirmação — chamado só quando
    /// `confirmar_pago` reportou transição real (dedup no outbox torna
    /// chamadas repetidas inofensivas). Falha de envio nunca desfaz o
    /// pagamento já liquidado.
    async fn sinalizar_confirmacao(&self, idreserva: i64) {
        if let Some(c) = &self.comunicacao {
            if let Err(e) = c.sinalizar_reserva_confirmada(idreserva).await {
                warn!(idreserva, erro = %e, "pós-reserva: confirmação falhou");
            }
        }
    }

    /// Cancelamento da reserva (hold expirado) — suprime pendências e
    /// registra o aviso de cancelamento.
    async fn sinalizar_cancelamento(&self, idreserva: i64) {
        if let Some(c) = &self.comunicacao {
            if let Err(e) = c.sinalizar_reserva_cancelada(idreserva).await {
                warn!(idreserva, erro = %e, "pós-reserva: cancelamento falhou");
            }
        }
    }

    /// Gateway para NOVA cobrança: provedor padrão persistido tem
    /// precedência; sem padrão (ou padrão indisponível) cai no Stripe
    /// legado do env — nunca troca de provedor silenciosamente após erro.
    async fn gateway_nova_cobranca(&self) -> Result<Resolvido, DomainError> {
        if let (Some(resolver), Some(integracoes)) = (&self.resolver, &self.integracoes) {
            if let Some((provedor, ambiente, idintegracao)) =
                integracoes.padrao(ESCOPO_PAGAMENTOS_SITE).await?
            {
                match resolver.resolver(provedor, ambiente).await? {
                    ResolucaoGateway::Persistida(gw) | ResolucaoGateway::Ambiente(gw) => {
                        return Ok(Resolvido {
                            gateway: gw,
                            provedor,
                            ambiente: Some(ambiente),
                            idintegracao: Some(idintegracao),
                        });
                    }
                    ResolucaoGateway::Indisponivel => {
                        warn!(provedor = provedor.as_str(), "provedor padrão indisponível");
                        return Err(DomainError::regra(
                            "Pagamento online indisponível no momento.",
                        ));
                    }
                }
            }
        }
        let gateway = self
            .gateway_env
            .clone()
            .ok_or_else(|| DomainError::regra("Pagamento online indisponível no momento."))?;
        Ok(Resolvido {
            gateway,
            provedor: ProvedorIntegracao::Stripe,
            ambiente: None,
            idintegracao: None,
        })
    }

    /// Gateway do provedor ORIGINAL do pagamento — reembolso e
    /// conciliação nunca consultam outro provedor (janela de transição:
    /// config desativada ainda resolve para histórico).
    async fn gateway_do_pagamento(
        &self,
        p: &PagamentoOnline,
    ) -> Result<Arc<dyn PaymentGateway>, DomainError> {
        if let Some(resolver) = &self.resolver {
            let provedor =
                ProvedorIntegracao::parse(&p.provedor).unwrap_or(ProvedorIntegracao::Stripe);
            let ambiente = p
                .ambiente
                .as_deref()
                .and_then(AmbienteIntegracao::parse)
                .unwrap_or(AmbienteIntegracao::Producao);
            // Pagamento legado Stripe sem integração → env.
            if p.idintegracao.is_none() && provedor == ProvedorIntegracao::Stripe {
                if let Some(gw) = &self.gateway_env {
                    return Ok(gw.clone());
                }
            }
            if p.idintegracao.is_some() {
                match resolver.resolver_historico(provedor, ambiente).await? {
                    ResolucaoGateway::Persistida(gw) | ResolucaoGateway::Ambiente(gw) => {
                        return Ok(gw)
                    }
                    ResolucaoGateway::Indisponivel => {}
                }
            }
        }
        self.gateway_env.clone().ok_or_else(|| {
            DomainError::regra(
                "Provedor de pagamento original indisponível — operação bloqueada por segurança.",
            )
        })
    }

    // -- fluxo público (site) --------------------------------------------------

    /// Valor de uma cobrança pública SEM efeito colateral — mesma regra do
    /// checkout (status, hold, total − pago, sinal%), para o Pix direto
    /// exibir QR/copia-e-cola com o número exato que o hóspede verá.
    pub async fn valor_cobranca_publico(
        &self,
        token: Uuid,
        tipo: TipoPagamento,
    ) -> AppResult<(i64, i64)> {
        let idreserva = self
            .pagamentos
            .reserva_por_token(token)
            .await?
            .ok_or_else(|| DomainError::nao_encontrado("Reserva não encontrada."))?;
        let reserva = self
            .reservas
            .buscar_detalhe(idreserva)
            .await?
            .ok_or_else(|| DomainError::nao_encontrado("Reserva não encontrada."))?;
        if reserva.pagamento_site == Some(PagamentoReservaSite::Infinitepay) {
            return Err(DomainError::conflito(
                "Use o checkout InfinitePay já escolhido para esta reserva.",
            )
            .into());
        }
        if reserva.pagamento_site == Some(PagamentoReservaSite::Recepcao) {
            return Err(DomainError::conflito(
                "A opção selecionada nesta reserva foi pagamento na recepção.",
            )
            .into());
        }
        if reserva.status != StatusReserva::Pendente {
            return Err(
                DomainError::conflito("Esta reserva não está aguardando pagamento.").into(),
            );
        }
        if let Some(exp) = reserva_expira(&reserva) {
            if exp < chrono::Utc::now() {
                return Err(DomainError::conflito(
                    "O prazo de pagamento desta reserva expirou. Faça uma nova reserva.",
                )
                .into());
            }
        }
        let total = reserva
            .consumo
            .as_ref()
            .map(|c| c.valor_estadia)
            .filter(|v| *v > Decimal::ZERO)
            .ok_or_else(|| DomainError::regra("Reserva sem valor de estadia."))?;
        let total_centavos = centavos(total)?;
        let ja_pago = self.centavos_pagos(idreserva).await?;
        if reserva.pagamento_site == Some(PagamentoReservaSite::Pix) && tipo == TipoPagamento::Sinal
        {
            return Err(DomainError::regra(
                "O Pix escolhido nesta reserva cobre o saldo da estadia.",
            )
            .into());
        }
        let valor_centavos = match tipo {
            // Integral e Saldo quitam o restante — integral só é oferecido
            // quando nada foi pago, então convergem para o mesmo valor.
            TipoPagamento::Integral | TipoPagamento::Saldo => total_centavos - ja_pago,
            TipoPagamento::Sinal => total_centavos * i64::from(self.sinal_percentual) / 100,
            TipoPagamento::Extra => {
                return Err(DomainError::validacao("Tipo de pagamento inválido.").into())
            }
        };
        if valor_centavos <= 0 {
            return Err(DomainError::regra("Não há saldo a pagar nesta reserva.").into());
        }
        Ok((idreserva, valor_centavos))
    }

    /// Cria sessão de checkout para a reserva identificada pelo token
    /// público opaco. Recalcula o valor no servidor — o corpo da request
    /// nunca traz dinheiro.
    #[instrument(skip(self, input))]
    pub async fn criar_checkout_publico(
        &self,
        input: CheckoutPublicoInput,
    ) -> AppResult<CheckoutPublicoOutput> {
        if !self.pagamento_online_ativo().await {
            return Err(DomainError::regra(
                "Pagamento online temporariamente indisponível — quite na recepção no check-in.",
            )
            .into());
        }
        let resolvido = self.gateway_nova_cobranca().await?;
        let idreserva = self
            .pagamentos
            .reserva_por_token(input.token)
            .await?
            .ok_or_else(|| DomainError::nao_encontrado("Reserva não encontrada."))?;

        let reserva = self
            .reservas
            .buscar_detalhe(idreserva)
            .await?
            .ok_or_else(|| DomainError::nao_encontrado("Reserva não encontrada."))?;

        if reserva.pagamento_site.is_some() {
            // A escolha explícita define a forma de cobrança do site. A
            // sessão Stripe continua disponível para links legados.
            return Err(
                DomainError::conflito("Use a forma de pagamento escolhida nesta reserva.").into(),
            );
        }

        if reserva.status != clarituz_domain::enums::StatusReserva::Pendente {
            return Err(
                DomainError::conflito("Esta reserva não está aguardando pagamento.").into(),
            );
        }
        if let Some(exp) = reserva_expira(&reserva) {
            if exp < chrono::Utc::now() {
                return Err(DomainError::conflito(
                    "O prazo de pagamento desta reserva expirou. Faça uma nova reserva.",
                )
                .into());
            }
        }

        let total = reserva
            .consumo
            .as_ref()
            .map(|c| c.valor_estadia)
            .filter(|v| *v > Decimal::ZERO)
            .ok_or_else(|| DomainError::regra("Reserva sem valor de estadia."))?;
        let total_centavos = centavos(total)?;
        let ja_pago = self.centavos_pagos(idreserva).await?;

        let (tipo, valor_centavos) = match input.tipo {
            TipoPagamento::Integral => (TipoPagamento::Integral, total_centavos - ja_pago),
            TipoPagamento::Sinal => {
                let sinal = total_centavos * i64::from(self.sinal_percentual) / 100;
                (TipoPagamento::Sinal, sinal)
            }
            TipoPagamento::Saldo => (TipoPagamento::Saldo, total_centavos - ja_pago),
            // Extra não amortiza estadia — fluxo próprio pelo portal.
            TipoPagamento::Extra => {
                return Err(DomainError::validacao("Tipo de pagamento inválido.").into())
            }
        };
        if valor_centavos <= 0 {
            return Err(DomainError::regra("Não há saldo a pagar nesta reserva.").into());
        }

        // Reuso idempotente: pagamento cobrável do mesmo tipo com sessão
        // aberta devolve a URL existente — clique duplo não gera 2 sessões.
        for p in self.pagamentos.listar_da_reserva(idreserva).await? {
            if p.tipo == tipo && p.status == StatusPagamento::Pendente {
                if let Some(t) = self.pagamentos.tentativa_aberta(p.id).await? {
                    if let Some(url) = t.session_url.clone() {
                        return Ok(CheckoutPublicoOutput {
                            checkout_url: url,
                            valor_centavos: p.valor_centavos,
                            expira_em: t.expires_em,
                            idpagamento: p.id,
                        });
                    }
                }
            }
        }

        let pagamento = self
            .pagamentos
            .criar(&NovoPagamento {
                idreserva,
                tipo,
                valor_centavos,
                provedor: resolvido.provedor.as_str().into(),
                ambiente: resolvido.ambiente.map(|a| a.as_str().into()),
                idintegracao: resolvido.idintegracao,
                contexto: None,
            })
            .await?;

        self.finalizar_checkout(
            &resolvido,
            &reserva,
            &pagamento,
            format!(
                "Reserva #{} — {} ({} → {})",
                reserva.id,
                reserva.acomodacao_nome,
                reserva.entradaprevista.format("%d/%m/%Y"),
                reserva.saidaprevista.format("%d/%m/%Y")
            ),
            input.token,
        )
        .await
    }

    /// Checkout de um extra vendido pelo portal — a oferta já chega
    /// revalidada pelo `ReservasService` (rota compõe os dois); aqui só
    /// se cria a cobrança `tipo = 'extra'` com o `contexto` que o webhook
    /// usará para aplicar o efeito na reserva.
    #[instrument(skip(self, oferta))]
    pub async fn criar_checkout_extra(
        &self,
        token: Uuid,
        oferta: &crate::dto::OfertaCheckout,
    ) -> AppResult<CheckoutPublicoOutput> {
        if !self.pagamento_online_ativo().await {
            return Err(
                DomainError::regra("Pagamento online temporariamente indisponível.").into(),
            );
        }
        let resolvido = self.gateway_nova_cobranca().await?;
        let reserva = self
            .reservas
            .buscar_detalhe(oferta.idreserva)
            .await?
            .ok_or_else(|| DomainError::nao_encontrado("Reserva não encontrada."))?;

        // Reuso idempotente por oferta: pagamento extra pendente com o
        // MESMO contexto devolve a sessão aberta — clique duplo não
        // duplica cobrança nem efeito.
        for p in self.pagamentos.listar_da_reserva(oferta.idreserva).await? {
            let mesmo = p.tipo == TipoPagamento::Extra
                && p.contexto.as_ref().and_then(|c| c["oferta"].as_str()) == Some(oferta.oferta)
                && p.contexto.as_ref().and_then(|c| c["idacomodacao"].as_i64())
                    == oferta.idacomodacao;
            if mesmo && p.status == StatusPagamento::Pendente {
                if let Some(t) = self.pagamentos.tentativa_aberta(p.id).await? {
                    if let Some(url) = t.session_url.clone() {
                        return Ok(CheckoutPublicoOutput {
                            checkout_url: url,
                            valor_centavos: p.valor_centavos,
                            expira_em: t.expires_em,
                            idpagamento: p.id,
                        });
                    }
                }
            }
        }

        let pagamento = self
            .pagamentos
            .criar(&NovoPagamento {
                idreserva: oferta.idreserva,
                tipo: TipoPagamento::Extra,
                valor_centavos: oferta.valor_centavos,
                provedor: resolvido.provedor.as_str().into(),
                ambiente: resolvido.ambiente.map(|a| a.as_str().into()),
                idintegracao: resolvido.idintegracao,
                contexto: Some(json!({
                    "oferta": oferta.oferta,
                    "idacomodacao": oferta.idacomodacao,
                })),
            })
            .await?;

        self.finalizar_checkout(
            &resolvido,
            &reserva,
            &pagamento,
            oferta.descricao.clone(),
            token,
        )
        .await
    }

    /// Cria a sessão no gateway + registra a tentativa — tail comum do
    /// checkout de estadia e do checkout de extra.
    async fn finalizar_checkout(
        &self,
        resolvido: &Resolvido,
        reserva: &clarituz_domain::queries::ReservaDetalhe,
        pagamento: &PagamentoOnline,
        descricao: String,
        token: Uuid,
    ) -> AppResult<CheckoutPublicoOutput> {
        let hold = chrono::Utc::now() + chrono::Duration::minutes(self.hold_minutos);
        let sessao = resolvido
            .gateway
            .criar_checkout(&NovaCheckout {
                idpagamento: pagamento.id,
                idreserva: reserva.id,
                descricao,
                valor_centavos: pagamento.valor_centavos,
                tipo: pagamento.tipo,
                expires_em: hold,
                // Retorno identificado pelo token opaco — nunca o id
                // sequencial, que seria enumerável na URL do site.
                success_url: format!("{}?token={}", self.success_url, token),
                cancel_url: format!("{}?token={}", self.cancel_url, token),
                idempotency_key: Uuid::new_v4(),
                pagador: Some(clarituz_domain::ports::PagadorCheckout {
                    nome: reserva.cliente_nome.clone(),
                    documento: reserva.cliente_cpf.clone(),
                    email: reserva.cliente_email.clone(),
                    telefone: reserva.cliente_telefone.clone(),
                }),
                notification_url: self.public_api_url.as_ref().map(|b| {
                    format!(
                        "{}/api/v1/webhooks/{}",
                        b.trim_end_matches('/'),
                        resolvido.provedor.as_str()
                    )
                }),
            })
            .await
            .inspect_err(|_| {
                warn!(
                    idpagamento = pagamento.id,
                    provedor = resolvido.provedor.as_str(),
                    "falha ao criar checkout"
                );
            })?;

        self.pagamentos
            .registrar_tentativa(&NovaTentativa {
                idpagamento: pagamento.id,
                session_id: sessao.session_id,
                session_url: Some(sessao.url.clone()),
                expires_em: sessao.expires_em,
            })
            .await?;

        metrics::counter!("clarituz_pagamentos_checkout_criado_total").increment(1);
        Ok(CheckoutPublicoOutput {
            checkout_url: sessao.url,
            valor_centavos: pagamento.valor_centavos,
            expira_em: sessao.expires_em,
            idpagamento: pagamento.id,
        })
    }

    /// Status para a página pós-redirect e para a página de pagamento por
    /// link — só leitura, sem efeito colateral. A confirmação real chega
    /// pelo webhook; esta rota apenas reflete o estado já persistido.
    pub async fn status_publico(&self, token: Uuid) -> AppResult<StatusPublicoOutput> {
        let idreserva = self
            .pagamentos
            .reserva_por_token(token)
            .await?
            .ok_or_else(|| DomainError::nao_encontrado("Reserva não encontrada."))?;
        let reserva = self
            .reservas
            .buscar_detalhe(idreserva)
            .await?
            .ok_or_else(|| DomainError::nao_encontrado("Reserva não encontrada."))?;
        let pagamentos = self.pagamentos.listar_da_reserva(idreserva).await?;
        let pago_online: i64 = pagamentos
            .iter()
            .filter(|p| p.status == StatusPagamento::Pago)
            .map(|p| p.valor_centavos)
            .sum();
        // A escolha não confirma a reserva; o recebimento registrado sim.
        // Preserve o comportamento do link legado quando a escolha não veio.
        let pago_centavos = if reserva.pagamento_site.is_some() {
            pago_online + self.pagamentos.centavos_manuais_reserva(idreserva).await?
        } else {
            pago_online
        };
        let valor_total_centavos = match reserva.consumo.as_ref().map(|c| c.valor_estadia) {
            Some(v) if v > Decimal::ZERO => centavos(v)?,
            _ => 0,
        };
        let pagamento_confirmado = if reserva.pagamento_site.is_some() {
            valor_total_centavos > 0 && pago_centavos >= valor_total_centavos
        } else {
            pago_centavos > 0
        };
        // A garantia existe apenas se persistida na criação, e não muda
        // quando o estabelecimento desliga ou ativa a política depois.
        let recepcao_garantida = reserva.pagamento_site == Some(PagamentoReservaSite::Recepcao)
            && reserva.expira_em.is_none();
        let confirmada = (pagamento_confirmado || recepcao_garantida)
            && reserva.status != StatusReserva::Cancelada;
        let prazo_expirado = reserva.status == StatusReserva::Pendente
            && !confirmada
            && reserva
                .expira_em
                .is_some_and(|prazo| prazo <= chrono::Utc::now());
        Ok(StatusPublicoOutput {
            status_reserva: reserva.status,
            pagamento: reserva.pagamento_site,
            prazo_expirado,
            confirmada,
            pagamento_confirmado,
            hospede: reserva.cliente_nome.clone(),
            acomodacao: format!(
                "{} Nº{}",
                reserva.acomodacao_nome, reserva.acomodacao_numero
            ),
            entrada: reserva.entradaprevista,
            saida: reserva.saidaprevista,
            valor_total_centavos,
            pago_centavos,
            sinal_percentual: self.sinal_percentual,
            expira_em: if reserva.pagamento_site.is_some() && confirmada {
                None
            } else {
                reserva.expira_em
            },
            pagamentos: pagamentos
                .iter()
                .map(|p| PagamentoResumoPublico {
                    tipo: p.tipo,
                    status: p.status,
                    valor_centavos: p.valor_centavos,
                    metodo: p.metodo.clone(),
                })
                .collect(),
        })
    }

    /// Inbox idempotente — retorna `false` se o evento já existia.
    pub async fn registrar_evento(&self, evento: &NovoEventoWebhook) -> AppResult<bool> {
        let novo = self.pagamentos.registrar_evento(evento).await?;
        metrics::counter!("clarituz_pagamentos_webhook_recebidos_total").increment(1);
        if !novo {
            metrics::counter!("clarituz_pagamentos_webhook_duplicados_total").increment(1);
        }
        Ok(novo)
    }

    pub async fn marcar_evento(
        &self,
        provedor: &str,
        event_id: &str,
        status: StatusProcWebhook,
        erro: Option<&str>,
    ) -> AppResult<()> {
        Ok(self
            .pagamentos
            .marcar_evento(provedor, event_id, status, erro)
            .await?)
    }

    // -- webhook (chamado pela rota após validar assinatura + inbox) -----------

    /// Despacha o evento persistido por provedor — cada um com seu
    /// contrato de evidência. Erros retornam para a rota marcar
    /// `falhou` e o sweeper re-tentar — evento nunca é perdido.
    #[instrument(skip(self, evento), fields(event_id = %evento.event_id, tipo = %evento.event_type))]
    pub async fn processar_evento(&self, evento: &WebhookEvento) -> AppResult<()> {
        match ProvedorIntegracao::parse(&evento.provedor) {
            Some(ProvedorIntegracao::Pagbank) => self.processar_pagbank(evento).await,
            Some(ProvedorIntegracao::Mercadopago) => self.processar_mercadopago(evento).await,
            _ => self.processar_stripe(evento).await,
        }
    }

    async fn processar_stripe(&self, evento: &WebhookEvento) -> AppResult<()> {
        let obj = &evento.payload["data"]["object"];
        match evento.event_type.as_str() {
            "checkout.session.completed" => {
                // Só confirma com evidência de liquidação — métodos
                // assíncronos (boleto/pix legado) chegam `unpaid` e
                // continuam pendentes até `payment_intent.succeeded`.
                if obj["payment_status"].as_str() != Some("paid") {
                    return Ok(());
                }
                let session_id = obj["id"].as_str().unwrap_or_default();
                let pi_id = obj["payment_intent"].as_str().unwrap_or_default();
                let metodo = obj["payment_method_types"][0].as_str();
                self.confirmar_por_session(session_id, pi_id, metodo).await
            }
            "payment_intent.succeeded" => {
                let pi_id = obj["id"].as_str().unwrap_or_default();
                let metodo = obj["payment_method_types"][0].as_str();
                self.confirmar_por_pi(pi_id, metodo).await
            }
            "checkout.session.expired" => {
                let session_id = obj["id"].as_str().unwrap_or_default();
                self.expirar_por_session(session_id).await
            }
            "payment_intent.payment_failed" => {
                let pi_id = obj["id"].as_str().unwrap_or_default();
                self.falhar_por_pi(pi_id).await
            }
            "charge.refunded" => {
                let pi_id = obj["payment_intent"].as_str().unwrap_or_default();
                self.refletir_reembolso_por_pi(pi_id).await
            }
            _ => Ok(()), // evento fora do escopo → rota marca 'ignorado'
        }
    }

    /// Confirmação por `payment_intent.succeeded` — evidência de
    /// liquidação de métodos assíncronos.
    async fn confirmar_por_pi(&self, pi_id: &str, metodo: Option<&str>) -> AppResult<()> {
        let Some(p) = self.pagamentos.buscar_por_pi(pi_id).await? else {
            return Ok(());
        };
        if p.status.liquidado() {
            return Ok(());
        }
        if self
            .pagamentos
            .confirmar_pago(
                p.id,
                pi_id,
                metodo,
                NovaAuditoriaPagamento {
                    idpagamento: p.id,
                    ator_tipo: "stripe",
                    ator_id: None,
                    acao: "pago",
                    dados: Some(json!({"pi": pi_id})),
                },
            )
            .await?
        {
            self.pos_liquidacao(&p).await?;
        }
        info!(idpagamento = p.id, "pagamento confirmado (pi.succeeded)");
        Ok(())
    }

    /// Gateway da integração que originou o evento — janela de
    /// transição: integração desativada depois do pagamento ainda
    /// processa o que está em voo.
    async fn gateway_do_evento(
        &self,
        evento: &WebhookEvento,
    ) -> Result<Option<Arc<dyn PaymentGateway>>, DomainError> {
        let (Some(resolver), Some(integracoes)) = (&self.resolver, &self.integracoes) else {
            return Ok(None);
        };
        let Some(idint) = evento.idintegracao else {
            return Ok(None);
        };
        let Some(i) = integracoes.buscar_por_id(idint).await? else {
            return Ok(None);
        };
        match resolver.resolver_historico(i.provedor, i.ambiente).await? {
            ResolucaoGateway::Persistida(gw) | ResolucaoGateway::Ambiente(gw) => Ok(Some(gw)),
            ResolucaoGateway::Indisponivel => Ok(None),
        }
    }

    /// PagBank — fetch-back: o payload traz a referência; o estado real
    /// vem de `consultar_pagamento` na API (payload nunca é a verdade).
    async fn processar_pagbank(&self, evento: &WebhookEvento) -> AppResult<()> {
        // ids possíveis na notificação de checkout: charge (CHAR_) ou ordem.
        let ref_id = evento.payload["charges"]
            .get(0)
            .and_then(|c| c["id"].as_str())
            .or_else(|| evento.payload["id"].as_str())
            .unwrap_or_default()
            .to_string();
        if ref_id.is_empty() {
            warn!(event_id = %evento.event_id, "pagbank: evento sem id de recurso");
            return Ok(());
        }
        let Some(gw) = self.gateway_do_evento(evento).await? else {
            warn!(event_id = %evento.event_id, "pagbank: gateway indisponível");
            return Ok(());
        };
        let consulta = gw.consultar_pagamento(&ref_id).await?;
        self.aplicar_consulta(evento.idintegracao, "pagbank", &consulta)
            .await
    }

    /// Mercado Pago — fetch-back: `data.id` → `GET /v1/payments/{id}`.
    async fn processar_mercadopago(&self, evento: &WebhookEvento) -> AppResult<()> {
        if evento.event_type != "payment" {
            return Ok(()); // merchant_order etc. — fora do escopo
        }
        let ref_id = evento.payload["data"]["id"]
            .as_str()
            .map(str::to_string)
            .or_else(|| evento.payload["data"]["id"].as_i64().map(|i| i.to_string()))
            .unwrap_or_default();
        if ref_id.is_empty() {
            warn!(event_id = %evento.event_id, "mercadopago: evento sem data.id");
            return Ok(());
        }
        let Some(gw) = self.gateway_do_evento(evento).await? else {
            warn!(event_id = %evento.event_id, "mercadopago: gateway indisponível");
            return Ok(());
        };
        let consulta = gw.consultar_pagamento(&ref_id).await?;
        self.aplicar_consulta(evento.idintegracao, "mercadopago", &consulta)
            .await
    }

    /// Aplica o estado autoritativo da consulta ao pagamento interno —
    /// compartilhado pelos fetch-back (PagBank/MP) e pela conciliação.
    async fn aplicar_consulta(
        &self,
        _idintegracao: Option<i64>,
        ator_tipo: &'static str,
        consulta: &clarituz_domain::ports::ConsultaPagamento,
    ) -> AppResult<()> {
        let Some(idpagamento) = consulta
            .referencia
            .as_deref()
            .and_then(|r| r.parse::<i64>().ok())
        else {
            warn!(ator = ator_tipo, "consulta sem referência interna");
            return Ok(());
        };
        let Some(p) = self.pagamentos.buscar(idpagamento).await? else {
            warn!(idpagamento, ator = ator_tipo, "pagamento desconhecido");
            return Ok(());
        };
        if p.status.liquidado() {
            return Ok(());
        }
        match consulta.status {
            StatusPi::Pago => {
                // Grava a referência canônica do provedor em `pi_id`.
                self.confirmar_pagamento_provider(
                    &p,
                    consulta.id_provedor.as_deref().unwrap_or_default(),
                    ator_tipo,
                )
                .await
            }
            StatusPi::Falhou | StatusPi::Cancelado => {
                self.pagamentos
                    .marcar_status(
                        p.id,
                        StatusPagamento::Falhou,
                        NovaAuditoriaPagamento {
                            idpagamento: p.id,
                            ator_tipo,
                            ator_id: None,
                            acao: "falhou",
                            dados: Some(json!({
                                "status": format!("{:?}", consulta.status),
                                "motivo": consulta.status_detail,
                            })),
                        },
                    )
                    .await?;
                Ok(())
            }
            _ => Ok(()), // pendente/processando — aguarda evidência
        }
    }

    /// Confirmação compartilhada dos fetch-back (PagBank/MP): a reserva
    /// pode ter expirado — o pagamento confirma, mas a auditoria marca
    /// a exceção para a recepção resolver (não reconfirma acomodação).
    async fn confirmar_pagamento_provider(
        &self,
        p: &PagamentoOnline,
        ref_id: &str,
        ator_tipo: &'static str,
    ) -> AppResult<()> {
        let reserva_cancelada = self
            .reservas
            .buscar(p.idreserva)
            .await?
            .is_some_and(|r| r.status == clarituz_domain::enums::StatusReserva::Cancelada);
        if self
            .pagamentos
            .confirmar_pago(
                p.id,
                ref_id,
                None,
                NovaAuditoriaPagamento {
                    idpagamento: p.id,
                    ator_tipo,
                    ator_id: None,
                    acao: if reserva_cancelada {
                        "pago_pos_expiracao"
                    } else {
                        "pago"
                    },
                    dados: Some(json!({
                        "ref": ref_id,
                        "reserva_cancelada": reserva_cancelada,
                    })),
                },
            )
            .await?
        {
            self.pos_liquidacao(p).await?;
        }
        metrics::counter!("clarituz_pagamentos_confirmados_total").increment(1);
        info!(
            idpagamento = p.id,
            reserva_cancelada, "pagamento confirmado"
        );
        self.eventos.avisar(
            Aviso::novo(
                if reserva_cancelada {
                    TipoAviso::Alerta
                } else {
                    TipoAviso::Sucesso
                },
                if reserva_cancelada {
                    "Pagamento após expiração"
                } else {
                    "Pagamento confirmado"
                },
                format!(
                    "Reserva #{} — pagamento de R$ {:.2} recebido ({}).{}",
                    p.idreserva,
                    p.valor_reais(),
                    ator_tipo,
                    if reserva_cancelada {
                        " A reserva expirou — verifique realocação ou reembolso."
                    } else {
                        ""
                    }
                ),
            )
            .dados(json!({"idreserva": p.idreserva, "idpagamento": p.id})),
        );
        Ok(())
    }

    async fn confirmar_por_session(
        &self,
        session_id: &str,
        pi_id: &str,
        metodo: Option<&str>,
    ) -> AppResult<()> {
        self.pagamentos
            .marcar_tentativa_status(session_id, "paga")
            .await?;
        let Some(p) = self.pagamentos.buscar_por_session(session_id).await? else {
            warn!(session_id, "webhook: sessão desconhecida");
            return Ok(());
        };
        if p.status.liquidado() {
            return Ok(()); // duplicado/fora de ordem — idempotente
        }
        if self
            .pagamentos
            .confirmar_pago(
                p.id,
                pi_id,
                metodo,
                NovaAuditoriaPagamento {
                    idpagamento: p.id,
                    ator_tipo: "stripe",
                    ator_id: None,
                    acao: "pago",
                    dados: Some(json!({"session_id": session_id, "pi": pi_id})),
                },
            )
            .await?
        {
            self.pos_liquidacao(&p).await?;
        }
        metrics::counter!("clarituz_pagamentos_confirmados_total").increment(1);
        info!(
            idpagamento = p.id,
            idreserva = p.idreserva,
            "pagamento confirmado"
        );
        self.eventos.avisar(
            Aviso::novo(
                TipoAviso::Sucesso,
                "Pagamento confirmado",
                format!(
                    "Reserva #{} — pagamento de R$ {:.2} recebido ({}).",
                    p.idreserva,
                    p.valor_reais(),
                    metodo.unwrap_or("stripe")
                ),
            )
            .dados(json!({"idreserva": p.idreserva, "idpagamento": p.id})),
        );
        Ok(())
    }

    async fn expirar_por_session(&self, session_id: &str) -> AppResult<()> {
        self.pagamentos
            .marcar_tentativa_status(session_id, "expirada")
            .await?;
        let Some(p) = self.pagamentos.buscar_por_session(session_id).await? else {
            return Ok(());
        };
        // Se não resta tentativa aberta e o pagamento segue pendente → expirado.
        if p.status == StatusPagamento::Pendente
            && self.pagamentos.tentativa_aberta(p.id).await?.is_none()
        {
            self.pagamentos
                .marcar_status(
                    p.id,
                    StatusPagamento::Expirado,
                    NovaAuditoriaPagamento {
                        idpagamento: p.id,
                        ator_tipo: "stripe",
                        ator_id: None,
                        acao: "expirado",
                        dados: Some(json!({"session_id": session_id})),
                    },
                )
                .await?;
        }
        Ok(())
    }

    async fn falhar_por_pi(&self, pi_id: &str) -> AppResult<()> {
        let Some(p) = self.pagamentos.buscar_por_pi(pi_id).await? else {
            return Ok(());
        };
        if p.status.liquidado() {
            return Ok(());
        }
        self.pagamentos
            .marcar_status(
                p.id,
                StatusPagamento::Falhou,
                NovaAuditoriaPagamento {
                    idpagamento: p.id,
                    ator_tipo: "stripe",
                    ator_id: None,
                    acao: "falhou",
                    dados: Some(json!({"pi": pi_id})),
                },
            )
            .await?;
        metrics::counter!("clarituz_pagamentos_recusados_total").increment(1);
        self.eventos.avisar(
            Aviso::novo(
                TipoAviso::Alerta,
                "Pagamento recusado",
                format!(
                    "Reserva #{} — pagamento de R$ {:.2} foi recusado.",
                    p.idreserva,
                    p.valor_reais()
                ),
            )
            .dados(json!({"idreserva": p.idreserva, "idpagamento": p.id})),
        );
        Ok(())
    }

    /// `charge.refunded` — o refund Stripe já concluiu; espelhamos o estado.
    async fn refletir_reembolso_por_pi(&self, pi_id: &str) -> AppResult<()> {
        let Some(p) = self.pagamentos.buscar_por_pi(pi_id).await? else {
            return Ok(());
        };
        self.pagamentos
            .refletir_reembolso(
                p.id,
                NovaAuditoriaPagamento {
                    idpagamento: p.id,
                    ator_tipo: "stripe",
                    ator_id: None,
                    acao: "reembolso_confirmado",
                    dados: Some(json!({"pi": pi_id})),
                },
            )
            .await?;
        Ok(())
    }

    // -- conciliação (sweeper — chamado por task periódica) ---------------------

    /// 1) Holds vencidos → cancela reserva pendente + expira pagamento
    ///    (a constraint de overlap libera a acomodação na hora);
    /// 2) Eventos falhos → reprocessa com contador de tentativas;
    /// 3) Pagamentos 'pendente' com pi → consulta o provedor (recupera
    ///    webhook perdido — reconciliador do spec).
    pub async fn conciliar(&self) -> AppResult<()> {
        for (idreserva, idpagamento) in self.pagamentos.holds_expirados(50).await? {
            self.pagamentos.expirar_hold(idreserva, idpagamento).await?;
            info!(idreserva, "hold expirado — reserva cancelada");
            self.sinalizar_cancelamento(idreserva).await;
            self.eventos.avisar(
                Aviso::novo(
                    TipoAviso::Info,
                    "Reserva expirada",
                    format!("Reserva #{idreserva} expirou sem pagamento e foi liberada."),
                )
                .dados(json!({"idreserva": idreserva})),
            );
        }

        for evento in self.pagamentos.eventos_pendentes(50).await? {
            match self.processar_evento(&evento).await {
                Ok(()) => {
                    self.pagamentos
                        .marcar_evento(
                            &evento.provedor,
                            &evento.event_id,
                            StatusProcWebhook::Processado,
                            None,
                        )
                        .await?;
                }
                Err(e) => {
                    warn!(event_id = %evento.event_id, erro = %e, "webhook retry falhou");
                    self.pagamentos
                        .marcar_evento(
                            &evento.provedor,
                            &evento.event_id,
                            StatusProcWebhook::Falhou,
                            Some(&e.to_string()),
                        )
                        .await?;
                }
            }
        }

        // Reconciliador: cada pendente consulta o SEU provedor (webhook
        // perdido recuperado) — mesma lógica do refresh manual do
        // financeiro.
        for p in self.pagamentos.pendentes_reconciliaveis(50).await? {
            if let Err(e) = self.sincronizar_um(&p, "sistema", None).await {
                warn!(idpagamento = p.id, erro = %e, "conciliação falhou");
            }
        }
        Ok(())
    }

    /// Sincroniza UM pagamento pendente com o provedor — compartilhado
    /// pelo sweeper (`conciliar`, ator 'sistema') e pelo refresh manual
    /// do financeiro (ator do operador). Ref de busca: `pi_id` quando
    /// existe; MP consulta pelo próprio `external_reference`; Stripe
    /// sem pi resolve pela última sessão `cs_…` — cobre webhook perdido.
    /// Retorna `(consultou_provedor, status_mudou)`.
    async fn sincronizar_um(
        &self,
        p: &PagamentoOnline,
        ator_tipo: &'static str,
        ator_id: Option<i64>,
    ) -> AppResult<(bool, bool)> {
        let ref_id = match &p.pi_id {
            Some(pi) => pi.clone(),
            None if p.provedor == "mercadopago" => p.id.to_string(),
            None if p.provedor == "stripe" => match self.pagamentos.ultima_tentativa(p.id).await {
                Ok(Some(t)) => t.session_id,
                Ok(None) => return Ok((false, false)),
                Err(e) => {
                    warn!(idpagamento = p.id, erro = %e, "sync: tentativa não lida");
                    return Ok((false, false));
                }
            },
            None => return Ok((false, false)),
        };
        let gateway = match self.gateway_do_pagamento(p).await {
            Ok(g) => g,
            Err(e) => {
                warn!(idpagamento = p.id, erro = %e, "sync sem gateway");
                return Ok((false, false));
            }
        };
        let consulta = match gateway.consultar_pagamento(&ref_id).await {
            Err(e) => {
                warn!(idpagamento = p.id, erro = %e, "sync: consulta falhou");
                return Ok((false, false));
            }
            Ok(c) => c,
        };
        // Busca por referência pode devolver outro pagamento da conta —
        // confirma só quando a referência bate (ou o provedor a omite).
        if let Some(r) = &consulta.referencia {
            if r != &p.id.to_string() {
                return Ok((false, false));
            }
        }
        // `id_provedor` é o id canônico — a ref de busca nunca vira pi_id.
        let pi = consulta.id_provedor.clone().unwrap_or(ref_id.clone());
        let mut atualizado = false;
        match consulta.status {
            StatusPi::Pago => {
                if self
                    .pagamentos
                    .confirmar_pago(
                        p.id,
                        &pi,
                        consulta.metodo.as_deref(),
                        NovaAuditoriaPagamento {
                            idpagamento: p.id,
                            ator_tipo,
                            ator_id,
                            acao: "pago_conciliado",
                            dados: Some(json!({"ref": ref_id, "pi": pi})),
                        },
                    )
                    .await?
                {
                    atualizado = true;
                    self.pos_liquidacao(p).await?;
                }
                info!(idpagamento = p.id, "pagamento confirmado via sync");
            }
            StatusPi::Cancelado => {
                self.pagamentos
                    .marcar_status(
                        p.id,
                        StatusPagamento::Cancelado,
                        NovaAuditoriaPagamento {
                            idpagamento: p.id,
                            ator_tipo,
                            ator_id,
                            acao: "cancelado_conciliado",
                            dados: Some(json!({"ref": ref_id})),
                        },
                    )
                    .await?;
                atualizado = true;
            }
            _ => {}
        }
        Ok((true, atualizado))
    }

    /// Refresh manual de um pagamento — botão do financeiro. Consulta o
    /// provedor enquanto não estiver liquidado (cobre Pix compensado e
    /// até expirado pago depois do prazo); devolve o estado persistido.
    pub async fn sincronizar(&self, ator: &Ator, idpagamento: i64) -> AppResult<PagamentoOnline> {
        ator.exigir_financeiro()?;
        let p = self
            .pagamentos
            .buscar(idpagamento)
            .await?
            .ok_or_else(|| DomainError::nao_encontrado("Pagamento não encontrado."))?;
        if !p.status.liquidado() {
            self.sincronizar_um(&p, "operador", Some(ator.id)).await?;
        }
        Ok(self
            .pagamentos
            .buscar(idpagamento)
            .await?
            .ok_or_else(|| DomainError::nao_encontrado("Pagamento não encontrado."))?)
    }

    /// Refresh em lote dos pendentes — botão "sincronizar" da listagem.
    /// Bounded em 50: o sweeper de 5min continua cobrindo o restante.
    pub async fn sincronizar_pendentes(&self, ator: &Ator) -> AppResult<SyncPendentesOutput> {
        ator.exigir_financeiro()?;
        let mut out = SyncPendentesOutput::default();
        for p in self.pagamentos.pendentes_reconciliaveis(50).await? {
            let (consultou, mudou) = self.sincronizar_um(&p, "operador", Some(ator.id)).await?;
            out.consultados += u32::from(consultou);
            out.atualizados += u32::from(mudou);
        }
        Ok(out)
    }

    // -- admin -----------------------------------------------------------------

    /// Reembolso parcial/integral — exige permissão financeira.
    /// Sempre pelo provedor ORIGINAL do pagamento (janela de transição
    /// resolve config desativada); nunca pelo padrão atual.
    /// O valor é conferido contra `pago − reembolsado` antes de chamar o
    /// provedor; idempotente por chave derivada do reembolso interno.
    #[instrument(skip(self, ator), fields(ator = %ator.login))]
    pub async fn reembolsar(
        &self,
        ator: &Ator,
        idpagamento: i64,
        input: ReembolsarPagamentoInput,
    ) -> AppResult<ReembolsoOutput> {
        ator.exigir_financeiro()?;
        let p = self
            .pagamentos
            .buscar(idpagamento)
            .await?
            .ok_or_else(|| DomainError::nao_encontrado("Pagamento não encontrado."))?;
        if p.provedor == "infinitepay" {
            return Err(DomainError::regra(
                "Faça o estorno na InfinitePay e registre a devolução no painel de cobranças.",
            )
            .into());
        }
        if !p.status.liquidado() {
            return Err(
                DomainError::regra("Só é possível reembolsar pagamento já confirmado.").into(),
            );
        }
        let gateway = self.gateway_do_pagamento(&p).await?;
        let pi_id = p
            .pi_id
            .clone()
            .ok_or_else(|| DomainError::regra("Pagamento sem identificador do provedor."))?;
        let ja = self.pagamentos.total_reembolsado(p.id).await?;
        let restante = p.valor_centavos - ja;
        if input.valor_centavos <= 0 || input.valor_centavos > restante {
            return Err(DomainError::validacao(format!(
                "Valor inválido — máximo reembolsável: R$ {:.2}.",
                restante as f64 / 100.0
            ))
            .into());
        }

        let reembolso = self
            .pagamentos
            .criar_reembolso(
                p.id,
                input.valor_centavos,
                input.motivo.as_deref(),
                NovaAuditoriaPagamento {
                    idpagamento: p.id,
                    ator_tipo: "funcionario",
                    ator_id: Some(ator.id),
                    acao: "reembolso_solicitado",
                    dados: Some(json!({
                        "valor_centavos": input.valor_centavos,
                        "motivo": input.motivo,
                        "ator": ator.login,
                    })),
                },
            )
            .await?;

        match gateway
            .reembolsar(
                &pi_id,
                input.valor_centavos,
                input.motivo.as_deref(),
                // Chave derivada — retry do admin reusa o mesmo reembolso.
                Uuid::new_v5(
                    &Uuid::NAMESPACE_OID,
                    format!("reembolso-{}", reembolso.id).as_bytes(),
                ),
            )
            .await
        {
            Ok(refund_id) => {
                self.pagamentos
                    .atualizar_reembolso(
                        reembolso.id,
                        &refund_id,
                        clarituz_domain::enums::StatusReembolso::Concluido,
                    )
                    .await?;
                self.pagamentos
                    .refletir_reembolso(
                        p.id,
                        NovaAuditoriaPagamento {
                            idpagamento: p.id,
                            ator_tipo: "funcionario",
                            ator_id: Some(ator.id),
                            acao: "reembolso_concluido",
                            dados: Some(json!({"refund_id": refund_id})),
                        },
                    )
                    .await?;
                metrics::counter!("clarituz_pagamentos_reembolsos_total").increment(1);
                info!(idpagamento = p.id, refund_id, "reembolso concluído");
                Ok(ReembolsoOutput {
                    id: reembolso.id,
                    refund_id: Some(refund_id),
                    status: "concluido".into(),
                })
            }
            Err(e) => {
                self.pagamentos
                    .atualizar_reembolso(
                        reembolso.id,
                        "",
                        clarituz_domain::enums::StatusReembolso::Falhou,
                    )
                    .await?;
                Err(e.into())
            }
        }
    }

    // -- leituras admin ---------------------------------------------------------

    pub async fn listar(
        &self,
        filtro: &FiltroPagamento,
        page: PageParams,
    ) -> AppResult<Page<PagamentoView>> {
        Ok(self.pagamentos.listar(filtro, page).await?)
    }

    pub async fn listar_da_reserva(&self, idreserva: i64) -> AppResult<Vec<PagamentoOnline>> {
        Ok(self.pagamentos.listar_da_reserva(idreserva).await?)
    }

    pub async fn listar_reembolsos(
        &self,
        idpagamento: i64,
    ) -> AppResult<Vec<clarituz_domain::entities::ReembolsoPagamento>> {
        Ok(self.pagamentos.listar_reembolsos(idpagamento).await?)
    }

    /// Visão financeira do período — restringe a gerência/admin.
    pub async fn resumo(
        &self,
        ator: &Ator,
        inicio: chrono::NaiveDate,
        fim: chrono::NaiveDate,
    ) -> AppResult<ResumoFinanceiro> {
        ator.exigir_gerencial()?;
        Ok(self.pagamentos.resumo(inicio, fim).await?)
    }

    pub async fn receita_por_acomodacao(
        &self,
        ator: &Ator,
        inicio: chrono::NaiveDate,
        fim: chrono::NaiveDate,
    ) -> AppResult<Vec<ReceitaAcomodacao>> {
        ator.exigir_gerencial()?;
        Ok(self.pagamentos.receita_por_acomodacao(inicio, fim).await?)
    }

    // -- internos ---------------------------------------------------------------

    /// Soma centavos liquidados na reserva (saldo restante) — online via
    /// gateway + recebimentos manuais (Pix direto/dinheiro) registrados na
    /// tesouraria. Sem essa união o link público cobraria o valor cheio de
    /// quem já pagou parte no Pix direto.
    async fn centavos_pagos(&self, idreserva: i64) -> AppResult<i64> {
        let online = self
            .pagamentos
            .listar_da_reserva(idreserva)
            .await?
            .iter()
            .filter(|p| p.status.liquidado())
            .map(|p| p.valor_centavos)
            .sum::<i64>();
        let manual = self.pagamentos.centavos_manuais_reserva(idreserva).await?;
        Ok(online + manual)
    }
}

/// Decimal BRL → centavos inteiros (x100, arredondado) — a fronteira onde
/// dinheiro deixa de ser Decimal e vira unidade mínima.
fn centavos(v: Decimal) -> AppResult<i64> {
    let c = (v * Decimal::from(100)).round();
    c.to_string()
        .parse::<i64>()
        .map_err(|_| DomainError::regra("Valor monetário inválido.").into())
}

fn reserva_expira(
    detalhe: &clarituz_domain::queries::ReservaDetalhe,
) -> Option<chrono::DateTime<chrono::Utc>> {
    detalhe.expira_em
}
