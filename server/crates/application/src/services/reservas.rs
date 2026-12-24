//! Casos de uso do agregado Reserva — ciclo de vida completo:
//! criação, check-in, check-out, cancelamento, consumo e disponibilidade.
//!
//! O faturamento é **server-authoritative**: o cliente informa forma de
//! pagamento, desconto e adicionais; o servidor calcula `valor_final` a
//! partir dos dados persistidos — nunca confia em totais do cliente.

use crate::actor::Ator;
use crate::dto::{
    AcompanhanteInput, AdicionalInput, CancelamentoResponse, CancelarReservaRequest,
    CheckoutExtraInput, CheckoutRequest, DiariaPublicaOut, DisponibilidadeResponse,
    FnrhEmitRequest, GrupoInput, ItemConsumidoRequest, OfertaCheckout, OfertaUpsell,
    RemanejarInput, ReservaInput, ReservaPublicaInput, ReservaPublicaOutput,
};
use crate::error::AppResult;
use crate::services::AuthService;
use chrono::{Duration, NaiveDate, Utc};
use clarituz_domain::entities::{
    Acompanhante, AdicionalConsumo, Bloqueio, Cliente, Consumo, Fnrh, Grupo, GrupoUnidadeView,
    ItemConsumido, NovoLog, Reserva,
};
use clarituz_domain::enums::{PagamentoReservaSite, StatusReserva};
use clarituz_domain::events::{Aviso, TipoAviso};
use clarituz_domain::ports::{
    AcomodacaoRepository, AcompanhanteRepository, AntecipacaoCheckin, ClienteRepository,
    ComandoCheckout, ContratoRepository, EstabelecimentoRepository, EventoPublisher,
    FilaEnvioRepository, FiltroReserva, FnrhRepository, FormaPagamentoRepository,
    ImpressoraGateway, ImpressoraRepository, LgpdRepository, LinhaRecibo, NovaFnrh, NovaReserva,
    NovoAcompanhante, NovoAdicional, NovoClienteSite, NovoItemConsumido, PrecoDia,
    ReservaRepository,
};
use clarituz_domain::queries::{ComprovanteResumo, MapaQuarto, ReservaDetalhe, ReservaResumo};
use clarituz_domain::value_objects::{telefone as tel_vo, PeriodoEstadia};
use clarituz_domain::DomainError;
use clarituz_shared::{ids, money, time, Page, PageParams};
use rust_decimal::Decimal;
use serde_json::json;
use std::fmt::Write as _;
use std::sync::Arc;
use tracing::instrument;
use uuid::Uuid;

/// Acrescenta o titular do cadastro sem confundi-lo com o autor da operação.
fn titular_no_aviso(nome: Option<&str>) -> String {
    nome.filter(|n| !n.trim().is_empty())
        .map_or_else(String::new, |n| format!(" Hóspede: {n}."))
}

/// Dependências do serviço de reservas — agrupadas para manter o
/// construtor enxuto conforme novos ports são adicionados.
pub struct ReservaDeps {
    pub reservas: Arc<dyn ReservaRepository>,
    pub acomodacoes: Arc<dyn AcomodacaoRepository>,
    pub clientes: Arc<dyn ClienteRepository>,
    pub pagamentos: Arc<dyn FormaPagamentoRepository>,
    pub estabelecimentos: Arc<dyn EstabelecimentoRepository>,
    pub impressoras: Arc<dyn ImpressoraRepository>,
    pub impressora: Arc<dyn ImpressoraGateway>,
    pub auth: Arc<AuthService>,
    /// Motor realtime — avisos semânticos (toast dos outros usuários).
    pub eventos: Arc<dyn EventoPublisher>,
    pub acompanhantes: Arc<dyn AcompanhanteRepository>,
    pub fnrh: Arc<dyn FnrhRepository>,
    /// ECA/LGPD — autorização de menor + aceite de termos.
    pub lgpd: Arc<dyn LgpdRepository>,
    /// Fila de envio — relatório de fechamento por e-mail.
    pub fila: Arc<dyn FilaEnvioRepository>,
    /// Contratos corporativos — desconto por código no motor público.
    pub contratos: Arc<dyn ContratoRepository>,
    /// Minutos do hold de pagamento nas reservas criadas pelo site.
    pub hold_minutos: i64,
    pub site_reserva_recepcao_garantida: bool,
    /// Distribuição (Channex) — notifica mudança de estoque pós-commit.
    pub dist: Option<Arc<crate::services::channex::ChannexService>>,
    /// Comunicação transacional pós-reserva — enfileira avisos
    /// (registrada/confirmada/cancelada) após o commit da transição.
    pub comunicacao: Option<Arc<crate::services::comunicacao::ComunicacaoService>>,
    /// SERPRO/FNRH — resolve o adapter do cofre de integrações (ou envs
    /// legadas); `None` sem cofre nem envs → transmissões 'pendente'.
    pub fnrh_resolver: Option<Arc<dyn clarituz_domain::ports::FnrhResolver>>,
}

pub struct ReservaService {
    reservas: Arc<dyn ReservaRepository>,
    acomodacoes: Arc<dyn AcomodacaoRepository>,
    clientes: Arc<dyn ClienteRepository>,
    pagamentos: Arc<dyn FormaPagamentoRepository>,
    estabelecimentos: Arc<dyn EstabelecimentoRepository>,
    impressoras: Arc<dyn ImpressoraRepository>,
    impressora: Arc<dyn ImpressoraGateway>,
    auth: Arc<AuthService>,
    eventos: Arc<dyn EventoPublisher>,
    acompanhantes: Arc<dyn AcompanhanteRepository>,
    fnrh: Arc<dyn FnrhRepository>,
    lgpd: Arc<dyn LgpdRepository>,
    fila: Arc<dyn FilaEnvioRepository>,
    contratos: Arc<dyn ContratoRepository>,
    hold_minutos: i64,
    site_reserva_recepcao_garantida: bool,
    dist: Option<Arc<crate::services::channex::ChannexService>>,
    comunicacao: Option<Arc<crate::services::comunicacao::ComunicacaoService>>,
    fnrh_resolver: Option<Arc<dyn clarituz_domain::ports::FnrhResolver>>,
}

impl ReservaService {
    pub fn new(d: ReservaDeps) -> Self {
        Self {
            eventos: d.eventos,
            reservas: d.reservas,
            acomodacoes: d.acomodacoes,
            clientes: d.clientes,
            pagamentos: d.pagamentos,
            estabelecimentos: d.estabelecimentos,
            impressoras: d.impressoras,
            impressora: d.impressora,
            auth: d.auth,
            acompanhantes: d.acompanhantes,
            fnrh: d.fnrh,
            lgpd: d.lgpd,
            fila: d.fila,
            contratos: d.contratos,
            hold_minutos: d.hold_minutos,
            site_reserva_recepcao_garantida: d.site_reserva_recepcao_garantida,
            dist: d.dist,
            comunicacao: d.comunicacao,
            fnrh_resolver: d.fnrh_resolver,
        }
    }

    pub fn recepcao_garante_reserva(&self) -> bool {
        self.site_reserva_recepcao_garantida
    }

    /// Enfileira a mudança de estoque na outbox da distribuição —
    /// melhor esforço pós-commit; falha nunca desfaz a reserva.
    async fn notificar_distribuicao(
        &self,
        idacomodacao: i64,
        ini: chrono::NaiveDate,
        fim: chrono::NaiveDate,
        motivo: &str,
    ) {
        if let Some(d) = &self.dist {
            d.notificar_estoque(idacomodacao, ini, fim, motivo).await;
        }
    }

    pub async fn buscar(&self, id: i64) -> AppResult<Reserva> {
        self.reservas
            .buscar(id)
            .await?
            .ok_or_else(|| DomainError::nao_encontrado("Reserva não encontrada.").into())
    }

    pub async fn detalhe(&self, id: i64) -> AppResult<ReservaDetalhe> {
        self.reservas
            .buscar_detalhe(id)
            .await?
            .ok_or_else(|| DomainError::nao_encontrado("Reserva não encontrada.").into())
    }

    /// Comprovantes de reservas finalizadas (página Pagamentos do legado).
    pub async fn comprovantes(&self) -> AppResult<Vec<ComprovanteResumo>> {
        self.reservas.comprovantes().await.map_err(Into::into)
    }

    /// Recibo em texto puro gerado a partir dos dados persistidos —
    /// substitui o PDF estático do legado (sempre consistente com a conta).
    /// Retorna `(nome_do_arquivo, conteúdo)`.
    pub async fn comprovante_texto(&self, id: i64) -> AppResult<(String, String)> {
        use std::fmt::Write as _;

        let det = self.detalhe(id).await?;
        let consumo = det
            .consumo
            .ok_or_else(|| DomainError::regra("Reserva sem conta de consumo."))?;

        let arquivo = consumo
            .comprovante
            .clone()
            .unwrap_or_else(|| format!("comprovante_{id}.txt"));

        let itens = self
            .reservas
            .listar_itens_consumidos(consumo.id)
            .await
            .unwrap_or_default();
        let adicionais = self
            .reservas
            .listar_adicionais(consumo.id)
            .await
            .unwrap_or_default();

        let mut s = String::new();
        let linha = |s: &mut String| s.push_str("----------------------------------------\n");
        linha(&mut s);
        s.push_str("          COMPROVANTE DE PAGAMENTO\n");
        linha(&mut s);
        let _ = writeln!(s, "Reserva Nº: {}", det.id);
        let _ = writeln!(s, "Cliente:    {}", det.cliente_nome);
        let _ = writeln!(
            s,
            "Acomodação: {} (Nº {})",
            det.acomodacao_nome, det.acomodacao_numero
        );
        let _ = writeln!(
            s,
            "Período:    {} a {}",
            det.entradaprevista.format("%d/%m/%Y"),
            det.saidaprevista.format("%d/%m/%Y")
        );
        linha(&mut s);
        let _ = writeln!(
            s,
            "Estadia ({} diária(s) x R$ {}): R$ {}",
            time::diarias(det.entradaprevista, det.saidaprevista),
            det.valordiaria,
            consumo.valor_estadia
        );
        for i in &itens {
            let _ = writeln!(
                s,
                "  {} x{} ............ R$ {}",
                i.nome, i.quantidade, i.valor_total
            );
        }
        if !itens.is_empty() {
            let total_itens = money::sum(itens.iter().map(|i| &i.valor_total));
            let _ = writeln!(s, "Itens: R$ {total_itens}");
        }
        for a in &adicionais {
            let _ = writeln!(s, "  {} ............. R$ {}", a.motivo, a.valor);
        }
        if consumo.total_desconto > Decimal::ZERO {
            let _ = writeln!(s, "Desconto: -R$ {}", consumo.total_desconto);
        }
        linha(&mut s);
        let _ = writeln!(
            s,
            "TOTAL PAGO: R$ {}",
            consumo.valor_final.unwrap_or_default()
        );
        if let Some(fp) = &consumo.forma_pagamento {
            let _ = writeln!(s, "Forma de pagamento: {fp}");
        }
        if let Some(f) = consumo.fechado_em {
            let _ = writeln!(s, "Fechado em: {}", f.format("%d/%m/%Y %H:%M"));
        }
        linha(&mut s);
        Ok((arquivo, s))
    }

