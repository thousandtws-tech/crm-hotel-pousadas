use super::de::{de_decimal, de_decimal_opt, de_i64_opt};
use chrono::{DateTime, NaiveDate, NaiveTime, Utc};
use chrono_tz::America::Sao_Paulo;
use rust_decimal::Decimal;
use serde::{Deserialize, Serialize};

#[derive(Debug, Deserialize)]
pub struct AcompanhanteInput {
    pub nome: String,
    pub data_nascimento: Option<NaiveDate>,
    pub parentesco: Option<String>,
    pub doc_tipo: Option<String>,
    pub doc_numero: Option<String>,
}

#[derive(Debug, Deserialize)]
pub struct FnrhEmitRequest {
    pub motivo_viagem: Option<String>,
    pub placa_veiculo: Option<String>,
}

#[derive(Debug, Deserialize)]
pub struct NoShowRequest {
    pub pin: String,
}
#[derive(Debug, Deserialize)]
pub struct ReservaInput {
    pub idacomodacao: i64,
    pub idcliente: i64,
    pub quantidade_hospedes: i32,
    pub entradaprevista: NaiveDate,
    pub saidaprevista: NaiveDate,
    pub obs: Option<String>,
    #[serde(default, deserialize_with = "de_decimal_opt")]
    pub valordiaria: Option<Decimal>,
    #[serde(default, deserialize_with = "de_decimal_opt")]
    pub valor_pacote: Option<Decimal>,
    pub early_checkin: Option<bool>,
    pub late_checkout: Option<bool>,
    pub idoperadora: Option<i64>,
    pub idcontrato: Option<i64>,
}

/// Remanejamento pelo mapa de ocupação — arrastar a reserva muda a
/// acomodação e/ou o período; a exclusion constraint protege o drop.
#[derive(Debug, Deserialize)]
pub struct RemanejarInput {
    pub quantidade_hospedes: Option<i32>,
    pub obs: Option<String>,
    /// Nova acomodação; `None` mantém a atual (drag só horizontal).
    pub idacomodacao: Option<i64>,
    pub entradaprevista: NaiveDate,
    pub saidaprevista: NaiveDate,
}

#[derive(Debug, Deserialize)]
#[allow(clippy::struct_excessive_bools)]
pub struct ReservaPublicaInput {
    /// Ausência preserva o fluxo legado dos clientes que ainda não enviam a escolha.
    #[serde(default)]
    pub pagamento: Option<clarituz_domain::enums::PagamentoReservaSite>,
    pub slug: Option<String>,
    pub idacomodacao: Option<i64>,
    /// Seleção de uma unidade do catálogo, sem realocação automática.
    #[serde(default)]
    pub unidade_exata: bool,
    /// Total visto pelo visitante. É apenas uma condição, nunca o valor usado para cobrar.
    pub valor_total_esperado_centavos: Option<i64>,
    pub check_in: NaiveDate,
    pub check_out: NaiveDate,
    pub hospedes: i32,
    pub nome: String,
    pub email: String,
    pub telefone: String,
    pub cpf: Option<String>,
    pub data_nascimento: Option<NaiveDate>,
    pub observacoes: Option<String>,
    pub early_checkin: Option<bool>,
    pub late_checkout: Option<bool>,
    #[serde(default)]
    pub aceito_termos: bool,
    #[serde(default)]
    pub aceito_marketing: bool,
    /// Consentimento transacional de WhatsApp (status da reserva) —
    /// independente do marketing; clientes antigos/padrao → false.
    #[serde(default)]
    pub aceito_whatsapp: bool,
    /// Landsnummer (DDI) från väljaren på webbplatsen — t.ex. "55".
    /// Tas bort från telefonnumret om det redan ingår.
    pub telefone_ddi: Option<String>,
    pub codigo_corporativo: Option<String>,
}

#[derive(Debug, Serialize)]
pub struct ReservaPublicaOutput {
    pub ok: bool,
    pub status: &'static str,
    pub expira_em: Option<DateTime<Utc>>,
    pub idreserva: Option<i64>,
    pub idcliente: i64,
    pub token_publico: Option<uuid::Uuid>,
    pub mensagem: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub acomodacao_nome: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub acomodacao_numero: Option<i32>,
    /// Composição da hospedagem antes de desconto/acréscimos.
    #[serde(skip_serializing_if = "Vec::is_empty")]
    pub diarias: Vec<DiariaPublicaOut>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub valor_total: Option<Decimal>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub desconto_corporativo: Option<Decimal>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub taxas_horario: Option<Decimal>,
}

/// Regras públicas do motor — o site esconde early/late em alta
/// temporada e exibe a taxa quando configurada. O servidor revalida.
#[derive(Debug, Serialize)]
pub struct RegrasPublicas {
    pub oferta: Option<serde_json::Value>,
    pub temporada_alta: Vec<clarituz_domain::entities::JanelaTemporada>,
    pub taxa_early: Decimal,
    pub taxa_late: Decimal,
}
#[derive(Debug, Deserialize, Default)]
pub struct CheckinRequest {
    pub data: Option<NaiveDate>,
    pub hora: Option<NaiveTime>,
    pub antecipacao: Option<clarituz_domain::ports::AntecipacaoCheckin>,
}

