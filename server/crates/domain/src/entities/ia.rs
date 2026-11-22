//! AI Integration Hub — entidades do núcleo de inteligência artificial.
//!
//! Contratos universais (provedor-agnósticos) compartilhados por OpenAI,
//! Anthropic Claude e xAI Grok: o domínio nunca vê payload específico de
//! fornecedor — os adapters na infraestrutura fazem a tradução.

use serde::{Deserialize, Serialize};
use sqlx::FromRow;

use super::integracao::ProvedorIntegracao;

/// Provedores de IA gerenciados pelo hub — subconjunto de
/// `ProvedorIntegracao` com `as_str`/`parse` próprios pra CHECK do banco.
pub const PROVEDORES_IA: [ProvedorIntegracao; 3] = [
    ProvedorIntegracao::Openai,
    ProvedorIntegracao::Anthropic,
    ProvedorIntegracao::Xai,
];

/// Mensagem universal do contrato de chat — `tool_call` (JSON) carrega
/// chamadas de ferramenta quando a fase 2 ligar o runtime.
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct IaMensagem {
    /// `system` | `user` | `assistant` | `tool`.
    pub papel: String,
    pub conteudo: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub tool_call: Option<serde_json::Value>,
}

impl IaMensagem {
    pub fn usuario(conteudo: impl Into<String>) -> Self {
        Self {
            papel: "user".into(),
            conteudo: conteudo.into(),
            tool_call: None,
        }
    }
}

/// Pedido de geração — independente do provedor que vai executar.
#[derive(Debug, Clone)]
pub struct IaGeracaoInput {
    /// Modelo oficial do provedor (ex.: `gpt-4o`, `claude-sonnet-4-5`,
    /// `grok-4-fast`) — resolvido a partir do registry/config quando vazio.
    pub modelo: String,
    /// System prompt / instruções do agente — nunca sobrescrevido por
    /// conteúdo externo (prompt-injection guard mora nos adapters).
    pub instrucoes: Option<String>,
    pub mensagens: Vec<IaMensagem>,
    pub max_tokens: Option<u32>,
    pub temperatura: Option<f32>,
}

/// Resposta universal de geração — com contadores para telemetria/custo.
#[derive(Debug, Clone, Serialize)]
pub struct IaGeracao {
    pub provedor: String,
    pub modelo: String,
    pub texto: String,
    /// `response.id`/`message.id` do provedor — rastreabilidade.
    pub id_provedor: Option<String>,
    pub prompt_tokens: i64,
    pub completion_tokens: i64,
    pub latencia_ms: i64,
    pub finish_reason: Option<String>,
}

/// Modelo observado no provedor — entrada do Model Registry.
#[derive(Debug, Clone, Serialize)]
pub struct IaModeloInfo {
    /// Identificador oficial usado nas chamadas (`id` da API).
    pub id: String,
    /// Nome amigável quando o provedor expõe (`display_name`).
    pub nome: Option<String>,
    /// Epoch de criação quando o provedor informa.
    pub criado_epoch: Option<i64>,
}

/// Credenciais abertas do cofre — nunca vazam pra fora da borda.
#[derive(Debug, Clone)]
pub struct CredenciaisIa {
    pub idintegracao: i64,
    pub api_key: String,
    /// `config.modelo_padrao` — modelo preferido quando o caller não pede um.
    pub modelo_padrao: Option<String>,
    /// `config.base_url` — override corporativo/proxy; default = oficial.
    pub base_url: Option<String>,
}

// ---------------------------------------------------------------------------
// Model Registry / telemetria / conversas — linhas das tabelas 0079.
// ---------------------------------------------------------------------------

#[derive(Debug, Clone, FromRow, Serialize)]
pub struct IaModelo {
    pub id: i64,
    pub provedor: String,
    pub modelo: String,
    pub nome: Option<String>,
    pub capabilities: serde_json::Value,
    pub status: String,
    pub custo_entrada_usd_1m: Option<rust_decimal::Decimal>,
    pub custo_saida_usd_1m: Option<rust_decimal::Decimal>,
    pub primeiro_visto_em: chrono::DateTime<chrono::Utc>,
    pub ultimo_visto_em: chrono::DateTime<chrono::Utc>,
}

/// Registro de uso — gravado em toda tentativa (sucesso ou falha).
#[derive(Debug, Clone)]
pub struct IaUsoNovo {
    pub idfuncionario: Option<i64>,
    pub idconversa: Option<i64>,
    pub provedor: String,
    pub modelo: String,
    pub id_provedor: Option<String>,
    pub prompt_tokens: i32,
    pub completion_tokens: i32,
    pub latencia_ms: i32,
    pub custo_estimado_usd: Option<rust_decimal::Decimal>,
    pub sucesso: bool,
    pub erro: Option<String>,
}

/// Agregado do painel de consumo — por provedor na janela.
#[derive(Debug, Clone, Serialize)]
pub struct IaUsoResumo {
    pub provedor: String,
    pub geracoes: i64,
    pub sucesso: i64,
    pub falhas: i64,
    pub prompt_tokens: i64,
    pub completion_tokens: i64,
    pub custo_estimado_usd: Option<rust_decimal::Decimal>,
    pub latencia_media_ms: Option<i64>,
}

#[derive(Debug, Clone, FromRow, Serialize)]
pub struct IaConversa {
    pub id: i64,
    pub idfuncionario: i64,
    pub titulo: String,
    pub provedor: String,
    pub modelo: String,
    pub origem: String,
    pub ativa: bool,
    pub criado_em: chrono::DateTime<chrono::Utc>,
    pub atualizado_em: chrono::DateTime<chrono::Utc>,
}

#[derive(Debug, Clone, FromRow, Serialize)]
pub struct IaMensagemRow {
    pub id: i64,
    pub idconversa: i64,
    pub papel: String,
    pub conteudo: String,
    pub tool_call: Option<serde_json::Value>,
    pub tokens: Option<i32>,
    pub criado_em: chrono::DateTime<chrono::Utc>,
}