    /// Imprime o comprovante na térmica ESC/POS.
    /// Resolução da impressora: `impressora_id` explícita → impressora
    /// `padrao` cadastrada → fallback nos campos legados do estabelecimento.
    pub async fn imprimir_comprovante(&self, id: i64, impressora_id: Option<i64>) -> AppResult<()> {
        let det = self.detalhe(id).await?;
        let consumo = det
            .consumo
            .ok_or_else(|| DomainError::regra("Reserva sem conta de consumo."))?;

        let est = self
            .estabelecimentos
            .obter()
            .await?
            .ok_or_else(|| DomainError::regra("Cadastre os dados do estabelecimento."))?;

        let (host, porta) = self.resolve_impressora(impressora_id, &est).await?;

        let itens = self
            .reservas
            .listar_itens_consumidos(consumo.id)
            .await
            .unwrap_or_default();
        let adicionais = self
            .reservas
            .listar_adicionais(consumo.id)
            .await
            .unwrap_or_default();

        let mut l = vec![
            LinhaRecibo::Titulo(est.razao_social.unwrap_or_else(|| "COMPROVANTE".into())),
            LinhaRecibo::Centro("COMPROVANTE DE PAGAMENTO".into()),
            LinhaRecibo::Separador,
            LinhaRecibo::Par {
                texto: "Reserva".into(),
                valor: format!("Nº {}", det.id),
            },
            LinhaRecibo::Texto(format!("Cliente: {}", det.cliente_nome)),
            LinhaRecibo::Texto(format!(
                "Acomod.: {} Nº {}",
                det.acomodacao_nome, det.acomodacao_numero
            )),
            LinhaRecibo::Texto(format!(
                "Período: {} a {}",
                det.entradaprevista.format("%d/%m/%y"),
                det.saidaprevista.format("%d/%m/%y")
            )),
            LinhaRecibo::Separador,
            LinhaRecibo::Par {
                texto: format!(
                    "Estadia ({}d x R$ {})",
                    time::diarias(det.entradaprevista, det.saidaprevista),
                    det.valordiaria
                ),
                valor: format!("R$ {}", consumo.valor_estadia),
            },
        ];
        for i in &itens {
            l.push(LinhaRecibo::Par {
                texto: format!("{} x{}", i.nome, i.quantidade),
                valor: format!("R$ {}", i.valor_total),
            });
        }
        for a in &adicionais {
            l.push(LinhaRecibo::Par {
                texto: a.motivo.clone(),
                valor: format!("R$ {}", a.valor),
            });
        }
        if consumo.total_desconto > Decimal::ZERO {
            l.push(LinhaRecibo::Par {
                texto: "Desconto".into(),
                valor: format!("-R$ {}", consumo.total_desconto),
            });
        }
        l.push(LinhaRecibo::Separador);
        l.push(LinhaRecibo::Titulo(format!(
            "TOTAL R$ {}",
            consumo.valor_final.unwrap_or_default()
        )));
        if let Some(fp) = &consumo.forma_pagamento {
            l.push(LinhaRecibo::Centro(format!("Pagamento: {fp}")));
        }
        if let Some(f) = consumo.fechado_em {
            l.push(LinhaRecibo::Centro(format!(
                "{}",
                f.format("%d/%m/%Y %H:%M")
            )));
        }
        l.push(LinhaRecibo::Separador);
        l.push(LinhaRecibo::Centro("Obrigado pela preferência!".into()));
        l.push(LinhaRecibo::Avanco(2));

        self.impressora.imprimir(&host, porta, &l).await?;
        Ok(())
    }

    /// Resolve o destino do comprovante: impressora explícita → padrão
    /// cadastrada → campos legados `impressora_*` do estabelecimento.
    async fn resolve_impressora(
        &self,
        impressora_id: Option<i64>,
        est: &clarituz_domain::entities::Estabelecimento,
    ) -> AppResult<(String, u16)> {
        if let Some(imp) = match impressora_id {
            Some(id) => self.impressoras.por_id(id).await?,
            None => self.impressoras.padrao().await?,
        } {
            if !imp.ativa {
                return Err(
                    DomainError::regra(format!("Impressora '{}' está inativa.", imp.nome)).into(),
                );
            }
            return Ok((imp.ip.trim().to_string(), imp.porta as u16));
        }
        if impressora_id.is_some() {
            return Err(DomainError::nao_encontrado("Impressora não encontrada.").into());
        }
        // fallback legado — campos impressora_* do estabelecimento
        if !est.impressora_ativa {
            return Err(DomainError::regra(
                "Nenhuma impressora padrão cadastrada. Configure em Pousada/Hotel.",
            )
            .into());
        }
        let ip = est
            .impressora_ip
            .clone()
            .filter(|s| !s.trim().is_empty())
            .ok_or_else(|| DomainError::regra("IP da impressora não configurado."))?;
        Ok((ip.trim().to_string(), est.impressora_porta as u16))
    }

    /// Reimprime os tickets de produção (KOT) do consumo da reserva —
    /// agrupa os itens pela impressora do setor (categoria) e envia um
    /// ticket por impressora. Retorna quantos tickets foram enviados.
    pub async fn imprimir_producao(&self, idreserva: i64) -> AppResult<i32> {
        let det = self.detalhe(idreserva).await?;
        let consumo_id = det
            .consumo
            .as_ref()
            .ok_or_else(|| DomainError::regra("Reserva sem conta de consumo."))?
            .id;
        let itens = self.impressoras.itens_producao(consumo_id).await?;
        self.despachar_producao(&det, &itens).await
    }

    /// Agrupa itens por impressora e envia um ticket por setor.
    async fn despachar_producao(
        &self,
        det: &ReservaDetalhe,
        itens: &[clarituz_domain::ports::ItemProducao],
    ) -> AppResult<i32> {
        use std::collections::BTreeMap;
        // agrupa por impressora (itens sem destino não geram ticket)
        struct Destino {
            nome: String,
            ip: String,
            porta: u16,
            itens: Vec<(String, i32)>,
        }
        let mut grupos: BTreeMap<i64, Destino> = BTreeMap::new();
        for it in itens {
            if let Some(imp) = &it.impressora {
                let g = grupos.entry(imp.id).or_insert_with(|| Destino {
                    nome: imp.nome.clone(),
                    ip: imp.ip.trim().to_string(),
                    porta: imp.porta as u16,
                    itens: Vec::new(),
                });
                g.itens.push((it.nome.clone(), it.quantidade));
            }
        }
        if grupos.is_empty() {
            return Err(DomainError::regra(
                "Nenhum item desta conta tem setor de impressão configurado.",
            )
            .into());
        }
        let mut enviados = 0;
        let mut falhas = Vec::new();
        for (_id, d) in grupos {
            let Destino {
                nome,
                ip,
                porta,
                itens,
            } = d;
            let mut l = vec![
                LinhaRecibo::Titulo(format!("PEDIDO — {}", nome.to_uppercase())),
                LinhaRecibo::Separador,
                LinhaRecibo::Par {
                    texto: "Reserva".into(),
                    valor: format!("Nº {}", det.id),
                },
                LinhaRecibo::Texto(format!("Cliente: {}", det.cliente_nome)),
                LinhaRecibo::Texto(format!(
                    "Acomod.: {} Nº {}",
                    det.acomodacao_nome, det.acomodacao_numero
                )),
                LinhaRecibo::Separador,
            ];
            for (nome_item, qtd) in &itens {
                l.push(LinhaRecibo::Par {
                    texto: nome_item.clone(),
                    valor: format!("x{qtd}"),
                });
            }
            l.push(LinhaRecibo::Separador);
            l.push(LinhaRecibo::Centro(
                chrono::Utc::now().format("%d/%m/%Y %H:%M").to_string(),
            ));
            l.push(LinhaRecibo::Avanco(2));
            match self.impressora.imprimir(&ip, porta, &l).await {
                Ok(()) => enviados += 1,
                Err(e) => {
                    tracing::warn!(impressora = %nome, erro = %e, "falha no ticket de produção");
                    falhas.push(nome);
                }
            }
        }
        if enviados == 0 {
            return Err(
                DomainError::regra(format!("Falha ao imprimir em: {}", falhas.join(", "))).into(),
            );
        }
        Ok(enviados)
    }

    pub async fn listar(
        &self,
        filtro: FiltroReserva,
        page: PageParams,
    ) -> AppResult<Page<ReservaResumo>> {
        self.reservas
            .listar(&filtro, page)
            .await
            .map_err(Into::into)
    }

    pub async fn listar_itens(
        &self,
        filtro: FiltroReserva,
        page: PageParams,
    ) -> AppResult<Vec<ReservaResumo>> {
        Ok(self.reservas.listar_itens(&filtro, page).await?)
    }

    pub async fn eventos(&self, periodo: Option<PeriodoEstadia>) -> AppResult<Vec<ReservaResumo>> {
        self.reservas
            .listar_eventos(periodo)
            .await
            .map_err(Into::into)
    }

    pub async fn contar_por_acomodacao(
        &self,
        periodo: Option<PeriodoEstadia>,
    ) -> AppResult<Vec<(String, i64)>> {
        self.reservas
            .contar_por_acomodacao(periodo)
            .await
            .map_err(Into::into)
    }

    /// Consulta de disponibilidade (legado: `api/disponibilidade.php`).
    /// `hospedes` reprecifica `valor` pela faixa de ocupação do tipo.
    pub async fn disponibilidade(
        &self,
        inicio: chrono::NaiveDate,
        fim: chrono::NaiveDate,
        idacomodacao: Option<i64>,
        excluir_reserva: Option<i64>,
        hospedes: Option<i32>,
    ) -> AppResult<DisponibilidadeResponse> {
        let periodo = PeriodoEstadia::new(inicio, fim)?;
        let acomodacoes = self
            .reservas
            .disponibilidade(periodo, hospedes, idacomodacao, excluir_reserva)
            .await?;

        Ok(DisponibilidadeResponse {
            disponivel: !acomodacoes.is_empty(),
            quantidade: acomodacoes.len(),
            diarias: time::diarias(inicio, fim),
            inicio,
            fim,
            acomodacoes,
        })
    }

    /// Cotação operacional com as mesmas tarifas por noite usadas na
    /// criação da reserva e na grade do mapa. O total não é reconstruído
    /// a partir da diária média já arredondada.
    pub async fn disponibilidade_tarifada(
        &self,
        inicio: chrono::NaiveDate,
        fim: chrono::NaiveDate,
        idacomodacao: Option<i64>,
        excluir_reserva: Option<i64>,
        hospedes: Option<i32>,
    ) -> AppResult<DisponibilidadeResponse> {
        let ocupacao = hospedes.unwrap_or(2);
        if ocupacao <= 0 {
            return Err(
                DomainError::validacao("Informe uma quantidade válida de hóspedes.").into(),
            );
        }
        if (fim - inicio).num_days() > 366 {
            return Err(DomainError::validacao("Consulte um período de até 366 diárias.").into());
        }
        let mut resp = self
            .disponibilidade(inicio, fim, idacomodacao, excluir_reserva, Some(ocupacao))
            .await?;
        if resp.acomodacoes.is_empty() {
            return Ok(resp);
        }
        let ids: Vec<i64> = resp.acomodacoes.iter().map(|a| a.id).collect();
        let periodo = PeriodoEstadia::new(inicio, fim)?;
        let precos = self
            .reservas
            .precos_estadia(periodo, ocupacao, &ids)
            .await?;
        let noites = Decimal::from(resp.diarias);
        for a in &mut resp.acomodacoes {
            if let Some(total) = precos.get(&a.id) {
                a.valor = money::round2(*total / noites);
                a.valor_estadia = Some(money::round2(*total));
            }
        }
        Ok(resp)
    }

    /// Diária efetiva: faixa de ocupação do tipo (maior faixa <= hóspedes,
    /// senão a menor) ou o valor-base da acomodação quando o tipo não tem
    /// faixas — mesma regra no balcão, no site e na pré-reserva do WhatsApp.
    /// Diária da acomodação para N hóspedes — faixa de ocupação por tipo
    /// ou valor base. Pública para reuso pela extranet (tarifa net).
    pub async fn diaria_para(
        &self,
        acomodacao: &clarituz_domain::entities::Acomodacao,
        hospedes: i32,
    ) -> AppResult<Decimal> {
        match acomodacao.idtipo_acomodacao {
            Some(tipo) => Ok(self
                .acomodacoes
                .diaria_para_ocupacao(tipo, hospedes)
                .await?
                .unwrap_or(acomodacao.valor)),
            None => Ok(acomodacao.valor),
        }
    }

    /// Total da estadia sem taxas — preço noite a noite resolvendo
    /// tarifa_periodo > tarifa_ocupacao > tarifa base. A soma exata vem
    /// do banco; a ausência da acomodação no mapa não acontece com um id
    /// válido, mas cai na base × noites por segurança.
    async fn preco_estadia(
        &self,
        idacomodacao: i64,
        periodo: &PeriodoEstadia,
        hospedes: i32,
        acomodacao: &clarituz_domain::entities::Acomodacao,
    ) -> AppResult<Decimal> {
        let mapa = self
            .reservas
            .precos_estadia(*periodo, hospedes, &[idacomodacao])
            .await?;
        if let Some(total) = mapa.get(&idacomodacao) {
            Ok(money::round2(*total))
        } else {
            let diaria = self.diaria_para(acomodacao, hospedes).await?;
            Ok(money::round2(
                diaria * Decimal::from(time::diarias(periodo.entrada, periodo.saida)),
            ))
        }
    }