impl CheckinRequest {
    pub fn instante(&self) -> DateTime<Utc> {
        let hoje = clarituz_shared::time::hoje();
        let data = self.data.unwrap_or(hoje);
        // hora ausente → relógio de São Paulo: Utc::now().time() daria o
        // horário UTC e, composto abaixo com Sao_Paulo, gravaria checkin_em
        // ~3h adiantado (até ~21h errado entre 21h–23h59 locais).
        let hora = self
            .hora
            .unwrap_or_else(|| Utc::now().with_timezone(&Sao_Paulo).time());
        match data.and_time(hora).and_local_timezone(Sao_Paulo).single() {
            Some(dt) => dt.with_timezone(&Utc),
            None => Utc::now(),
        }
    }
}

#[derive(Debug, Deserialize)]
pub struct AdicionalInput {
    pub motivo: String,
    #[serde(deserialize_with = "de_decimal")]
    pub valor: Decimal,
}

#[derive(Debug, Deserialize)]
pub struct CheckoutRequest {
    #[serde(default)]
    pub recebimento: Option<RecebimentoCheckoutInput>,
    pub idforma_pagamento: i64,
    #[serde(default, deserialize_with = "de_decimal_opt")]
    pub total_desconto: Option<Decimal>,
    #[serde(default)]
    pub adicionais: Vec<AdicionalInput>,
}

#[derive(Debug, Deserialize)]
pub struct RecebimentoCheckoutInput {
    pub idconta_financeira: i64,
    #[serde(deserialize_with = "de_decimal")]
    pub saldo_confirmado: Decimal,
}

#[derive(Debug, Deserialize)]
pub struct CancelarReservaRequest {
    pub motivo: Option<String>,
    pub login_admin: Option<String>,
    pub senha_admin: Option<String>,
}

#[derive(Debug, Deserialize)]
pub struct ItemConsumidoRequest {
    pub iditem_frigobar: i64,
    pub quantidade: i32,
}

#[derive(Debug, Deserialize)]
pub struct DisponibilidadeQuery {
    pub inicio: NaiveDate,
    pub fim: NaiveDate,
    pub idacomodacao: Option<i64>,
    pub excluir_reserva: Option<i64>,
    pub hospedes: Option<i32>,
}

#[derive(Debug, Deserialize)]
pub struct TarifaOcupacaoInput {
    pub hospedes: i32,
    #[serde(deserialize_with = "de_decimal")]
    pub valor: Decimal,
}

/// Diária diferenciada por período — `inicio`/`fim` são as noites
/// cobertas (inclusive). Sobrepõe tarifa por ocupação e tarifa base.
#[derive(Debug, Deserialize)]
pub struct TarifaPeriodoInput {
    pub inicio: NaiveDate,
    pub fim: NaiveDate,
    #[serde(deserialize_with = "de_decimal")]
    pub valor: Decimal,
    pub rotulo: Option<String>,
    pub prioridade: Option<i16>,
}

#[derive(Debug, Deserialize)]
pub struct GrupoInput {
    pub nome: String,
    pub contato: Option<String>,
    pub idoperadora: Option<i64>,
    pub obs: Option<String>,
    pub inicio: NaiveDate,
    pub fim: NaiveDate,
    pub unidades: Vec<i64>,
    pub bloquear: Option<bool>,
}

#[derive(Debug, Deserialize)]
pub struct ReservaFiltroQuery {
    pub inicio: Option<NaiveDate>,
    pub fim: Option<NaiveDate>,
    pub status: Option<String>,
    #[serde(default, deserialize_with = "de_i64_opt")]
    pub idacomodacao: Option<i64>,
    #[serde(default, deserialize_with = "de_i64_opt")]
    pub idcliente: Option<i64>,
    pub busca: Option<String>,
    /// Saída prevista exata (YYYY-MM-DD) — filtro "saídas de hoje" da recepção.
    pub saida_em: Option<NaiveDate>,
    /// Saída prevista até o dia (inclusive) — inclui check-out vencido.
    pub saida_ate: Option<NaiveDate>,
}

#[derive(Debug, Serialize)]
pub struct DisponibilidadeResponse {
    pub disponivel: bool,
    pub quantidade: usize,
    pub diarias: u32,
    pub inicio: NaiveDate,
    pub fim: NaiveDate,
    pub acomodacoes: Vec<clarituz_domain::queries::AcomodacaoDisponivel>,
}

#[derive(Debug, Serialize)]
pub struct CancelamentoResponse {
    pub reserva: clarituz_domain::entities::Reserva,
    pub reembolso: Option<clarituz_domain::entities::Reembolso>,
}

pub const TOLERANCIAS_VALIDAS: [i32; 6] = [0, 1, 2, 3, 7, 14];

#[derive(Debug, Deserialize)]
pub struct DiariasCalendarioQuery {
    pub inicio: NaiveDate,
    pub fim: NaiveDate,
    pub hospedes: i32,
    pub acomodacao_slug: Option<String>,
}

