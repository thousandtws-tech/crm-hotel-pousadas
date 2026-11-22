use serde::{Deserialize, Serialize};

#[derive(Debug, Deserialize)]
pub struct CheckoutPublicoInput {
    /// Token público retornado na criação da reserva.
    pub token: uuid::Uuid,
    /// 'integral' | 'sinal' | 'saldo' — o valor é recalculado no servidor.
    pub tipo: clarituz_domain::enums::TipoPagamento,
}

#[derive(Debug, Serialize)]
pub struct CheckoutPublicoOutput {
    /// URL hospedada Stripe para onde o hóspede é redirecionado.
    pub checkout_url: String,
    pub valor_centavos: i64,
    pub expira_em: chrono::DateTime<chrono::Utc>,
    pub idpagamento: i64,
}

#[derive(Debug, Serialize)]
pub struct PagamentoResumoPublico {
    pub tipo: clarituz_domain::enums::TipoPagamento,
    pub status: clarituz_domain::enums::StatusPagamento,
    pub valor_centavos: i64,
    pub metodo: Option<String>,
}

#[derive(Debug, Serialize)]
pub struct StatusPublicoOutput {
    pub status_reserva: clarituz_domain::enums::StatusReserva,
    /// True quando ao menos um pagamento está confirmado — leitura apenas;
    /// a confirmação de fato depende do webhook.
    pub confirmada: bool,
    /// Resumo da estadia para a página de pagamento por link — o token
    /// opaco já é o segredo; expõe só o necessário para o hóspede conferir.
    pub hospede: String,
    pub acomodacao: String,
    pub entrada: chrono::NaiveDate,
    pub saida: chrono::NaiveDate,
    /// Total da estadia (consumo.valor_estadia) — 0 quando não precificável.
    pub valor_total_centavos: i64,
    /// Soma dos pagamentos já confirmados — integral/sinal/extras a estadia.
    pub pago_centavos: i64,
    /// Percentual de sinal configurado — a UI deriva a opção "sinal X%".
    pub sinal_percentual: u32,
    /// Hold da reserva online — NULL nas reservas da recepção (sem prazo).
    pub expira_em: Option<chrono::DateTime<chrono::Utc>>,
    pub pagamentos: Vec<PagamentoResumoPublico>,
}

#[derive(Debug, Deserialize)]
pub struct ReembolsarPagamentoInput {
    /// Centavos — igual ao pago = reembolso integral.
    pub valor_centavos: i64,
    pub motivo: Option<String>,
}

#[derive(Debug, Serialize)]
pub struct ReembolsoOutput {
    pub id: i64,
    pub refund_id: Option<String>,
    pub status: String,
}

/// Resultado do "sincronizar status" do financeiro — pagamentos
/// consultados no provedor vs. os que mudaram de status.
#[derive(Debug, Default, Serialize)]
pub struct SyncPendentesOutput {
    pub consultados: u32,
    pub atualizados: u32,
}