    /// Taxas early check-in / late checkout: validam disponibilidade do
    /// dia adjacente (early → véspera livre, late → dia seguinte livre) e
    /// retornam o acréscimo a somar no total da estadia — mesma regra no
    /// site e na operação; o sinal 30% incide sobre o total já com taxas.
    /// Sem taxa configurada (estabelecimento ausente ou valor zero) o pedido
    /// é aceito como preferência gratuita — a flag segue gravada na reserva
    /// para a recepção, e a disponibilidade do dia adjacente continua
    /// obrigatória.
    async fn taxas_horario(
        &self,
        idacomodacao: i64,
        periodo: &PeriodoEstadia,
        early: bool,
        late: bool,
    ) -> AppResult<Decimal> {
        if !early && !late {
            return Ok(Decimal::ZERO);
        }
        let est = self.estabelecimentos.obter().await?;
        // Alta temporada (janelas configuradas em Dados da Pousada) não
        // oferta early/late — o site esconde os checkboxes, mas o servidor
        // valida de novo porque a URL nunca é autoridade.
        if est
            .as_ref()
            .is_some_and(|e| e.em_alta_temporada(periodo.entrada, periodo.saida))
        {
            return Err(DomainError::regra(
                "Early check-in e late checkout não são ofertados em alta temporada.",
            )
            .into());
        }
        let mut extra = Decimal::ZERO;
        if early {
            let vespera = periodo.entrada - Duration::days(1);
            let livre = self
                .reservas
                .disponibilidade(
                    PeriodoEstadia::new(vespera, vespera)?,
                    None,
                    Some(idacomodacao),
                    None,
                )
                .await?;
            if livre.is_empty() {
                return Err(DomainError::regra(
                    "Early check-in indisponível: acomodação ocupada na véspera da entrada.",
                )
                .into());
            }
            extra += est.as_ref().map_or_default(|e| e.taxa_early);
        }
        if late {
            let depois = periodo.saida + Duration::days(1);
            let livre = self
                .reservas
                .disponibilidade(
                    PeriodoEstadia::new(depois, depois)?,
                    None,
                    Some(idacomodacao),
                    None,
                )
                .await?;
            if livre.is_empty() {
                return Err(DomainError::regra(
                    "Late checkout indisponível: acomodação reservada no dia seguinte.",
                )
                .into());
            }
            extra += est.as_ref().map_or_default(|e| e.taxa_late);
        }
        Ok(extra)
    }

    /// Regras públicas do motor de reserva — janelas de alta temporada e
    /// taxas early/late para a UI esconder/rotular corretamente. Tudo é
    /// revalidado no servidor no envio da reserva.
    pub async fn regras_publicas(&self) -> AppResult<crate::dto::reservas::RegrasPublicas> {
        let est = self.estabelecimentos.obter().await?;
        Ok(match est {
            Some(e) => crate::dto::reservas::RegrasPublicas {
                oferta: Some({
                    let endereco = self.estabelecimentos.obter_endereco().await?.map(|end| {
                        [
                            end.logradouro,
                            end.numero,
                            end.complemento,
                            end.bairro,
                            end.cidade,
                            end.cep,
                        ]
                        .into_iter()
                        .flatten()
                        .filter(|v| !v.trim().is_empty())
                        .collect::<Vec<_>>()
                        .join(", ")
                    });
                    let termos = &e.politica_cancelamento["voucher"];
                    serde_json::json!({
                      "nome": e.razao_social.as_deref().unwrap_or(super::comunicacao::EMISSOR_VOUCHER),
                      "cnpj": e.cnpj.as_deref().or_else(|| e.razao_social.is_none().then_some(super::comunicacao::CNPJ_VOUCHER)), "email": e.email,
                      "telefone": e.telefone, "celular": e.celular, "endereco": endereco.as_deref().filter(|s| !s.is_empty()).unwrap_or(super::comunicacao::ENDERECO_VOUCHER),
                      "orientacoes": super::comunicacao::orientacoes_voucher(Some(&e.politica_cancelamento),e.info_servicos.as_deref()),
                      "meios": termos["meios"].as_str(), "saldo": termos["saldo"].as_str(),
                    })
                }),
                temporada_alta: e.janelas_alta_temporada(),
                taxa_early: e.taxa_early,
                taxa_late: e.taxa_late,
            },
            None => crate::dto::reservas::RegrasPublicas {
                oferta: None,
                temporada_alta: vec![],
                taxa_early: Decimal::ZERO,
                taxa_late: Decimal::ZERO,
            },
        })
    }

    // -- upsell pelo portal do hóspede ----------------------------------------

    /// Ofertas compráveis pelo link do portal — tudo avaliado no
    /// servidor: early/late dependem das taxas do estabelecimento e da
    /// noite adjacente livre; upgrade é a diferença do total da estadia
    /// (período + ocupação) para uma unidade superior disponível.
    pub async fn ofertas_upsell(&self, token: Uuid) -> AppResult<Vec<OfertaUpsell>> {
        let (reserva, _) = self.reserva_upsell(token).await?;
        let mut ofertas = Vec::new();
        let est = self.estabelecimentos.obter().await?;
        let periodo = PeriodoEstadia::new(reserva.entradaprevista, reserva.saidaprevista)?;

        if let Some(est) = &est {
            let alta = est.em_alta_temporada(periodo.entrada, periodo.saida);
            if !alta && !reserva.early_checkin && est.taxa_early > Decimal::ZERO {
                let vespera = reserva.entradaprevista - Duration::days(1);
                let livre = self
                    .reservas
                    .disponibilidade(
                        PeriodoEstadia::new(vespera, vespera)?,
                        None,
                        Some(reserva.idacomodacao),
                        Some(reserva.id),
                    )
                    .await?;
                if !livre.is_empty() {
                    let cent = centavos(est.taxa_early)?;
                    ofertas.push(OfertaUpsell {
                        oferta: "early_checkin",
                        idacomodacao: None,
                        titulo: "Early check-in".into(),
                        descricao: format!(
                            "Entre a partir das 10h no dia {} em vez do horário padrão.",
                            reserva.entradaprevista.format("%d/%m")
                        ),
                        valor_centavos: cent,
                    });
                }
            }
            if !alta && !reserva.late_checkout && est.taxa_late > Decimal::ZERO {
                let depois = reserva.saidaprevista + Duration::days(1);
                let livre = self
                    .reservas
                    .disponibilidade(
                        PeriodoEstadia::new(depois, depois)?,
                        None,
                        Some(reserva.idacomodacao),
                        Some(reserva.id),
                    )
                    .await?;
                if !livre.is_empty() {
                    let cent = centavos(est.taxa_late)?;
                    ofertas.push(OfertaUpsell {
                        oferta: "late_checkout",
                        idacomodacao: None,
                        titulo: "Late checkout".into(),
                        descricao: format!(
                            "Saia até 16h no dia {} em vez do horário padrão.",
                            reserva.saidaprevista.format("%d/%m")
                        ),
                        valor_centavos: cent,
                    });
                }
            }
        }

        // Upgrade: unidades livres no mesmo período cujo total da estadia
        // supera o da unidade atual — a diferença é o preço do upgrade.
        // Só reserva 'p' (pré-check-in): na 'i' o quarto físico já foi
        // atribuído e a troca é decisão do balcão, não de checkout online.
        if reserva.status != clarituz_domain::enums::StatusReserva::Pendente {
            return Ok(ofertas);
        }
        let livres = self
            .reservas
            .disponibilidade(
                periodo,
                Some(reserva.quantidade_hospedes),
                None,
                Some(reserva.id),
            )
            .await?;
        let ids: Vec<i64> = livres
            .iter()
            .map(|a| a.id)
            .filter(|id| *id != reserva.idacomodacao)
            .chain(std::iter::once(reserva.idacomodacao))
            .collect();
        let precos = self
            .reservas
            .precos_estadia(periodo, reserva.quantidade_hospedes, &ids)
            .await?;
        let atual = precos
            .get(&reserva.idacomodacao)
            .copied()
            .unwrap_or_else(|| {
                reserva.valordiaria
                    * Decimal::from(time::diarias(
                        reserva.entradaprevista,
                        reserva.saidaprevista,
                    ))
            });
        for acc in livres.iter().filter(|a| a.id != reserva.idacomodacao) {
            let Some(novo_total) = precos.get(&acc.id) else {
                continue;
            };
            let diff = *novo_total - atual;
            if diff <= Decimal::ZERO {
                continue;
            }
            ofertas.push(OfertaUpsell {
                oferta: "upgrade",
                idacomodacao: Some(acc.id),
                titulo: format!("Upgrade para {}", acc.nome),
                descricao: format!(
                    "Troque sua acomodação pela {} pagando só a diferença da estadia.",
                    acc.nome
                ),
                valor_centavos: centavos(diff)?,
            });
        }
        Ok(ofertas)
    }

    /// Revalida a oferta no ato do checkout — o corpo da request nunca
    /// traz dinheiro nem confiança; a oferta some se a disponibilidade
    /// mudou entre a listagem e o clique.
    pub async fn oferta_para_checkout(
        &self,
        token: Uuid,
        input: &CheckoutExtraInput,
    ) -> AppResult<OfertaCheckout> {
        let (reserva, idreserva) = self.reserva_upsell(token).await?;
        let ofertas = self.ofertas_upsell(token).await?;
        let encontrada = ofertas.iter().find(|o| {
            o.oferta == input.oferta
                && (input.oferta != "upgrade" || o.idacomodacao == input.idacomodacao)
        });
        let o = encontrada.ok_or_else(|| {
            DomainError::conflito("Esta oferta não está mais disponível para sua reserva.")
        })?;
        Ok(OfertaCheckout {
            idreserva,
            oferta: o.oferta,
            idacomodacao: o.idacomodacao,
            descricao: format!("Reserva #{} — {}", reserva.id, o.titulo),
            valor_centavos: o.valor_centavos,
        })
    }

    /// Resolve a reserva pelo token opaco e garante que o upsell ainda
    /// faz sentido (reserva ativa, estadia não encerrada).
    async fn reserva_upsell(&self, token: Uuid) -> AppResult<(Reserva, i64)> {
        let idreserva = self
            .reservas
            .reserva_por_token(token)
            .await?
            .ok_or_else(|| DomainError::nao_encontrado("Reserva não encontrada."))?;
        let reserva = self
            .reservas
            .buscar(idreserva)
            .await?
            .ok_or_else(|| DomainError::nao_encontrado("Reserva não encontrada."))?;
        if !matches!(
            reserva.status,
            clarituz_domain::enums::StatusReserva::Pendente
                | clarituz_domain::enums::StatusReserva::Iniciada
        ) || reserva.saidaprevista < chrono::Local::now().date_naive()
        {
            return Err(DomainError::conflito(
                "Esta reserva não aceita mais extras — fale com a recepção.",
            )
            .into());
        }
        Ok((reserva, idreserva))
    }

    /// Enriquecimento opcional após os casos que não precisam buscar o titular.
    /// A indisponibilidade dessa leitura não invalida a operação já confirmada.
    async fn nome_titular_para_aviso(&self, idcliente: i64) -> Option<String> {
        tokio::time::timeout(
            std::time::Duration::from_millis(350),
            self.clientes.buscar(idcliente),
        )
        .await
        .ok()
        .and_then(Result::ok)
        .flatten()
        .map(|cliente| cliente.nome)
    }