#[derive(Debug, Deserialize)]
pub struct BuscaHospedesInput {
    pub adults: i32,
    #[serde(default)]
    pub children: i32,
    #[serde(default)]
    pub infants: i32,
    #[serde(default)]
    pub pets: i32,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum StayPresetInput {
    Weekend,
    Week,
    Month,
}

#[derive(Debug, Deserialize)]
#[serde(tag = "mode", rename_all = "lowercase")]
pub enum BuscaDateInput {
    Dates {
        #[serde(rename = "checkIn")]
        check_in: NaiveDate,
        #[serde(rename = "checkOut")]
        check_out: NaiveDate,
        #[serde(rename = "toleranceDays")]
        tolerance_days: i32,
    },
    Flexible {
        #[serde(rename = "stayPreset")]
        stay_preset: StayPresetInput,
        months: Vec<String>,
    },
}

#[derive(Debug, Deserialize)]
pub struct BuscaPublicaInput {
    pub date: BuscaDateInput,
    pub guests: BuscaHospedesInput,
    #[serde(default)]
    pub acomodacao_slug: Option<String>,
}

/// Tarifa efetiva de uma noite, com data e valor exatos retornados pelo motor.
#[derive(Debug, Serialize)]
pub struct DiariaPublicaOut {
    pub data: NaiveDate,
    pub valor: Decimal,
}

#[derive(Debug, Serialize)]
pub struct BuscaAcomodacaoOut {
    pub id: i64,
    pub slug: String,
    pub nome: String,
    pub numero: i32,
    pub capacidade: i32,
    /// Diária média da estadia — exibição "R$ X/noite".
    pub valor: Decimal,
    /// Total exato da estadia — soma noite a noite com tarifa de
    /// período aplicada (fds, feriados, alta temporada).
    pub valor_total: Decimal,
    pub diarias: Vec<DiariaPublicaOut>,
}

#[derive(Debug, Serialize)]
pub struct BuscaAlternativaOut {
    pub inicio: NaiveDate,
    pub fim: NaiveDate,
    pub noites: u32,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub deslocamento: Option<i32>,
    pub acomodacoes: Vec<BuscaAcomodacaoOut>,
}

#[derive(Debug, Serialize)]
pub struct BuscaPublicaResponse {
    pub alternativas: Vec<BuscaAlternativaOut>,
    pub periodos: usize,
    pub com_disponibilidade: usize,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub aviso: Option<String>,
}

/// Oferta de upsell exibida no portal do hóspede — preço já calculado
/// no servidor; o checkout revalida tudo antes de cobrar.
#[derive(Debug, Clone, Serialize)]
pub struct OfertaUpsell {
    /// 'early_checkin' | 'late_checkout' | 'upgrade'
    pub oferta: &'static str,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub idacomodacao: Option<i64>,
    pub titulo: String,
    pub descricao: String,
    pub valor_centavos: i64,
}

/// Pedido de checkout de um extra — `oferta` + destino do upgrade.
#[derive(Debug, Deserialize)]
pub struct CheckoutExtraInput {
    pub oferta: String,
    #[serde(default)]
    pub idacomodacao: Option<i64>,
}

/// Oferta revalidada pronta para cobrar — sai só do servidor.
pub struct OfertaCheckout {
    pub idreserva: i64,
    pub oferta: &'static str,
    pub idacomodacao: Option<i64>,
    pub descricao: String,
    pub valor_centavos: i64,
}

#[cfg(test)]
mod tests {
    use super::*;

    /// Modo automático (recepção, tape chart): sem data/hora → "agora" em
    /// UTC, não o relógio UTC composto como São Paulo (drift de +3h).
    #[test]
    fn instante_automatico_eh_agora() {
        let t = CheckinRequest::default().instante();
        let drift = (t - Utc::now()).num_seconds().abs();
        assert!(drift < 10, "check-in automático divergiu {drift}s do agora");
    }

    #[test]
    fn antecipacao_conserva_o_valor_decimal_confirmado() {
        let req: CheckinRequest = serde_json::from_value(serde_json::json!({
            "antecipacao": {
                "entrada": "2026-12-09",
                "entrada_prevista": "2026-12-10",
                "saida_prevista": "2026-12-12",
                "idacomodacao": 80,
                "acrescimo": "350.05",
                "motivo": "Chegada adiantada"
            }
        }))
        .unwrap();
        let proposta = req.antecipacao.unwrap();
        assert_eq!(proposta.acrescimo, Decimal::new(35005, 2));
        assert_eq!(proposta.idacomodacao, 80);
    }

    /// Manual: data + hora locais da pousada convertem para UTC correto
    /// (America/Sao_Paulo é UTC−3 sem horário de verão desde 2019).
    #[test]
    fn instante_manual_converte_para_utc() {
        let req = CheckinRequest {
            data: NaiveDate::from_ymd_opt(2025, 6, 10),
            hora: NaiveTime::from_hms_opt(14, 30, 0),
            antecipacao: None,
        };
        assert_eq!(
            req.instante(),
            "2025-06-10T17:30:00Z".parse::<DateTime<Utc>>().unwrap()
        );
    }
}
