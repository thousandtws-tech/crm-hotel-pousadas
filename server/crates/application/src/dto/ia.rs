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

// ---------------------------------------------------------------------------
// Agent Runtime — fase 2.
// ---------------------------------------------------------------------------

/// POST/PATCH `/ia/agentes` — o admin define o agente; o modelo nunca
/// edita suas próprias permissões/ferramentas.
#[derive(Debug, Deserialize)]
pub struct IaAgenteInput {
    pub nome: String,
    #[serde(default)]
    pub descricao: String,
    #[serde(default)]
    pub objetivo: String,
    /// `openai` | `anthropic` | `xai`.
    pub provedor: String,
    /// Vazio = `modelo_padrao` da integração do provedor.
    #[serde(default)]
    pub modelo: String,
    #[serde(default)]
    pub instrucoes: String,
    /// Allowlist de ferramentas (nomes do Tool Registry).
    #[serde(default)]
    pub ferramentas: Vec<String>,
    /// `{"max_passos":12,"max_tokens":8000,"custo_max_usd":0.5}`.
    #[serde(default)]
    pub limites: serde_json::Value,
    /// `nunca` | `leitura_livre` | `sempre`.
    #[serde(default = "politica_default")]
    pub politica_aprovacao: String,
    #[serde(default = "sim")]
    pub ativo: bool,
}

fn politica_default() -> String {
    "leitura_livre".into()
}
fn sim() -> bool {
    true
}

/// POST `/ia/agentes/{id}/executar` — mensagem do funcionário ao agente.
#[derive(Debug, Deserialize)]
pub struct IaExecutarInput {
    pub mensagem: String,
    /// Conversa existente do funcionário — vazio abre uma nova (`agente`).
    #[serde(default)]
    pub idconversa: Option<i64>,
}

/// Resposta do runtime — execução + tool calls auditáveis + aprovação
/// pendente (quando o loop pausou na central).
#[derive(Debug, serde::Serialize)]
pub struct IaExecucaoView {
    pub execucao: clarituz_domain::entities::ia::IaExecucao,
    pub tool_calls: Vec<clarituz_domain::entities::ia::IaToolCallRow>,
    pub aprovacao_pendente: Option<i64>,
}

/// POST `/ia/aprovacoes/{id}/decidir` — decisão do operador.
#[derive(Debug, Deserialize)]
pub struct IaDecisaoInput {
    pub aprovar: bool,
    #[serde(default)]
    pub motivo: Option<String>,
}

/// POST/PATCH `/ia/automacoes` — agente + gatilho (`intervalo`|
/// `diaria`|`manual`) + instrução enviada a cada disparo.
#[derive(Debug, Deserialize)]
pub struct IaAutomacaoInput {
    pub nome: String,
    #[serde(default)]
    pub descricao: String,
    pub idagente: i64,
    #[serde(default = "gatilho_default")]
    pub gatilho: String,
    /// `{"intervalo_min":60}` | `{"hora":"07:00"}` | `{}`.
    #[serde(default)]
    pub config: serde_json::Value,
    #[serde(default)]
    pub instrucao: String,
    #[serde(default = "sim")]
    pub notificar: bool,
    #[serde(default)]
    pub ativo: bool,
}

fn gatilho_default() -> String {
    "manual".into()
}

/// POST/PATCH `/ia/conhecimento` — documento da base (FTS em português).
#[derive(Debug, Deserialize)]
pub struct IaDocumentoInput {
    pub titulo: String,
    #[serde(default)]
    pub conteudo: String,
    #[serde(default)]
    pub origem: Option<String>,
    #[serde(default = "sim")]
    pub ativo: bool,
}

/// Evento de progresso da execução — cada um vira um frame `data:` da
/// rota SSE (`/ia/agentes/{id}/executar_stream`).
#[derive(Debug, Clone, serde::Serialize)]
#[serde(tag = "tipo", rename_all = "snake_case")]
pub enum IaEvento {
    /// Uma volta do loop começou — modelo gerando.
    Gerando,
    /// Ferramenta despachada pro backend.
    ToolInicio { nome: String },
    /// Ferramenta concluída (executada ou falhou).
    ToolFim { nome: String, status: String },
    /// Execução fechou — `view` é o IaExecucaoView serializado.
    Final { view: serde_json::Value },
    /// Falha fatal no loop (provedor, limite interno).
    Erro { erro: String },
}