    /// Cria reserva em status `pendente` com conta de consumo aberta.
    ///
    /// Concorrência: a exclusão `daterange` no Postgres garante que duas
    /// requisições simultâneas jamais produzam overbooking — o segundo
    /// INSERT falha com 23P01 → `Conflito` (o legado usava `GET_LOCK`).
    #[instrument(skip(self, ator, input), fields(ator = %ator.login))]
    pub async fn criar(&self, ator: &Ator, input: ReservaInput) -> AppResult<Reserva> {
        let periodo = PeriodoEstadia::new(input.entradaprevista, input.saidaprevista)?;

        if input.idacomodacao <= 0 || input.idcliente <= 0 {
            return Err(DomainError::validacao("Acomodação e cliente são obrigatórios.").into());
        }
        if input.quantidade_hospedes <= 0 {
            return Err(DomainError::validacao("Informe a quantidade de hóspedes.").into());
        }

        let acomodacao = self
            .acomodacoes
            .buscar(input.idacomodacao)
            .await?
            .filter(|a| a.ativo)
            .ok_or_else(|| DomainError::nao_encontrado("Acomodação não encontrada."))?;

        let cliente = self
            .clientes
            .buscar(input.idcliente)
            .await?
            .filter(|c| c.ativo)
            .ok_or_else(|| DomainError::nao_encontrado("Cliente não encontrado."))?;

        if input.quantidade_hospedes > acomodacao.capacidade {
            return Err(DomainError::regra(format!(
                "Acomodação comporta {} hóspede(s); informado {}.",
                acomodacao.capacidade, input.quantidade_hospedes
            ))
            .into());
        }

        // Diária: a informada (tarifa manual do balcão) ou o preço da
        // estadia resolvido noite a noite (período > ocupação > base) —
        // `valordiaria` guarda a média por noite para relatórios.
        let diarias = Decimal::from(time::diarias(periodo.entrada, periodo.saida));
        let early = input.early_checkin.unwrap_or(false);
        let late = input.late_checkout.unwrap_or(false);
        let taxas = self
            .taxas_horario(input.idacomodacao, &periodo, early, late)
            .await?;
        let (valordiaria, base) = if let Some(total) = input.valor_pacote {
            if total <= Decimal::ZERO
                || money::round2(total) != total
                || input.valordiaria.is_some()
            {
                return Err(DomainError::validacao(
                    "Informe apenas o total da estadia, positivo e com até duas casas decimais.",
                )
                .into());
            }
            (money::round2(total / diarias), total)
        } else if let Some(v) = input.valordiaria.filter(|v| *v > Decimal::ZERO) {
            (v, v * diarias)
        } else {
            let total = self
                .preco_estadia(
                    input.idacomodacao,
                    &periodo,
                    input.quantidade_hospedes,
                    &acomodacao,
                )
                .await?;
            (money::round2(total / diarias), total)
        };
        let valor_total = money::round2(base + taxas);

        let nova = NovaReserva {
            idacomodacao: input.idacomodacao,
            idcliente: input.idcliente,
            quantidade_hospedes: input.quantidade_hospedes,
            periodo,
            obs: input
                .obs
                .map(|o| o.trim().to_string())
                .filter(|o| !o.is_empty()),
            valordiaria: money::round2(valordiaria),
            valor_total,
            early_checkin: early,
            late_checkout: late,
            expira_em: None,
            pagamento_site: None,
            idoperadora: input.idoperadora,
            idcontrato: input.idcontrato,
        };

        let log = ator.log(
            "cadastro",
            format!(
                "Reservou a acomodação Nº{} de {} até {}",
                acomodacao.numero, nova.periodo.entrada, nova.periodo.saida
            ),
            "reserva",
            0,
            Some(serde_json::json!({
                "idacomodacao": nova.idacomodacao,
                "idcliente": nova.idcliente,
                "entrada": nova.periodo.entrada,
                "saida": nova.periodo.saida,
            })),
        );

        let reserva = self.reservas.criar(&nova, log).await?;
        self.notificar_distribuicao(
            nova.idacomodacao,
            nova.periodo.entrada,
            nova.periodo.saida,
            "reserva_criada",
        )
        .await;
        self.eventos.avisar(
            Aviso::novo(
                TipoAviso::Info,
                format!("Nova reserva #{}", reserva.id),
                format!(
                    "Reserva registrada em {} Nº{} ({} → {}).{}",
                    acomodacao.nome,
                    acomodacao.numero,
                    nova.periodo.entrada.format("%d/%m/%Y"),
                    nova.periodo.saida.format("%d/%m/%Y"),
                    titular_no_aviso(Some(&cliente.nome)),
                ),
            )
            .de_ator(ator.id, &ator.nome)
            .dados(serde_json::json!({
                "idreserva": reserva.id,
                "idacomodacao": acomodacao.id,
                "acomodacao_numero": acomodacao.numero,
            })),
        );
        Ok(reserva)
    }

    /// Remaneja reserva pendente para outra acomodação/período — o drag do
    /// mapa de ocupação. Mantém `valordiaria`, `early/late`, hóspedes e
    /// cliente: só quarto e datas mudam; `valor_total` é recalculado com as
    /// novas diárias + taxas no período destino. Overlap ou reserva fora de
    /// 'p' → `Conflito` (exclusion constraint + `WHERE status` no UPDATE).
    pub async fn remanejar(
        &self,
        ator: &Ator,
        id: i64,
        input: RemanejarInput,
    ) -> AppResult<Reserva> {
        let periodo = PeriodoEstadia::new(input.entradaprevista, input.saidaprevista)?;

        let atual = self
            .reservas
            .buscar(id)
            .await?
            .ok_or_else(|| DomainError::nao_encontrado("Reserva não encontrada."))?;
        if atual.status != StatusReserva::Pendente {
            return Err(DomainError::regra(
                "Só reservas pendentes podem ser remanejadas no calendário.",
            )
            .into());
        }

        let idacomodacao = input.idacomodacao.unwrap_or(atual.idacomodacao);
        let acomodacao = self
            .acomodacoes
            .buscar(idacomodacao)
            .await?
            .filter(|a| a.ativo)
            .ok_or_else(|| DomainError::nao_encontrado("Acomodação não encontrada."))?;
        let quantidade = input
            .quantidade_hospedes
            .unwrap_or(atual.quantidade_hospedes);
        if quantidade <= 0 {
            return Err(DomainError::validacao("Informe pelo menos um hóspede.").into());
        }
        let obs = match input.obs {
            Some(texto) => opt_str(Some(texto)),
            None => atual.obs.clone(),
        };
        if quantidade > acomodacao.capacidade {
            return Err(DomainError::regra(format!(
                "A acomodação Nº{} comporta {} hóspede(s); a reserva tem {}.",
                idacomodacao, acomodacao.capacidade, quantidade
            ))
            .into());
        }

        let diarias = Decimal::from(time::diarias(periodo.entrada, periodo.saida));
        let taxas = self
            .taxas_horario(
                idacomodacao,
                &periodo,
                atual.early_checkin,
                atual.late_checkout,
            )
            .await?;
        let valor_total = money::round2(atual.valordiaria * diarias + taxas);

        let log = ator.log(
            "remanejamento",
            format!(
                "Remanejou a reserva #{id} para a acomodação Nº{} de {} até {}",
                idacomodacao, periodo.entrada, periodo.saida
            ),
            "reserva",
            id,
            Some(serde_json::json!({
                "hospedes_anterior": atual.quantidade_hospedes,
                "hospedes": quantidade,
                "observacao_alterada": obs != atual.obs,
                "idacomodacao_anterior": atual.idacomodacao,
                "idacomodacao": idacomodacao,
                "entrada_anterior": atual.entradaprevista,
                "saida_anterior": atual.saidaprevista,
                "entrada": periodo.entrada,
                "saida": periodo.saida,
            })),
        );

        // Preserva centavos do total contratado quando só muda o quarto ou a data.
        let mudou_estadia = time::diarias(atual.entradaprevista, atual.saidaprevista)
            != time::diarias(periodo.entrada, periodo.saida)
            || ((atual.early_checkin || atual.late_checkout)
                && (atual.idacomodacao != idacomodacao
                    || atual.entradaprevista != periodo.entrada));
        let edicao = clarituz_domain::ports::EdicaoReserva {
            anterior: atual,
            valor_total: mudou_estadia.then_some(valor_total),
            quantidade_hospedes: quantidade,
            obs,
        };
        let reserva = self
            .reservas
            .remanejar(id, idacomodacao, &periodo, edicao, log)
            .await?;
        self.notificar_distribuicao(
            idacomodacao,
            periodo.entrada,
            periodo.saida,
            "reserva_remanejada",
        )
        .await;
        Ok(reserva)
    }

