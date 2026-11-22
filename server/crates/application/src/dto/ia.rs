//! DTOs do AI Integration Hub — contratos de entrada das rotas `/ia/*`.
//! `provedor` chega como string e é parseado no serviço
//! (`ProvedorIntegracao::parse`) — o enum só implementa Serialize.

use clarituz_domain::entities::ia::IaMensagem;
use serde::Deserialize;

/// POST /ia/gerar — pedido de geração universal (admin-only).
#[derive(Debug, Deserialize)]
pub struct IaGerarInput {
    /// `openai` | `anthropic` | `xai`.
    pub provedor: String,
    /// Vazio = `modelo_padrao` da config da integração.
    #[serde(default)]
    pub modelo: String,
    #[serde(default)]
    pub instrucoes: Option<String>,
    pub mensagens: Vec<IaMensagem>,
    #[serde(default)]
    pub max_tokens: Option<u32>,
    #[serde(default)]
    pub temperatura: Option<f32>,
    /// Some → o par user/assistant é persistido nesta conversa (do
    /// próprio funcionário — validação de posse no serviço).
    #[serde(default)]
    pub idconversa: Option<i64>,
}

/// PATCH /ia/modelos/{id}/custo — precificação editada pelo admin.
#[derive(Debug, Deserialize)]
pub struct IaCustoInput {
    pub custo_entrada_usd_1m: Option<rust_decimal::Decimal>,
    pub custo_saida_usd_1m: Option<rust_decimal::Decimal>,
}

/// POST /ia/conversas — nova conversa do chat corporativo.
#[derive(Debug, Deserialize)]
pub struct IaConversaNova {
    pub provedor: String,
    #[serde(default)]
    pub modelo: String,
    #[serde(default)]
    pub titulo: String,
}
