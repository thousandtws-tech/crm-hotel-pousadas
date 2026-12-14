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
pub const PROVEDORES_IA: [ProvedorIntegracao; 4] = [
    ProvedorIntegracao::Openai,
    ProvedorIntegracao::Anthropic,
    ProvedorIntegracao::Xai,
    ProvedorIntegracao::Muse,
];

/// Chamada de ferramenta pedida pelo modelo — `id` é o identificador do
/// provedor (`call_id`/`tool_use.id`) e correlaciona a resposta `tool`.
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct IaChamadaFerramenta {
    pub id: String,
    /// Nome canônico interno (`reservas.listar`) — os adapters fazem a
    /// tradução para o nome de fio exigido pelo provedor (`[a-zA-Z0-9_-]`).
    pub nome: String,
    pub argumentos: serde_json::Value,
}

/// Mensagem universal do contrato de chat — `tool_call` (JSON) carrega
/// o snapshot persistido; `tool_calls`/`tool_call_id`/`ferramenta` são
/// os campos estruturados que dirigem o loop do runtime (fase 2).
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct IaMensagem {
    /// `system` | `user` | `assistant` | `tool`.
    pub papel: String,
    pub conteudo: String,
    /// `assistant` pedindo ferramentas — um item por chamada.
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub tool_calls: Vec<IaChamadaFerramenta>,
    /// `tool`: call respondida por este resultado.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub tool_call_id: Option<String>,
    /// `tool`: nome da ferramenta que produziu o conteúdo.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub ferramenta: Option<String>,
    /// Snapshot JSONB persistido em `ai_mensagem.tool_call` (compat).
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub tool_call: Option<serde_json::Value>,
}

impl IaMensagem {
    pub fn usuario(conteudo: impl Into<String>) -> Self {
        Self {
            papel: "user".into(),
            conteudo: conteudo.into(),
            tool_calls: vec![],
            tool_call_id: None,
            ferramenta: None,
            tool_call: None,
        }
    }

    /// `assistant` com chamadas de ferramenta (texto pode vir vazio).
    pub fn assistente_tools(conteudo: impl Into<String>, calls: Vec<IaChamadaFerramenta>) -> Self {
        Self {
            papel: "assistant".into(),
            conteudo: conteudo.into(),
            tool_calls: calls,
            tool_call_id: None,
            ferramenta: None,
            tool_call: None,
        }
    }