    /// Reserva online vinda do site público — mesmo agregado de `criar`,
    /// sem `Ator`: valida o formulário, faz find-or-create do cliente e
    /// cria a reserva pendente ('p'). Período ocupado devolve
    /// `status="consulta_registrada"` e avisa a recepção em tempo real —
    /// o visitante vira lead em vez de erro 409.
    pub async fn criar_reserva_site(
        &self,
        input: ReservaPublicaInput,
        ip: Option<&str>,
    ) -> AppResult<ReservaPublicaOutput> {
        let nome = input.nome.trim().to_string();
        let email = input.email.trim().to_lowercase();
        let telefone = input.telefone.trim().to_string();
        if nome.is_empty() || email.is_empty() || telefone.is_empty() {
            return Err(DomainError::validacao("Informe nome, e-mail e telefone.").into());
        }
        // CDC — a política de cancelamento precisa de aceite registrado.
        if !input.aceito_termos {
            return Err(DomainError::validacao(
                "É preciso aceitar a política de cancelamento e a política de privacidade.",
            )
            .into());
        }
        if input.check_out < input.check_in {
            return Err(DomainError::validacao(
                "A data de check-out deve ser igual ou posterior ao check-in.",
            )
            .into());
        }

        let periodo = PeriodoEstadia::new(input.check_in, input.check_out)?;
        let diarias = Decimal::from(time::diarias(periodo.entrada, periodo.saida));

        // id explícito → slug do CMS → primeira acomodação ativa.
        let acomodacao = if let Some(id) = input.idacomodacao {
            self.acomodacoes.buscar(id).await?.filter(|a| a.ativo)
        } else if let Some(slug) = input
            .slug
            .as_deref()
            .map(str::trim)
            .filter(|s| !s.is_empty())
        {
            self.acomodacoes.buscar_ativa_por_slug(slug).await?
        } else {
            None
        };
        let mut acomodacao = match acomodacao {
            Some(a) if !input.unidade_exata || input.idacomodacao == Some(a.id) => a,
            _ if input.unidade_exata => {
                return Err(DomainError::validacao("Selecione uma unidade do catálogo.").into());
            }
            _ => self.acomodacoes.primeira_ativa().await?.ok_or_else(|| {
                DomainError::nao_encontrado("Nenhuma acomodação ativa encontrada.")
            })?,
        };
        // O site oferece a categoria, não a unidade numerada — o slug vem
        // da unidade representativa. Se ela estiver ocupada no período,
        // atribui outra unidade livre do mesmo tipo; categoria esgotada
        // impede a reserva em vez de sobrepor outra.
        if input.unidade_exata {
            if input.hospedes < 1 || input.hospedes > acomodacao.capacidade {
                return Err(DomainError::validacao(
                    "Quantidade de hóspedes incompatível com a unidade escolhida.",
                )
                .into());
            }
            if self
                .reservas
                .disponibilidade(periodo, None, Some(acomodacao.id), None)
                .await?
                .is_empty()
            {
                return Err(DomainError::conflito(
                    "A unidade escolhida não está mais livre. Consulte novamente.",
                )
                .into());
            }
        } else if let Some(tipo) = acomodacao.idtipo_acomodacao {
            let livres = self
                .reservas
                .disponibilidade(periodo, None, None, None)
                .await?;
            match livres
                .iter()
                .find(|l| l.id == acomodacao.id)
                .or_else(|| livres.iter().find(|l| l.idtipo_acomodacao == Some(tipo)))
            {
                Some(l) if l.id != acomodacao.id => {
                    if let Some(outra) = self.acomodacoes.buscar(l.id).await?.filter(|a| a.ativo) {
                        acomodacao = outra;
                    }
                }
                Some(_) => {}
                None => {
                    return Err(DomainError::validacao(
                        "Não há disponibilidade nesta categoria para o período escolhido.",
                    )
                    .into())
                }
            }
        }

        let hospedes = input.hospedes.clamp(1, acomodacao.capacidade.max(1));

        let early = input.early_checkin.unwrap_or(false);
        let late = input.late_checkout.unwrap_or(false);
        let taxas = self
            .taxas_horario(acomodacao.id, &periodo, early, late)
            .await?;
        // A confirmação usa as mesmas linhas autoritativas que formaram a
        // cobrança, sem reconsultar tarifas nem dividir um total já arredondado.
        let diarias_confirmadas: Vec<DiariaPublicaOut> = if periodo.entrada == periodo.saida {
            // Compatibilidade do dia único: é uma diária na faixa do tipo, como antes.
            vec![DiariaPublicaOut {
                data: periodo.entrada,
                valor: self.diaria_para(&acomodacao, hospedes).await?,
            }]
        } else {
            self.reservas
                .precos_diarios(periodo, hospedes, &[acomodacao.id])
                .await?
                .into_iter()
                .map(|p| DiariaPublicaOut {
                    data: p.dia,
                    valor: p.valor,
                })
                .collect()
        };
        if diarias_confirmadas.len() != time::diarias(periodo.entrada, periodo.saida) as usize {
            return Err(DomainError::conflito(
                "Não foi possível cotar todas as diárias. Consulte novamente.",
            )
            .into());
        }
        let base_estadia = money::round2(diarias_confirmadas.iter().map(|d| d.valor).sum());

        // Contrato corporativo — código público aplica o desconto negociado
        // na diária cobrada. Inválido/expirado não gera erro (não vaza a
        // existência do contrato) — a reserva segue na tarifa balcão.
        let contrato = match input
            .codigo_corporativo
            .as_deref()
            .map(str::trim)
            .filter(|c| !c.is_empty())
        {
            Some(codigo) => self
                .contratos
                .por_codigo(codigo)
                .await?
                .filter(|c| c.vigente(Utc::now().date_naive())),
            None => None,
        };
        let (base, idcontrato) = match &contrato {
            Some(c) => (
                money::round2(base_estadia * (Decimal::ONE - c.desconto_pct / Decimal::from(100))),
                Some(c.id),
            ),
            None => (base_estadia, None),
        };
        let valor_total = money::round2(base + taxas);
        if input
            .valor_total_esperado_centavos
            .is_some_and(|centavos| Decimal::new(centavos, 2) != valor_total)
        {
            return Err(DomainError::conflito(
                "O total da estadia mudou. Confira os valores atualizados antes de reservar.",
            )
            .into());
        }

        // CPF limpo localiza o cadastro; sem CPF válido gera `SITE-…`
        // para satisfazer a coluna NOT NULL até o check-in completar a ficha.
        let cpf_limpo = input
            .cpf
            .as_deref()
            .map(|c| c.chars().filter(char::is_ascii_digit).collect::<String>())
            .filter(|c| c.len() >= 11);
        let cpf = cpf_limpo.clone().unwrap_or_else(|| {
            let digitos: String = telefone.chars().filter(char::is_ascii_digit).collect();
            format!("SITE-{digitos}-{}", &ids::simples()[..6])
        });
        let idcliente = self
            .clientes
            .site_upsert(&NovoClienteSite {
                nome: nome.clone(),
                cpf,
                cpf_busca: cpf_limpo,
                data_nascimento: input.data_nascimento,
                email: email.clone(),
                // Telefone gravado normalizado (dígitos + DDI) — WhatsApp
                // transacional depende do formato internacional.
                telefone: tel_vo::normalizar_whatsapp_ddi(&telefone, input.telefone_ddi.as_deref())
                    .unwrap_or(telefone.clone()),
            })
            .await?;
        // Consentimento transacional de WhatsApp — independente do
        // marketing; a última escolha do hóspede prevalece.
        self.clientes
            .site_consent_whatsapp(idcliente, input.aceito_whatsapp)
            .await?;

        let obs = match input
            .observacoes
            .as_deref()
            .map(str::trim)
            .filter(|o| !o.is_empty())
        {
            Some(o) => format!("[Site] Tel: {telefone} | E-mail: {email} | Obs: {o}"),
            None => format!("[Reserva pelo Site] Tel: {telefone} | E-mail: {email}"),
        };
        let recepcao_garantida = input.pagamento == Some(PagamentoReservaSite::Recepcao)
            && self.recepcao_garante_reserva();
        // `valordiaria` guarda a diária média — relatórios e o detalhe
        // da reserva exibem o preço efetivo por noite.
        let diaria = money::round2(base / diarias);

        let nova = NovaReserva {
            idacomodacao: acomodacao.id,
            idcliente,
            quantidade_hospedes: hospedes,
            periodo,
            obs: Some(obs),
            valordiaria: diaria,
            valor_total,
            early_checkin: early,
            late_checkout: late,
            // Só o pagamento na recepção explicitamente garantido pela
            // política comercial dispensa o prazo; Pix e legado mantêm hold.
            expira_em: (!recepcao_garantida)
                .then(|| Utc::now() + Duration::minutes(self.hold_minutos)),
            pagamento_site: input.pagamento,
            idoperadora: None,
            idcontrato,
        };
        let log = NovoLog {
            idfuncionario: None,
            acao: "cadastro".into(),
            obs: format!("Reserva pelo site — {nome} ({telefone})"),
            tabela: "reserva",
            idtabela: 0,
            dados: Some(json!({
                "idcliente": idcliente,
                "idacomodacao": acomodacao.id,
                "origem": "site",
            })),
        };

        match self.reservas.criar(&nova, log).await {
            Ok(reserva) => {
                self.notificar_distribuicao(
                    nova.idacomodacao,
                    nova.periodo.entrada,
                    nova.periodo.saida,
                    "reserva_site",
                )
                .await;
                // CDC/LGPD — aceite com IP; consentimento de marketing separado.
                self.lgpd
                    .marcar_termos(reserva.id, ip.unwrap_or("desconhecido"))
                    .await?;
                if input.aceito_marketing {
                    let _ = self.lgpd.registrar_consent(idcliente).await;
                }
                // site_upsert já grava este nome, em inserções e atualizações.
                self.eventos.avisar(
                    Aviso::novo(
                        TipoAviso::Sucesso,
                        format!(
                            "Nova reserva pelo site — #{} {}",
                            acomodacao.numero, acomodacao.nome
                        ),
                        format!(
                            "Reserva registrada pelo site de {} a {} para {hospedes} hóspede(s). Telefone: {telefone}.{}",
                            periodo.entrada.format("%d/%m/%Y"),
                            periodo.saida.format("%d/%m/%Y"),
                            titular_no_aviso(Some(&nome)),
                        ),
                    )
                    .dados(json!({
                        "idreserva": reserva.id,
                        "idcliente": idcliente,
                        "idacomodacao": acomodacao.id,
                        "origem": "site",
                    })),
                );
                // Pós-commit: a intenção de comunicação sai pela outbox —
                // falha aqui nunca desfaz a reserva persistida.
                if let Some(c) = &self.comunicacao {
                    if let Err(e) = c.sinalizar_reserva_criada(reserva.id).await {
                        tracing::warn!(idreserva = reserva.id, erro = %e,
                            "pós-reserva: sinalização de criação falhou");
                    }
                }
                let (status, mensagem) = match input.pagamento {
                    Some(PagamentoReservaSite::Recepcao) if recepcao_garantida => (
                        "reserva_pagamento_recepcao",
                        "Reserva garantida. O pagamento será feito na recepção.".to_owned(),
                    ),
                    Some(PagamentoReservaSite::Recepcao) => (
                        "aguardando_recepcao",
                        "Preferência registrada. A acomodação fica reservada temporariamente, mas a reserva ainda não está garantida. Fale com a recepção antes do prazo; depois dele, a acomodação pode ser liberada.".to_owned(),
                    ),
                    Some(PagamentoReservaSite::Pix) => (
                        "aguardando_pix",
                        "Aguardando Pix. O pagamento direto precisa ser confirmado pela recepção; confira o prazo antes de pagar.".to_owned(),
                    ),
                    Some(PagamentoReservaSite::Infinitepay) => (
                        "aguardando_infinitepay",
                        "Aguardando confirmação do pagamento pela InfinitePay.".to_owned(),
                    ),
                    None => (
                        "reserva_criada",
                        format!(
                            "Reserva Nº #{} registrada com sucesso! Nossa recepção já foi notificada em tempo real.",
                            reserva.id
                        ),
                    ),
                };
                Ok(ReservaPublicaOutput {
                    ok: true,
                    status,
                    expira_em: reserva.expira_em,
                    idreserva: Some(reserva.id),
                    idcliente,
                    token_publico: Some(reserva.token_publico),
                    acomodacao_nome: Some(acomodacao.nome.clone()),
                    acomodacao_numero: Some(acomodacao.numero),
                    diarias: diarias_confirmadas,
                    valor_total: Some(nova.valor_total),
                    desconto_corporativo: Some(money::round2(base_estadia - base)),
                    taxas_horario: Some(taxas),
                    mensagem,
                })
            }
            // Modo legado: período ocupado vira lead para a recepção.
            // A seleção explícita exige nova consulta em caso de concorrência.
            Err(DomainError::Conflito(_)) if !input.unidade_exata => {
                self.eventos.avisar(
                    Aviso::novo(
                        TipoAviso::Alerta,
                        format!(
                            "Consulta pelo site (período ocupado) — #{} {}",
                            acomodacao.numero, acomodacao.nome
                        ),
                        format!(
                            "{nome} ({telefone} / {email}) pediu {} a {} ({hospedes} hóspede(s)) — quarto já possui reserva no período.",
                            periodo.entrada.format("%d/%m/%Y"),
                            periodo.saida.format("%d/%m/%Y"),
                        ),
                    )
                    .dados(json!({
                        "idcliente": idcliente,
                        "idacomodacao": acomodacao.id,
                        "origem": "site_conflito",
                    })),
                );
                Ok(ReservaPublicaOutput {
                    ok: true,
                    status: "consulta_registrada",
                    expira_em: None,
                    idreserva: None,
                    idcliente,
                    token_publico: None,
                    acomodacao_nome: None,
                    acomodacao_numero: None,
                    diarias: Vec::new(),
                    valor_total: None,
                    desconto_corporativo: None,
                    taxas_horario: None,
                    mensagem: "Sua solicitação foi enviada em tempo real para a recepção! Como este quarto já possui bloqueio em parte das datas escolhidas, nossa equipe entrará em contato para confirmar a melhor opção.".into(),
                })
            }
            Err(e) => Err(e.into()),
        }
    }

    pub async fn checkin(
        &self,
        ator: &Ator,
        id: i64,
        em: chrono::DateTime<chrono::Utc>,
    ) -> AppResult<Reserva> {
        self.checkin_com_antecipacao(ator, id, em, None).await
    }

    #[instrument(skip(self, ator, antecipacao))]
    pub async fn checkin_com_antecipacao(
        &self,
        ator: &Ator,
        id: i64,
        em: chrono::DateTime<chrono::Utc>,
        mut antecipacao: Option<AntecipacaoCheckin>,
    ) -> AppResult<Reserva> {
        let dia_negocio = em
            .with_timezone(&chrono_tz::America::Sao_Paulo)
            .date_naive();
        let log = if let Some(a) = antecipacao.as_mut() {
            ator.exigir_admin()?;
            if dia_negocio != time::hoje() || a.entrada != dia_negocio {
                return Err(DomainError::validacao(
                    "Confirme a antecipação para a data de hoje, no fuso da pousada.",
                )
                .into());
            }
            a.motivo = a.motivo.trim().to_owned();
            if !(3..=200).contains(&a.motivo.chars().count()) {
                return Err(DomainError::validacao(
                    "Informe o motivo da antecipação (3 a 200 caracteres).",
                )
                .into());
            }
            ator.log(
                "checkin_antecipado",
                format!("Antecipou a entrada e realizou o check-in da reserva Nº{id}"),
                "reserva",
                id,
                Some(json!({
                    "entrada_anterior": a.entrada_prevista,
                    "entrada": a.entrada,
                    "saida": a.saida_prevista,
                    "idacomodacao": a.idacomodacao,
                    "acrescimo": a.acrescimo,
                    "motivo": a.motivo,
                })),
            )
        } else {
            ator.log(
                "checkin",
                format!("Realizou o check-in na reserva Nº{id}"),
                "reserva",
                id,
                Some(json!({"idreserva": id, "acao": "check-in"})),
            )
        };
        // ECA (art. 82): menor só se hospeda acompanhado dos pais/responsável
        // ou com autorização documentada. Sem adulto na reserva e sem
        // autorização registrada → check-in bloqueado.
        let reserva_atual = self.buscar(id).await?;
        let hoje = dia_negocio;
        let titular = self.clientes.buscar(reserva_atual.idcliente).await?;
        let ficha = titular.as_ref().ok_or_else(|| DomainError::regra(
            "Não foi possível identificar o titular da reserva. Confira o cadastro antes do check-in.",
        ))?;
        let nascimento = ficha.data_nascimento.ok_or_else(|| DomainError::regra(
            "Cadastro provisório. Complete o CPF e a data de nascimento em Clientes antes do check-in.",
        ))?;
        let titular_adulto = Cliente::maior_de_idade(nascimento, hoje);
        let acompanhantes = self.acompanhantes.listar(id).await?;
        let adulto_acomp = acompanhantes.iter().any(|a| {
            a.data_nascimento
                .is_none_or(|d| Cliente::maior_de_idade(d, hoje))
        });
        let tem_menor = !titular_adulto
            || acompanhantes.iter().any(|a| {
                a.data_nascimento
                    .is_some_and(|d| !Cliente::maior_de_idade(d, hoje))
            });
        if tem_menor && !titular_adulto && !adulto_acomp {
            let aut = self.lgpd.autorizacao_menor(id).await?;
            if aut.as_deref().map_or_default(str::trim).is_empty() {
                return Err(DomainError::regra(
                    "Menor desacompanhado (ECA art. 82): registre a autorização \
                     dos pais ou responsável legal antes do check-in.",
                )
                .into());
            }
        }

        let reserva = self
            .reservas
            .checkin(id, em, antecipacao.as_ref(), log)
            .await?;
        if antecipacao.is_some() {
            self.notificar_distribuicao(
                reserva.idacomodacao,
                reserva.entradaprevista,
                reserva.saidaprevista,
                "reserva_remanejada",
            )
            .await;
        }
        self.eventos.avisar(
            Aviso::novo(
                TipoAviso::Sucesso,
                "Check-in realizado",
                format!(
                    "Reserva Nº{id} em estadia.{}",
                    titular_no_aviso(titular.as_ref().map(|c| c.nome.as_str()))
                ),
            )
            .de_ator(ator.id, &ator.nome)
            .dados(serde_json::json!({"idreserva": id})),
        );
        Ok(reserva)
    }

    /// Fecha a conta: adicionais + desconto + forma de pagamento.
    /// `valor_final` é calculado aqui — o banco só persiste.
    #[instrument(skip(self, ator, req))]
    pub async fn checkout(
        &self,
        ator: &Ator,
        id: i64,
        req: CheckoutRequest,
    ) -> AppResult<(Reserva, Consumo)> {
        let reserva = self.buscar(id).await?;
        if !reserva.status.permite_checkout() {
            return match reserva.status {
                StatusReserva::Cancelada => Err(DomainError::conflito(
                    "Reserva cancelada. Não é possível fazer check-out.",
                )
                .into()),
                StatusReserva::Finalizada => {
                    Err(DomainError::conflito("Check-out já realizado.").into())
                }
                _ => Err(DomainError::regra(
                    "É necessário realizar o check-in antes do check-out.",
                )
                .into()),
            };
        }

        let consumo = self
            .reservas
            .consumo_da_reserva(id)
            .await?
            .ok_or_else(|| DomainError::nao_encontrado("Conta de consumo não encontrada."))?;
        if !consumo.status.aberto() {
            return Err(
                DomainError::conflito("Consumo da reserva já foi concluído ou cancelado.").into(),
            );
        }

        let pagamento = self
            .pagamentos
            .buscar(req.idforma_pagamento)
            .await?
            .filter(|p| p.ativo)
            .ok_or_else(|| DomainError::validacao("Forma de pagamento inválida."))?;

        let desconto_bruto = req.total_desconto.unwrap_or(Decimal::ZERO);
        if desconto_bruto < Decimal::ZERO {
            return Err(DomainError::validacao("Desconto não pode ser negativo.").into());
        }
        let desconto = money::round2(desconto_bruto);

        // adicionais válidos (motivo + valor positivo)
        let adicionais: Vec<NovoAdicional> = req
            .adicionais
            .into_iter()
            .filter_map(|a| {
                let motivo = a.motivo.trim().to_string();
                if motivo.is_empty() || a.valor <= Decimal::ZERO {
                    None
                } else {
                    Some(NovoAdicional {
                        motivo,
                        valor: money::round2(a.valor),
                    })
                }
            })
            .collect();
        let total_adicionais = money::sum(adicionais.iter().map(|a| &a.valor));

        let valor_final = money::round2(
            consumo.valor_estadia
                + consumo.valor_itens
                + consumo.valor_adicional
                + total_adicionais
                - desconto,
        );
        if valor_final < Decimal::ZERO {
            return Err(DomainError::validacao("Desconto maior que o total da conta.").into());
        }

        let comprovante = format!(
            "comprovante_{}_{:08x}.txt",
            id,
            uuid::Uuid::new_v4().as_u128() as u64
        );

        let recebimento = req
            .recebimento
            .map(|r| (r.idconta_financeira, r.saldo_confirmado));
        if let Some((idconta, saldo)) = recebimento {
            ator.exigir_gerencial()?;
            if idconta <= 0 || saldo <= Decimal::ZERO || saldo != money::round2(saldo) {
                return Err(DomainError::validacao(
                    "Conta financeira ou saldo confirmado inválido.",
                )
                .into());
            }
        }
        let cmd = ComandoCheckout {
            recebimento,
            idreserva: id,
            idforma_pagamento: pagamento.id,
            valor_estadia: consumo.valor_estadia,
            total_desconto: money::round2(desconto),
            valor_final,
            adicionais,
            comprovante: Some(comprovante),
        };

        let log = ator.log(
            "checkout",
            format!("Realizou o check-out da reserva Nº{id} no valor de R$ {valor_final}"),
            "reserva",
            id,
            Some(serde_json::json!({
                "idreserva": id,
                "acao": "check-out",
                "valor_final": valor_final,
                "recebimento": recebimento.map(|(conta, valor)| serde_json::json!({"idconta": conta, "valor": valor})),
            })),
        );

        let out = self.reservas.checkout(&cmd, time::agora(), log).await?;
        let nome = self.nome_titular_para_aviso(out.0.idcliente).await;
        self.eventos.avisar(
            Aviso::novo(
                TipoAviso::Sucesso,
                "Check-out realizado",
                format!(
                    "Reserva Nº{id} finalizada — R$ {valor_final}.{}",
                    titular_no_aviso(nome.as_deref())
                ),
            )
            .de_ator(ator.id, &ator.nome)
            .dados(serde_json::json!({"idreserva": id, "valor_final": valor_final})),
        );
        Ok(out)
    }

    /// Cancelamento com compensação financeira.
    ///
    /// Reserva `iniciada` exige nível administrativo — direto ou via
    /// credenciais de admin no corpo (paridade com `aCancelarReservaAdm.php`).
    #[instrument(skip(self, ator, req))]
    pub async fn cancelar(
        &self,
        ator: &Ator,
        id: i64,
        req: CancelarReservaRequest,
    ) -> AppResult<CancelamentoResponse> {
        let reserva = self.buscar(id).await?;

        if reserva.status == StatusReserva::Iniciada && !ator.is_admin() {
            let (login, senha) = match (&req.login_admin, &req.senha_admin) {
                (Some(l), Some(s)) => (l.as_str(), s.as_str()),
                _ => {
                    return Err(DomainError::proibido(
                        "Cancelar reserva em estadia exige credenciais de administrador.",
                    )
                    .into())
                }
            };
            if !self.auth.autenticar_admin(login, senha).await? {
                return Err(
                    DomainError::proibido("Credenciais de administrador inválidas.").into(),
                );
            }
        }

        let motivo = req
            .motivo
            .as_deref()
            .map(str::trim)
            .filter(|m| !m.is_empty());
        let log = ator.log(
            "cancelar",
            format!(
                "Cancelou a reserva Nº{id}{}",
                motivo.map_or_default(|m| format!(" (motivo: {m})"))
            ),
            "reserva",
            id,
            Some(serde_json::json!({"idreserva": id, "motivo": motivo})),
        );

        let out = self
            .reservas
            .cancelar(id, motivo, Some(ator.id), log)
            .await?;
        self.notificar_distribuicao(
            reserva.idacomodacao,
            reserva.entradaprevista,
            reserva.saidaprevista,
            "reserva_cancelada",
        )
        .await;
        let nome = self.nome_titular_para_aviso(reserva.idcliente).await;
        self.eventos.avisar(
            Aviso::novo(
                TipoAviso::Alerta,
                "Reserva cancelada",
                format!(
                    "Reserva Nº{id} cancelada.{}",
                    titular_no_aviso(nome.as_deref()),
                ),
            )
            .de_ator(ator.id, &ator.nome)
            .dados(serde_json::json!({"idreserva": id})),
        );
        // Pós-commit: suprime pendências e enfileira o aviso de
        // cancelamento — falha não desfaz o cancelamento.
        if let Some(c) = &self.comunicacao {
            if let Err(e) = c.sinalizar_reserva_cancelada(id).await {
                tracing::warn!(idreserva = id, erro = %e,
                    "pós-reserva: sinalização de cancelamento falhou");
            }
        }
        Ok(CancelamentoResponse {
            reserva: out.reserva,
            reembolso: out.reembolso,
        })
    }

    /// Venda de item do frigobar para a conta da reserva.
    /// Preço calculado no servidor: `quantidade × valor_unitario` do estoque.
    pub async fn registrar_item_consumido(
        &self,
        ator: &Ator,
        idreserva: i64,
        req: ItemConsumidoRequest,
    ) -> AppResult<ItemConsumido> {
        let reserva = self.buscar(idreserva).await?;
        if reserva.status != StatusReserva::Iniciada {
            return Err(DomainError::regra(
                "Consumo só pode ser lançado com a reserva em estadia (check-in realizado).",
            )
            .into());
        }
        let consumo = self
            .reservas
            .consumo_da_reserva(idreserva)
            .await?
            .filter(|c| c.status.aberto())
            .ok_or_else(|| DomainError::conflito("Conta de consumo não está aberta."))?;

        if req.quantidade <= 0 || req.iditem_frigobar <= 0 {
            return Err(DomainError::validacao("Item e quantidade são obrigatórios.").into());
        }

        let novo = NovoItemConsumido {
            idconsumo: consumo.id,
            iditem_frigobar: req.iditem_frigobar,
            quantidade: req.quantidade,
            // recalculado na infra com o preço real do item
            valor_total: Decimal::ZERO,
        };

        let log = ator.log(
            "consumo",
            format!(
                "Lançou {} item(ns) do frigobar no consumo Nº{}",
                req.quantidade, consumo.id
            ),
            "itensconsumidos",
            0,
            Some(serde_json::json!({"idconsumo": consumo.id, "quantidade": req.quantidade})),
        );

        let item = self
            .reservas
            .registrar_item_consumido(&novo, ator.id, log)
            .await?;

        // ticket de produção (KOT) — best-effort: falha de impressão não
        // derruba o lançamento; o ticket pode ser reimpresso depois.
        if let Ok(Some(imp)) = self.impressoras.por_item_estoque(item.iditem).await {
            let l = vec![
                LinhaRecibo::Titulo(format!("PEDIDO — {}", imp.nome.to_uppercase())),
                LinhaRecibo::Separador,
                LinhaRecibo::Par {
                    texto: "Reserva".into(),
                    valor: format!("Nº {idreserva}"),
                },
                LinhaRecibo::Separador,
                LinhaRecibo::Par {
                    texto: item.nome.clone(),
                    valor: format!("x{}", item.quantidade),
                },
                LinhaRecibo::Separador,
                LinhaRecibo::Avanco(2),
            ];
            if let Err(e) = self
                .impressora
                .imprimir(imp.ip.trim(), imp.porta as u16, &l)
                .await
            {
                tracing::warn!(impressora = %imp.nome, erro = %e, "auto-KOT falhou");
            }
        }
        Ok(item)
    }

    pub async fn itens_consumidos(&self, idreserva: i64) -> AppResult<Vec<ItemConsumido>> {
        let consumo = self
            .reservas
            .consumo_da_reserva(idreserva)
            .await?
            .ok_or_else(|| DomainError::nao_encontrado("Conta de consumo não encontrada."))?;
        self.reservas
            .listar_itens_consumidos(consumo.id)
            .await
            .map_err(Into::into)
    }

    pub async fn adicionais(&self, idreserva: i64) -> AppResult<Vec<AdicionalConsumo>> {
        let consumo = self
            .reservas
            .consumo_da_reserva(idreserva)
            .await?
            .ok_or_else(|| DomainError::nao_encontrado("Conta de consumo não encontrada."))?;
        self.reservas
            .listar_adicionais(consumo.id)
            .await
            .map_err(Into::into)
    }