    /// Resultado de ferramenta — `conteudo` é o JSON serializado.
    pub fn ferramenta_resultado(call: &IaChamadaFerramenta, conteudo: impl Into<String>) -> Self {
        Self {
            papel: "tool".into(),
            conteudo: conteudo.into(),
            tool_calls: vec![],
            tool_call_id: Some(call.id.clone()),
            ferramenta: Some(call.nome.clone()),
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
    /// Ferramentas ofertadas ao modelo nesta chamada — o adapter traduz
    /// `IaToolSpec` para o formato de `tools` de cada provedor.
    pub ferramentas: Vec<IaToolSpec>,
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
    /// Chamadas de ferramenta pedidas na resposta — vazio = resposta final.
    #[serde(default)]
    pub tool_calls: Vec<IaChamadaFerramenta>,
}

/// Ferramenta ofertada ao modelo — `schema` é o JSON Schema dos
/// argumentos que o backend valida antes de executar.
#[derive(Debug, Clone, Serialize)]
pub struct IaToolSpec {
    /// Nome canônico interno (`reservas.listar`).
    pub nome: String,
    pub descricao: String,
    pub schema: serde_json::Value,
}

/// Classificação de risco da ferramenta — dirigem a política de
/// aprovação do agente (`ai_tool_call.risco` segue o mesmo vocabulário).
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[serde(rename_all = "snake_case")]
pub enum IaRisco {
    ReadOnly,
    LowRiskWrite,
    SensitiveWrite,
    Financial,
    Destructive,
    ExternalCommunication,
}

impl IaRisco {
    pub fn as_str(self) -> &'static str {
        match self {
            Self::ReadOnly => "read_only",
            Self::LowRiskWrite => "low_risk_write",
            Self::SensitiveWrite => "sensitive_write",
            Self::Financial => "financial",
            Self::Destructive => "destructive",
            Self::ExternalCommunication => "external_communication",
        }
    }

    /// Piso duro: estas categorias nunca executam sem aprovação humana,
    /// mesmo com `politica_aprovacao = 'nunca'` — a guarda não depende
    /// da configuração do agente.
    pub fn exige_aprovacao_absoluta(self) -> bool {
        matches!(
            self,
            Self::SensitiveWrite
                | Self::Financial
                | Self::Destructive
                | Self::ExternalCommunication
        )
    }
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

// ---------------------------------------------------------------------------
// Agent Runtime — linhas de `ai_agente` / `ai_execucao` / `ai_tool_call` /
// `ai_aprovacao` (migration 0079, ativadas na fase 2).
// ---------------------------------------------------------------------------

/// Agente — instruções versionadas + allowlist de ferramentas + limites.
/// `modelo` vazio = usa `modelo_padrao` da integração do provedor.
#[derive(Debug, Clone, FromRow, Serialize)]
pub struct IaAgente {
    pub id: i64,
    pub nome: String,
    pub descricao: String,
    pub objetivo: String,
    pub provedor: String,
    pub modelo: String,
    pub instrucoes: String,
    /// Allowlist de nomes de ferramenta — o agente nunca expande sozinho.
    pub ferramentas: serde_json::Value,
    /// `{"max_passos":12,"max_tokens":8000,"custo_max_usd":0.50}`.
    pub limites: serde_json::Value,
    /// `nunca` | `leitura_livre` | `sempre` — ver `IaRisco`.
    pub politica_aprovacao: String,
    pub ativo: bool,
    pub versao: i32,
    pub criado_em: chrono::DateTime<chrono::Utc>,
    pub atualizado_em: chrono::DateTime<chrono::Utc>,
}

impl IaAgente {
    /// Allowlist normalizada — JSON inválido vira conjunto vazio (fail-safe:
    /// sem ferramentas em vez de acesso irrestrito).
    pub fn allowlist(&self) -> Vec<String> {
        self.ferramentas
            .as_array()
            .into_iter()
            .flatten()
            .filter_map(|v| v.as_str().map(str::to_string))
            .collect()
    }

    pub fn limites(&self) -> IaLimites {
        serde_json::from_value(self.limites.clone()).unwrap_or_default()
    }

    /// Decide se a chamada exige aprovação — combina a política do
    /// agente com o piso duro do risco (`exige_aprovacao_absoluta`).
    pub fn exige_aprovacao(&self, risco: IaRisco) -> bool {
        if risco.exige_aprovacao_absoluta() {
            return true;
        }
        match self.politica_aprovacao.as_str() {
            "sempre" => true,
            "leitura_livre" => risco != IaRisco::ReadOnly,
            _ => false, // "nunca" — só o piso duro ainda aprova
        }
    }
}

/// Limites do runtime por execução — o loop para no primeiro atingido.
#[derive(Debug, Clone, Deserialize)]
pub struct IaLimites {
    #[serde(default = "default_max_passos")]
    pub max_passos: i64,
    #[serde(default = "default_max_tokens")]
    pub max_tokens: i64,
    #[serde(default)]
    pub custo_max_usd: Option<rust_decimal::Decimal>,
}

fn default_max_passos() -> i64 {
    12
}
fn default_max_tokens() -> i64 {
    8000
}

impl Default for IaLimites {
    fn default() -> Self {
        Self {
            max_passos: default_max_passos(),
            max_tokens: default_max_tokens(),
            custo_max_usd: None,
        }
    }
}

/// Execução — uma "conversa↔ações" auditável do agente.
#[derive(Debug, Clone, FromRow, Serialize)]
pub struct IaExecucao {
    pub id: i64,
    pub idagente: i64,
    pub idconversa: Option<i64>,
    pub disparado_por: Option<i64>,
    /// Automação que disparou (NULL em execução manual do chat).
    pub idautomacao: Option<i64>,
    /// `em_andamento` | `aguardando_aprovacao` | `concluida` | `falhou` |
    /// `cancelada` | `limite_atingido`.
    pub status: String,
    pub entrada: String,
    pub saida: Option<String>,
    pub passos: i32,
    pub prompt_tokens: i32,
    pub completion_tokens: i32,
    pub custo_estimado_usd: rust_decimal::Decimal,
    pub erro: Option<String>,
    pub criado_em: chrono::DateTime<chrono::Utc>,
    pub concluido_em: Option<chrono::DateTime<chrono::Utc>>,
}

/// Tool call — proposta/resultado de cada ferramenta, com risco.
#[derive(Debug, Clone, FromRow, Serialize)]
pub struct IaToolCallRow {
    pub id: i64,
    pub idexecucao: i64,
    pub ferramenta: String,
    pub argumentos: serde_json::Value,
    pub resultado: Option<serde_json::Value>,
    /// `proposta` | `aprovada` | `executada` | `recusada` | `falhou`.
    pub status: String,
    pub risco: String,
    pub erro: Option<String>,
    pub criado_em: chrono::DateTime<chrono::Utc>,
    pub executada_em: Option<chrono::DateTime<chrono::Utc>>,
}

/// Aprovação pendente — visão enriquecida pro painel (join tool_call +
/// execução + agente): o aprovador vê a ação exata e os argumentos.
#[derive(Debug, Clone, FromRow, Serialize)]
pub struct IaAprovacaoView {
    pub id: i64,
    pub id_tool_call: i64,
    pub status: String,
    pub decidida_por: Option<i64>,
    pub decisao_em: Option<chrono::DateTime<chrono::Utc>>,
    pub motivo: Option<String>,
    pub expira_em: chrono::DateTime<chrono::Utc>,
    pub criado_em: chrono::DateTime<chrono::Utc>,
    pub ferramenta: String,
    pub argumentos: serde_json::Value,
    pub risco: String,
    pub idexecucao: i64,
    pub agente: String,
}

/// Automação — agente amarrado a um gatilho; roda o mesmo loop do
/// runtime (tools, limites e aprovações idem). `hora` do gatilho
/// diário é horário de Brasília (UTC-3 fixo — Brasil sem DST desde 2019).
#[derive(Debug, Clone, FromRow, Serialize)]
pub struct IaAutomacao {
    pub id: i64,
    pub nome: String,
    pub descricao: String,
    pub idagente: i64,
    /// `intervalo` | `diaria` | `manual`.
    pub gatilho: String,
    /// `{"intervalo_min":60}` | `{"hora":"07:00"}` | `{}`.
    pub config: serde_json::Value,
    /// Entrada enviada ao agente a cada disparo.
    pub instrucao: String,
    /// Publica aviso no sino da equipe ao terminar cada execução.
    pub notificar: bool,
    pub ativo: bool,
    pub proxima_execucao_em: Option<chrono::DateTime<chrono::Utc>>,
    pub ultima_execucao_em: Option<chrono::DateTime<chrono::Utc>>,
    pub ultimo_status: Option<String>,
    pub criado_por: Option<i64>,
    pub criado_em: chrono::DateTime<chrono::Utc>,
    pub atualizado_em: chrono::DateTime<chrono::Utc>,
}

/// Documento da base de conhecimento — indexado por FTS em português
/// (coluna gerada `busca` no Postgres; nunca serializada pro cliente).
#[derive(Debug, Clone, FromRow, Serialize)]
pub struct IaDocumento {
    pub id: i64,
    pub titulo: String,
    /// `manual` | `upload`.
    pub origem: String,
    pub conteudo: String,
    pub ativo: bool,
    pub criado_por: Option<i64>,
    pub criado_em: chrono::DateTime<chrono::Utc>,
    pub atualizado_em: chrono::DateTime<chrono::Utc>,
}

/// Hit de busca FTS — documento + trecho rankeado pro contexto do modelo.
#[derive(Debug, Clone, FromRow, Serialize)]
pub struct IaDocumentoHit {
    pub id: i64,
    pub titulo: String,
    pub trecho: String,
    pub rank: f32,
}