    /// Lançamento avulso na conta durante a estadia (consumo adicional
    /// do legado) — exige reserva em estadia com conta aberta.
    pub async fn lancar_adicional(
        &self,
        ator: &Ator,
        idreserva: i64,
        req: AdicionalInput,
    ) -> AppResult<AdicionalConsumo> {
        let reserva = self.buscar(idreserva).await?;
        if reserva.status != StatusReserva::Iniciada {
            return Err(DomainError::regra(
                "Adicional só pode ser lançado com a reserva em estadia.",
            )
            .into());
        }
        if req.motivo.trim().is_empty() || req.valor <= Decimal::ZERO {
            return Err(DomainError::validacao("Descrição e valor são obrigatórios.").into());
        }
        let consumo = self
            .reservas
            .consumo_da_reserva(idreserva)
            .await?
            .filter(|c| c.status.aberto())
            .ok_or_else(|| DomainError::conflito("Conta de consumo não está aberta."))?;

        let novo = NovoAdicional {
            motivo: req.motivo.trim().to_string(),
            valor: req.valor,
        };
        let log = ator.log(
            "consumo",
            format!(
                "Lançou adicional de R$ {} no consumo Nº{}",
                novo.valor, consumo.id
            ),
            "adicionalconsumo",
            0,
            Some(serde_json::json!({"idconsumo": consumo.id})),
        );
        Ok(self
            .reservas
            .lancar_adicional(consumo.id, &novo, log)
            .await?)
    }

    // -----------------------------------------------------------------------
    // acompanhantes (demais ocupantes da reserva)
    // -----------------------------------------------------------------------

    pub async fn listar_acompanhantes(&self, idreserva: i64) -> AppResult<Vec<Acompanhante>> {
        self.buscar(idreserva).await?;
        Ok(self.acompanhantes.listar(idreserva).await?)
    }

    /// Registra acompanhante — permitido enquanto a reserva ocupa
    /// a acomodação (pendente ou em estadia).
    pub async fn adicionar_acompanhante(
        &self,
        ator: &Ator,
        idreserva: i64,
        input: AcompanhanteInput,
    ) -> AppResult<Acompanhante> {
        let reserva = self.buscar(idreserva).await?;
        if !reserva.status.ocupa() {
            return Err(DomainError::regra(
                "Acompanhantes só podem ser incluídos em reservas ativas.",
            )
            .into());
        }
        if input.nome.trim().is_empty() {
            return Err(DomainError::validacao("Nome do acompanhante é obrigatório.").into());
        }

        let novo = NovoAcompanhante {
            nome: input.nome.trim().to_string(),
            data_nascimento: input.data_nascimento,
            parentesco: opt_str(input.parentesco),
            doc_tipo: opt_str(input.doc_tipo).map(|t| t.to_lowercase()),
            doc_numero: opt_str(input.doc_numero),
        };
        let log = ator.log(
            "acompanhante",
            format!(
                "Incluiu o acompanhante {} na reserva Nº{idreserva}",
                novo.nome
            ),
            "reserva_acompanhante",
            idreserva,
            None,
        );
        Ok(self.acompanhantes.criar(idreserva, &novo, log).await?)
    }

    pub async fn remover_acompanhante(&self, ator: &Ator, id: i64) -> AppResult<()> {
        let log = ator.log(
            "acompanhante",
            format!("Removeu o acompanhante Nº{id}"),
            "reserva_acompanhante",
            id,
            None,
        );
        Ok(self.acompanhantes.remover(id, log).await?)
    }

    // -----------------------------------------------------------------------
    // FNRH — ficha de registro de hóspedes (arquivo digital imutável)
    // -----------------------------------------------------------------------

    /// Fichas emitidas para a reserva, mais recente primeiro.
    pub async fn listar_fnrh(&self, idreserva: i64) -> AppResult<Vec<Fnrh>> {
        self.buscar(idreserva).await?;
        Ok(self.fnrh.listar_por_reserva(idreserva).await?)
    }

    /// Arquivo digital do hóspede — fichas de todas as estadias.
    pub async fn listar_fnrh_cliente(&self, idcliente: i64) -> AppResult<Vec<Fnrh>> {
        self.clientes
            .buscar(idcliente)
            .await?
            .ok_or_else(|| DomainError::nao_encontrado("Cliente não encontrado."))?;
        Ok(self.fnrh.listar_por_cliente(idcliente).await?)
    }

    /// Exportação SNE/CSV das fichas emitidas no período — envio manual ao MTur.
    pub async fn exportar_fnrh_csv(
        &self,
        inicio: chrono::NaiveDate,
        fim: chrono::NaiveDate,
    ) -> AppResult<String> {
        if fim < inicio {
            return Err(DomainError::validacao("Período inválido.").into());
        }
        let fichas = self.fnrh.listar_periodo(inicio, fim).await?;
        let mut csv = String::from(
            "ficha;reserva;emitida_em;nome;cpf;nascimento;nacionalidade;email;telefone;cidade;uf;motivo_viagem;placa;acomodacao;entrada;saida\n",
        );
        let cell = |v: &serde_json::Value| {
            v.as_str()
                .unwrap_or("")
                .replace(';', ",")
                .replace(['\r', '\n'], " ")
        };
        for f in fichas {
            let h = &f.dados["hospede"];
            let r = &f.dados["reserva"];
            let _ = writeln!(
                csv,
                "{};{};{};{};{};{};{};{};{};{};{};{};{};{};{};{}",
                f.id,
                f.idreserva,
                f.emitida_em.format("%d/%m/%Y %H:%M"),
                cell(&h["nome"]),
                cell(&h["cpf"]),
                cell(&h["data_nascimento"]),
                cell(&h["nacionalidade"]),
                cell(&h["email"]),
                cell(&h["telefone"]),
                cell(&h["cidade"]),
                cell(&h["estado"]),
                cell(&serde_json::json!(f.motivo_viagem)),
                cell(&serde_json::json!(f.placa_veiculo)),
                cell(&r["acomodacao"]),
                cell(&r["entradaprevista"]),
                cell(&r["saidaprevista"]),
            );
        }
        Ok(csv)
    }

    // ------------------------------------------------------------------
    // SERPRO — transmissão automática da ficha emitida, com histórico
    // ------------------------------------------------------------------

    /// Token público da reserva — QR/link da pré-ficha na recepção.
    pub async fn fnrh_token(&self, idreserva: i64) -> AppResult<uuid::Uuid> {
        self.reservas
            .buscar(idreserva)
            .await?
            .map(|r| r.token_publico)
            .ok_or_else(|| DomainError::nao_encontrado("reserva não encontrada").into())
    }

    /// Dispara a transmissão SERPRO de uma ficha emitida — best-effort:
    /// cada tentativa vira uma linha no histórico e o resultado é gravado;
    /// nunca derruba a emissão/check-in. Sem provider configurado a
    /// transmissão fica 'pendente' orientando a exportação manual.
    async fn transmitir_serpro(&self, idfnrh: i64, idreserva: i64) -> AppResult<()> {
        let tx = self.fnrh.transmissao_registrar(idfnrh, idreserva).await?;
        // Resolve o adapter: integração 'serpro' habilitada no cofre,
        // senão envs legadas. Falha do resolver vira 'erro' no histórico.
        let provedor = match &self.fnrh_resolver {
            None => None,
            Some(r) => match r.provedor().await {
                Ok(p) => p,
                Err(e) => {
                    self.fnrh
                        .transmissao_marcar(tx.id, "erro", None, Some(&e.to_string()))
                        .await?;
                    return Ok(());
                }
            },
        };
        let (status, protocolo, erro) = match provedor {
            None => (
                "pendente".to_string(),
                None,
                Some("SERPRO não configurado — envie pela exportação CSV".to_string()),
            ),
            Some(provedor) => {
                let ficha = self
                    .fnrh
                    .buscar(idfnrh)
                    .await?
                    .ok_or_else(|| DomainError::nao_encontrado("ficha não encontrada"))?;
                let est =
                    serde_json::to_value(self.estabelecimentos.obter().await?).unwrap_or_default();
                match provedor.transmitir(&ficha, &est).await {
                    Ok(ret) => ("transmitida".into(), ret.protocolo, ret.mensagem),
                    Err(e) => ("erro".into(), None, Some(e.to_string())),
                }
            }
        };
        self.fnrh
            .transmissao_marcar(tx.id, &status, protocolo.as_deref(), erro.as_deref())
            .await?;
        Ok(())
    }

    /// Painel — histórico das transmissões do período (mais recente antes).
    pub async fn fnrh_transmissoes(
        &self,
        inicio: chrono::NaiveDate,
        fim: chrono::NaiveDate,
        status: Option<&str>,
    ) -> AppResult<Vec<clarituz_domain::ports::FnrhTransmissaoView>> {
        if fim < inicio || (fim - inicio).num_days() > 366 {
            return Err(DomainError::validacao("Período inválido (máx. 1 ano).").into());
        }
        Ok(self.fnrh.transmissoes(inicio, fim, status).await?)
    }

    /// Reenvio manual — nova linha no histórico (cada tentativa conta).
    pub async fn retransmitir_fnrh(&self, idtx: i64) -> AppResult<()> {
        let tx = self
            .fnrh
            .transmissao_buscar(idtx)
            .await?
            .ok_or_else(|| DomainError::nao_encontrado("transmissão não encontrada"))?;
        self.transmitir_serpro(tx.idfnrh, tx.idreserva).await
    }

    // ------------------------------------------------------------------
    // fechamento do dia — pendências, no-show autorizado por PIN, relatório
    // ------------------------------------------------------------------

    pub async fn pendencias_fechamento(
        &self,
    ) -> AppResult<clarituz_domain::queries::PendenciasFechamento> {
        Ok(self.reservas.pendencias_fechamento().await?)
    }

    /// Marca a reserva como no-show (cancelamento sem reembolso) — exige o
    /// PIN gerencial configurado no estabelecimento, além do usuário logado.
    pub async fn marcar_no_show(&self, ator: &Ator, id: i64, pin: &str) -> AppResult<()> {
        let e = self
            .estabelecimentos
            .obter()
            .await?
            .ok_or_else(|| DomainError::nao_encontrado("Estabelecimento não configurado."))?;
        let esperado = e.pin_fechamento.as_deref().unwrap_or_default();
        if esperado.is_empty() {
            return Err(DomainError::regra(
                "Configure o PIN de fechamento em Dados da Pousada antes de marcar no-show.",
            )
            .into());
        }
        if pin.trim() != esperado {
            return Err(DomainError::validacao("PIN incorreto.").into());
        }
        let reserva = self.buscar(id).await?;
        if reserva.status != StatusReserva::Pendente {
            return Err(DomainError::regra(
                "Só é possível marcar no-show em reserva confirmada ainda não iniciada.",
            )
            .into());
        }
        self.reservas
            .cancelar(
                id,
                Some("no-show — decisão autorizada por PIN no fechamento"),
                Some(ator.id),
                ator.log(
                    "no-show",
                    format!("Marcou no-show da reserva Nº{id} no fechamento"),
                    "reserva",
                    id,
                    None,
                ),
            )
            .await?;
        Ok(())
    }

    /// Envia o relatório determinístico do fechamento para o e-mail da pousada.
    pub async fn enviar_relatorio_fechamento(&self, ator: &Ator) -> AppResult<()> {
        let e = self
            .estabelecimentos
            .obter()
            .await?
            .ok_or_else(|| DomainError::nao_encontrado("Estabelecimento não configurado."))?;
        let destino = e.email.clone().ok_or_else(|| {
            DomainError::regra("Configure o e-mail do estabelecimento para receber o relatório.")
        })?;
        let p = self.reservas.pendencias_fechamento().await?;
        let mut corpo = String::from("Fechamento do dia\n\n");
        let _ = writeln!(
            corpo,
            "Contas abertas: {} (total R$ {})",
            p.contas_abertas, p.contas_total
        );
        let _ = writeln!(
            corpo,
            "Check-outs pendentes: {}",
            p.checkouts_pendentes.len()
        );
        for c in &p.checkouts_pendentes {
            let _ = writeln!(
                corpo,
                "  - {} · {} · saída prevista {}",
                c.acomodacao_nome, c.cliente_nome, c.saidaprevista
            );
        }
        let _ = writeln!(corpo, "No-shows: {}", p.no_shows.len());
        for n in &p.no_shows {
            let _ = writeln!(
                corpo,
                "  - {} · {} · entrada prevista {} ({}d de atraso)",
                n.acomodacao_nome, n.cliente_nome, n.entradaprevista, n.dias_atraso
            );
        }
        let _ = writeln!(corpo, "\nGerado por {}.", ator.nome);
        self.fila
            .enfileirar(clarituz_domain::entities::NovoEnvio {
                canal: clarituz_domain::enums::CanalEnvio::Email,
                destino,
                template: "relatorio_fechamento".into(),
                payload: serde_json::json!({"corpo": corpo}),
                idreserva: None,
                idcliente: None,
                idfuncionario: Some(ator.id),
                agendado_para: chrono::Utc::now(),
            })
            .await?;
        Ok(())
    }

    /// Emite a FNRH: monta o snapshot completo (cliente + reserva +
    /// acompanhantes + emissor) e o persiste de forma imutável.
    pub async fn emitir_fnrh(
        &self,
        ator: &Ator,
        idreserva: i64,
        input: FnrhEmitRequest,
    ) -> AppResult<Fnrh> {
        let reserva = self
            .reservas
            .buscar_detalhe(idreserva)
            .await?
            .ok_or_else(|| DomainError::nao_encontrado("Reserva não encontrada."))?;
        if reserva.status == StatusReserva::Cancelada {
            return Err(
                DomainError::regra("Não é possível emitir FNRH de reserva cancelada.").into(),
            );
        }
        let cliente = self
            .clientes
            .buscar(reserva.idcliente)
            .await?
            .ok_or_else(|| DomainError::nao_encontrado("Cliente não encontrado."))?;
        // O conector SERPRO existente ainda não tem os códigos de país mapeados
        // para este fluxo. Não emita cópia local como se fosse a ficha oficial.
        if cliente.data_nascimento.is_none() {
            return Err(DomainError::regra(
                "Complete o cadastro do hóspede antes de emitir a FNRH.",
            )
            .into());
        }
        if cliente.internacional {
            return Err(DomainError::regra(
                "Para hóspedes internacionais, finalize a ficha no portal oficial da FNRH Digital.",
            )
            .into());
        }
        let acompanhantes = self.acompanhantes.listar(idreserva).await?;

        let motivo_viagem = input
            .motivo_viagem
            .map(|m| m.trim().to_string())
            .filter(|m| !m.is_empty());
        let placa_veiculo = input
            .placa_veiculo
            .map(|p| p.trim().to_uppercase())
            .filter(|p| !p.is_empty());

        let dados = json!({
            "hospede": {
                "nome": cliente.nome,
                "cpf": cliente.cpf,
                "data_nascimento": cliente.data_nascimento,
                "nacionalidade": cliente.nacionalidade,
                "naturalidade": cliente.naturalidade,
                "profissao": cliente.profissao,
                "email": cliente.email,
                "telefone": cliente.telefone,
                "logradouro": cliente.logradouro,
                "numero": cliente.numero,
                "complemento": cliente.complemento,
                "bairro": cliente.bairro,
                "cidade": cliente.cidade,
                "estado": cliente.estado,
                "cep": cliente.cep,
                "pais": cliente.pais,
                "tem_foto": cliente.tem_foto,
            },
            "reserva": {
                "id": reserva.id,
                "acomodacao": reserva.acomodacao_nome,
                "acomodacao_numero": reserva.acomodacao_numero,
                "quarto": reserva.quarto_numero,
                "entradaprevista": reserva.entradaprevista,
                "saidaprevista": reserva.saidaprevista,
                "checkin_em": reserva.checkin_em,
                "quantidade_hospedes": reserva.quantidade_hospedes,
            },
            "acompanhantes": acompanhantes,
            // Pré-ficha pública do hóspede: aceite + assinatura desenhada
            // (quando a pousada liga `fnrh_assinatura`), integra a via oficial.
            "pre_ficha": reserva.fnrh_hospede,
            "emitida_por": ator.nome,
        });

        let nova = NovaFnrh {
            idreserva,
            idcliente: reserva.idcliente,
            motivo_viagem: motivo_viagem.clone(),
            placa_veiculo,
            dados,
            emitida_por: Some(ator.id),
        };
        let log = ator.log(
            "fnrh",
            format!("Emitiu a FNRH da reserva Nº{idreserva}"),
            "fnrh",
            0,
            Some(json!({"idreserva": idreserva})),
        );
        let f = self.fnrh.emitir(&nova, log).await?;
        // SERPRO — a ficha emitida vai ao governo; falha de rede não
        // segura o check-in (reenvio fica no painel de transmissões).
        if let Err(e) = self.transmitir_serpro(f.id, idreserva).await {
            tracing::warn!(erro = %e, "fnrh: transmissão falhou — visível no painel");
        }
        Ok(f)
    }

    /// Exclui em definitivo uma reserva pendente ou cancelada junto com a
    /// conta de consumo — iniciadas/finalizadas devem ser canceladas antes.
    pub async fn remover(&self, ator: &Ator, id: i64) -> AppResult<()> {
        ator.exigir_admin()?;
        let log = ator.log(
            "remoção",
            format!("Excluiu a reserva Nº{id}"),
            "reserva",
            id,
            None,
        );
        Ok(self.reservas.remover(id, log).await?)
    }

    // ------------------------------------------------------------------
    // mapa por andar + bloqueio formal
    // ------------------------------------------------------------------

    /// Mapa de ocupação por pavimento — recepção e governança leem a
    /// mesma foto: reserva do dia, bloqueio, limpeza e manutenção.
    pub async fn mapa_quartos(&self) -> AppResult<Vec<MapaQuarto>> {
        Ok(self.reservas.mapa_quartos().await?)
    }

    /// Grade de tarifas por dia para o tape chart — resolve período/ocupação/base
    /// noite a noite, como o Innotel exibe dentro de cada célula do mapa.
    /// `fim` é exclusivo. Limitada a 45 dias para proteger o endpoint.
    pub async fn precos_grade(
        &self,
        inicio: NaiveDate,
        fim: NaiveDate,
    ) -> AppResult<Vec<PrecoDia>> {
        if fim <= inicio || (fim - inicio).num_days() > 45 {
            return Err(DomainError::validacao("Período inválido (máx. 45 dias).").into());
        }
        let ativas = self
            .acomodacoes
            .listar(
                true,
                PageParams {
                    page: 1,
                    per_page: 200,
                },
            )
            .await?;
        let ids: Vec<i64> = ativas.items.iter().map(|a| a.id).collect();
        let periodo = PeriodoEstadia::new(inicio, fim)?;
        Ok(self.reservas.precos_diarios(periodo, 2, &ids).await?)
    }

    /// Bloqueio formal — tira a unidade de toda disponibilidade (motor,
    /// recepção, pré-reserva WhatsApp). Valida período e motivo.
    pub async fn bloquear(
        &self,
        ator: &Ator,
        idacomodacao: i64,
        inicio: NaiveDate,
        fim: NaiveDate,
        motivo: &str,
    ) -> AppResult<Bloqueio> {
        let motivo = motivo.trim();
        if motivo.len() < 3 {
            return Err(DomainError::validacao("Informe o motivo do bloqueio.").into());
        }
        let periodo = PeriodoEstadia::new(inicio, fim)?;
        // Bloqueio sobre reserva ativa esconde o hóspede no mapa (o chip
        // 'bloqueado' tem precedência) e tira o quarto de disponibilidade
        // no meio da estadia — rejeita e aponta a reserva em conflito.
        let alvo = self.acomodacoes.buscar(idacomodacao).await?;
        let conflitos = self
            .reservas
            .reservas_conflitantes(
                idacomodacao,
                alvo.as_ref().is_some_and(|a| a.abrange_todas),
                &periodo,
            )
            .await?;
        if let Some(r) = conflitos.first() {
            let extra = if conflitos.len() > 1 {
                format!(" e mais {} reserva(s)", conflitos.len() - 1)
            } else {
                String::new()
            };
            return Err(DomainError::conflito(format!(
                "O período conflita com a reserva Nº{} ({}, {} a {}){extra} — \
                 remaneje ou cancele antes de bloquear.",
                r.id, r.cliente_nome, r.entradaprevista, r.saidaprevista
            ))
            .into());
        }
        let bloqueio = self
            .reservas
            .bloqueio_criar(idacomodacao, inicio, fim, motivo, ator.id)
            .await?;
        self.notificar_distribuicao(idacomodacao, inicio, fim, "bloqueio_criado")
            .await;
        Ok(bloqueio)
    }

    pub async fn bloqueios(&self) -> AppResult<Vec<Bloqueio>> {
        Ok(self.reservas.bloqueio_listar().await?)
    }

    pub async fn desbloquear(&self, _ator: &Ator, id: i64) -> AppResult<()> {
        // Intervalo do bloqueio precisa sair da janela — a remoção devolve o bloqueio.
        let bloqueios = self.reservas.bloqueio_listar().await?;
        let b = bloqueios.iter().find(|b| b.id == id).cloned();
        self.reservas.bloqueio_remover(id).await?;
        if let Some(b) = b {
            self.notificar_distribuicao(b.idacomodacao, b.inicio, b.fim, "bloqueio_removido")
                .await;
        }
        Ok(())
    }

    // -- grupos / eventos -----------------------------------------------------

    /// Cria grupo + rooming list; `bloquear=true` tira as unidades de venda
    /// no período (visível no mapa como bloqueio 'Grupo …').
    pub async fn criar_grupo(&self, ator: &Ator, input: GrupoInput) -> AppResult<Grupo> {
        let nome = input.nome.trim();
        if nome.len() < 3 {
            return Err(DomainError::validacao("Informe o nome do grupo.").into());
        }
        if input.unidades.is_empty() {
            return Err(
                DomainError::validacao("Selecione ao menos uma unidade (rooming list).").into(),
            );
        }
        let periodo = PeriodoEstadia::new(input.inicio, input.fim)?;
        // Mesmo cuidado do bloqueio avulso: grupo com `bloquear` tira as
        // unidades de venda no período — reserva ativa nelas é conflito.
        if input.bloquear.unwrap_or(true) {
            let ativas = self
                .acomodacoes
                .listar(
                    true,
                    PageParams {
                        page: 1,
                        per_page: 200,
                    },
                )
                .await?;
            let abrange = |id: i64| {
                ativas
                    .items
                    .iter()
                    .find(|a| a.id == id)
                    .is_some_and(|a| a.abrange_todas)
            };
            for &ida in &input.unidades {
                let conflitos = self
                    .reservas
                    .reservas_conflitantes(ida, abrange(ida), &periodo)
                    .await?;
                if let Some(r) = conflitos.first() {
                    return Err(DomainError::conflito(format!(
                        "Uma unidade do grupo já tem a reserva Nº{} ({}, {} a {}) no período — \
                         remaneje ou cancele antes de bloquear.",
                        r.id, r.cliente_nome, r.entradaprevista, r.saidaprevista
                    ))
                    .into());
                }
            }
        }
        Ok(self
            .reservas
            .grupo_criar(
                nome,
                opt_str(input.contato).as_deref(),
                input.idoperadora,
                opt_str(input.obs).as_deref(),
                input.inicio,
                input.fim,
                &input.unidades,
                input.bloquear.unwrap_or(true),
                ator.id,
            )
            .await?)
    }

    pub async fn grupos(&self) -> AppResult<Vec<Grupo>> {
        Ok(self.reservas.grupo_listar().await?)
    }

    pub async fn grupo_unidades(&self, idgrupo: i64) -> AppResult<Vec<GrupoUnidadeView>> {
        Ok(self.reservas.grupo_unidades(idgrupo).await?)
    }

    /// Remove o grupo — libera os bloqueios vinculados em cascata e
    /// desvincula reservas (`ON DELETE SET NULL`); as reservas permanecem.
    pub async fn remover_grupo(&self, _ator: &Ator, id: i64) -> AppResult<()> {
        Ok(self.reservas.grupo_remover(id).await?)
    }

    /// Vincula/desvincula uma reserva ao grupo (rooming list mostra o hóspede).
    pub async fn vincular_reserva_grupo(
        &self,
        _ator: &Ator,
        idreserva: i64,
        idgrupo: Option<i64>,
    ) -> AppResult<()> {
        Ok(self
            .reservas
            .reserva_vincular_grupo(idreserva, idgrupo)
            .await?)
    }
}

/// `Some(t)` → `None` quando vazio após trim.
fn opt_str(v: Option<String>) -> Option<String> {
    v.map(|s| s.trim().to_string()).filter(|s| !s.is_empty())
}

/// Decimal BRL → centavos inteiros (x100, arredondado) — fronteira onde
/// dinheiro vira unidade mínima para cobrança.
fn centavos(v: Decimal) -> AppResult<i64> {
    let c = (v * Decimal::from(100)).round();
    c.to_string()
        .parse::<i64>()
        .map_err(|_| DomainError::regra("Valor monetário inválido.").into())
}
