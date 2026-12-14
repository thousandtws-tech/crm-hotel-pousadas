//! AI Integration Hub — adapters dos provedores de IA + gateway que
//! resolve credenciais no cofre (mesmo desenho do resolver de
//! comunicação: `api_key` nunca sai da borda, adapter cacheado por
//! (integração, versão)).
//!
//!   · OpenAI     — `GET /v1/models` + `POST /v1/responses` (Responses
//!                  API, a API vigente para novas implementações).
//!   · Anthropic  — `GET /v1/models` + `POST /v1/messages`
//!                  (`x-api-key` + `anthropic-version`).
//!   · xAI (Grok) — `GET /v1/models` + `POST /v1/chat/completions`
//!                  (formato OpenAI-compatible).
//!
//! Credenciais também podem vir do ambiente (`OPENAI_API_KEY`,
//! `ANTHROPIC_API_KEY`, `XAI_API_KEY`) como fallback quando não há
//! integração gerenciada — mesmo padrão do emissor legado Resend.

use std::collections::HashMap;
use std::sync::Arc;
use std::time::{Duration, Instant};

use async_trait::async_trait;
use reqwest::{header, Client};
use tokio::sync::RwLock;

use clarituz_domain::entities::ia::{
    CredenciaisIa, IaChamadaFerramenta, IaGeracao, IaGeracaoInput, IaModeloInfo, IaToolSpec,
    PROVEDORES_IA,
};
use clarituz_domain::entities::integracao::ProvedorIntegracao;
use clarituz_domain::entities::{AmbienteIntegracao, Integracao};
use clarituz_domain::error::DomainError;
use clarituz_domain::ports::{CredentialVault, IaGateway, IaProvedor, IntegracaoRepository};

use super::resolver::contexto_aad;

const TIMEOUT_LEITURA: Duration = Duration::from_secs(15);
const TIMEOUT_GERACAO: Duration = Duration::from_secs(120);

const OPENAI_BASE: &str = "https://api.openai.com";
const ANTHROPIC_BASE: &str = "https://api.anthropic.com";
const ANTHROPIC_VERSION: &str = "2023-06-01";
const XAI_BASE: &str = "https://api.x.ai";

fn http(timeout: Duration) -> Client {
    Client::builder()
        .timeout(timeout)
        .build()
        .unwrap_or_default()
}

/// Nome de fio exigido pelos provedores (`[a-zA-Z0-9_-]{1,64}`) — o
/// canônico `reservas.listar` viaja como `reservas_listar`.
fn nome_fio(nome: &str) -> String {
    nome.replace('.', "_")
}

/// Mapa fio→canônico das specs ofertadas — reverte o nome nas
/// `tool_calls` da resposta pro identificador interno do registry.
fn mapa_fio(ferramentas: &[IaToolSpec]) -> HashMap<String, String> {
    ferramentas
        .iter()
        .map(|t| (nome_fio(&t.nome), t.nome.clone()))
        .collect()
}

fn erro_http(ctx: &str, e: &reqwest::Error) -> DomainError {
    tracing::warn!(contexto = ctx, erro = %e, "ia: falha de rede");
    DomainError::Infra
}

/// Normaliza o erro do provedor: extrai a mensagem oficial do corpo —
/// sem expor segredos (a mensagem nunca carrega a key).
async fn erro_status(ctx: &str, r: reqwest::Response) -> DomainError {
    let status = r.status();
    let corpo: serde_json::Value = r.json().await.unwrap_or_default();
    let msg = corpo["error"]["message"]
        .as_str()
        .or_else(|| corpo["error"].as_str())
        .or_else(|| corpo["message"].as_str())
        .unwrap_or("erro do provedor")
        .to_string();
    tracing::warn!(contexto = ctx, %status, erro = %msg, "ia: resposta de erro");
    if status.as_u16() == 401 || status.as_u16() == 403 {
        DomainError::regra(format!("Credencial recusada pelo provedor ({status})."))
    } else if status.as_u16() == 429 {
        DomainError::regra("Limite de requisições do provedor atingido — tente em instantes.")
    } else {
        DomainError::regra(format!("Provedor recusou a chamada: {msg}"))
    }
}

// ---------------------------------------------------------------------------
// Adapters — um struct por provedor, todos implementando `IaProvedor`.
// ---------------------------------------------------------------------------

fn base_da(c: &CredenciaisIa, padrao: &str) -> String {
    c.base_url
        .as_deref()
        .map(|s| s.trim_end_matches('/'))
        .filter(|s| !s.is_empty())
        .unwrap_or(padrao)
        .to_string()
}

// -- OpenAI -----------------------------------------------------------------

pub struct OpenAiAdapter {
    leitura: Client,
    geracao: Client,
    api_key: String,
    base: String,
}

impl OpenAiAdapter {
    pub fn new(c: &CredenciaisIa) -> Self {
        Self {
            leitura: http(TIMEOUT_LEITURA),
            geracao: http(TIMEOUT_GERACAO),
            api_key: c.api_key.clone(),
            base: base_da(c, OPENAI_BASE),
        }
    }
}

#[async_trait]
impl IaProvedor for OpenAiAdapter {
    fn provedor(&self) -> ProvedorIntegracao {
        ProvedorIntegracao::Openai
    }

    async fn listar_modelos(&self) -> Result<Vec<IaModeloInfo>, DomainError> {
        let r = self
            .leitura
            .get(format!("{}/v1/models", self.base))
            .bearer_auth(&self.api_key)
            .send()
            .await
            .map_err(|e| erro_http("openai.models", &e))?;
        if !r.status().is_success() {
            return Err(erro_status("openai.models", r).await);
        }
        let resp: serde_json::Value = r.json().await.map_err(|e| erro_http("openai.parse", &e))?;
        Ok(resp["data"]
            .as_array()
            .into_iter()
            .flatten()
            .filter_map(|m| {
                Some(IaModeloInfo {
                    id: m["id"].as_str()?.to_string(),
                    nome: None,
                    criado_epoch: m["created"].as_i64(),
                })
            })
            .collect())
    }

    /// Responses API — `input` vira itens `{role, content: input_text}`;
    /// system prompt via `instructions`, nunca misturado ao conteúdo do
    /// usuário (separação contra prompt-injection por dados externos).
    /// Ferramentas: `tools` no formato function; `function_call` e
    /// `function_call_output` completam o ciclo de tool use.
    async fn gerar(&self, input: &IaGeracaoInput) -> Result<IaGeracao, DomainError> {
        let iniciar = Instant::now();
        let fio = mapa_fio(&input.ferramentas);
        let mut itens: Vec<serde_json::Value> = Vec::new();
        for m in &input.mensagens {
            if m.papel == "tool" {
                itens.push(serde_json::json!({
                    "type": "function_call_output",
                    "call_id": m.tool_call_id.clone().unwrap_or_default(),
                    "output": m.conteudo,
                }));
                continue;
            }
            if m.papel == "assistant" && !m.tool_calls.is_empty() {
                if !m.conteudo.is_empty() {
                    itens.push(serde_json::json!({
                        "role": "assistant",
                        "content": [{"type": "output_text", "text": m.conteudo}],
                    }));
                }
                for c in &m.tool_calls {
                    itens.push(serde_json::json!({
                        "type": "function_call",
                        "call_id": c.id,
                        "name": nome_fio(&c.nome),
                        "arguments": c.argumentos.to_string(),
                    }));
                }
                continue;
            }
            let tipo = if m.papel == "assistant" {
                "output_text"
            } else {
                "input_text"
            };
            itens.push(serde_json::json!({
                "role": m.papel,
                "content": [{"type": tipo, "text": m.conteudo}],
            }));
        }
        let mut corpo = serde_json::json!({
            "model": input.modelo,
            "input": itens,
            "store": false,
        });
        if !input.ferramentas.is_empty() {
            corpo["tools"] = serde_json::json!(input
                .ferramentas
                .iter()
                .map(|t| serde_json::json!({
                    "type": "function",
                    "name": nome_fio(&t.nome),
                    "description": t.descricao,
                    "parameters": t.schema,
                }))
                .collect::<Vec<_>>());
        }
        if let Some(sys) = &input.instrucoes {
            corpo["instructions"] = serde_json::json!(sys);
        }
        if let Some(mt) = input.max_tokens {
            corpo["max_output_tokens"] = serde_json::json!(mt);
        }
        if let Some(t) = input.temperatura {
            corpo["temperature"] = serde_json::json!(t);
        }
        let r = self
            .geracao
            .post(format!("{}/v1/responses", self.base))
            .bearer_auth(&self.api_key)
            .json(&corpo)
            .send()
            .await
            .map_err(|e| erro_http("openai.responses", &e))?;
        if !r.status().is_success() {
            return Err(erro_status("openai.responses", r).await);
        }
        let resp: serde_json::Value = r.json().await.map_err(|e| erro_http("openai.parse", &e))?;
        let mut calls: Vec<IaChamadaFerramenta> = Vec::new();
        for item in resp["output"].as_array().into_iter().flatten() {
            if item["type"].as_str() == Some("function_call") {
                let wire = item["name"].as_str().unwrap_or_default().to_string();
                calls.push(IaChamadaFerramenta {
                    id: item["call_id"]
                        .as_str()
                        .or_else(|| item["id"].as_str())
                        .unwrap_or_default()
                        .to_string(),
                    nome: fio.get(&wire).cloned().unwrap_or(wire),
                    argumentos: item["arguments"]
                        .as_str()
                        .and_then(|s| serde_json::from_str(s).ok())
                        .unwrap_or_else(|| serde_json::json!({})),
                });
            }
        }
        let texto = resp["output_text"]
            .as_str()
            .map(str::to_string)
            .or_else(|| {
                // fallback estrutural: concatena output_text dos itens
                let partes: Vec<&str> = resp["output"]
                    .as_array()
                    .into_iter()
                    .flatten()
                    .flat_map(|i| i["content"].as_array().into_iter().flatten())
                    .filter_map(|c| c["text"].as_str())
                    .collect();
                (!partes.is_empty()).then(|| partes.join(""))
            })
            .unwrap_or_default();
        Ok(IaGeracao {
            provedor: "openai".into(),
            modelo: input.modelo.clone(),
            texto,
            id_provedor: resp["id"].as_str().map(str::to_string),
            prompt_tokens: resp["usage"]["input_tokens"].as_i64().unwrap_or(0),
            completion_tokens: resp["usage"]["output_tokens"].as_i64().unwrap_or(0),
            latencia_ms: iniciar.elapsed().as_millis() as i64,
            finish_reason: resp["status"].as_str().map(str::to_string),
            tool_calls: calls,
        })
    }

    fn capabilities(&self) -> serde_json::Value {
        serde_json::json!({
            "chat": true, "streaming": false, "function_calling": true,
            "structured_outputs": true, "vision": true, "embeddings": true,
            "api": "responses",
        })
    }
}

// -- Anthropic Claude --------------------------------------------------------

pub struct AnthropicAdapter {
    leitura: Client,
    geracao: Client,
    api_key: String,
    base: String,
}

impl AnthropicAdapter {
    pub fn new(c: &CredenciaisIa) -> Self {
        Self {
            leitura: http(TIMEOUT_LEITURA),
            geracao: http(TIMEOUT_GERACAO),
            api_key: c.api_key.clone(),
            base: base_da(c, ANTHROPIC_BASE),
        }
    }

    fn autenticados(&self, req: reqwest::RequestBuilder) -> reqwest::RequestBuilder {
        req.header("x-api-key", &self.api_key)
            .header("anthropic-version", ANTHROPIC_VERSION)
    }
}

#[async_trait]
impl IaProvedor for AnthropicAdapter {
    fn provedor(&self) -> ProvedorIntegracao {
        ProvedorIntegracao::Anthropic
    }

    async fn listar_modelos(&self) -> Result<Vec<IaModeloInfo>, DomainError> {
        let r = self
            .autenticados(self.leitura.get(format!("{}/v1/models", self.base)))
            .send()
            .await
            .map_err(|e| erro_http("anthropic.models", &e))?;
        if !r.status().is_success() {
            return Err(erro_status("anthropic.models", r).await);
        }
        let resp: serde_json::Value = r
            .json()
            .await
            .map_err(|e| erro_http("anthropic.parse", &e))?;
        Ok(resp["data"]
            .as_array()
            .into_iter()
            .flatten()
            .filter_map(|m| {
                Some(IaModeloInfo {
                    id: m["id"].as_str()?.to_string(),
                    nome: m["display_name"].as_str().map(str::to_string),
                    criado_epoch: m["created_at"].as_str().and_then(|s| {
                        chrono::DateTime::parse_from_rfc3339(s)
                            .ok()
                            .map(|d| d.timestamp())
                    }),
                })
            })
            .collect())
    }

    /// Messages API — `system` no campo próprio; mensagens restringidas
    /// a user/assistant. Tool use: respostas trazem blocos `tool_use`;
    /// resultados voltam como `tool_result` dentro de mensagem `user`.
    async fn gerar(&self, input: &IaGeracaoInput) -> Result<IaGeracao, DomainError> {
        let iniciar = Instant::now();
        let fio = mapa_fio(&input.ferramentas);
        let mut sistema = input.instrucoes.clone();
        let mut mensagens: Vec<serde_json::Value> = Vec::new();
        for m in &input.mensagens {
            match m.papel.as_str() {
                "system" => {
                    if sistema.is_none() {
                        sistema = Some(m.conteudo.clone());
                    }
                }
                "assistant" => {
                    let mut conteudo: Vec<serde_json::Value> = Vec::new();
                    if !m.conteudo.is_empty() {
                        conteudo.push(serde_json::json!({"type": "text", "text": m.conteudo}));
                    }
                    for c in &m.tool_calls {
                        conteudo.push(serde_json::json!({
                            "type": "tool_use",
                            "id": c.id,
                            "name": nome_fio(&c.nome),
                            "input": c.argumentos,
                        }));
                    }
                    if !conteudo.is_empty() {
                        mensagens
                            .push(serde_json::json!({"role": "assistant", "content": conteudo}));
                    }
                }
                "tool" => {
                    mensagens.push(serde_json::json!({
                        "role": "user",
                        "content": [{
                            "type": "tool_result",
                            "tool_use_id": m.tool_call_id.clone().unwrap_or_default(),
                            "content": m.conteudo,
                        }],
                    }));
                }
                _ => mensagens.push(serde_json::json!({"role": "user", "content": m.conteudo})),
            }
        }
        if mensagens.is_empty() {
            return Err(DomainError::validacao(
                "anthropic: ao menos uma mensagem de usuário é obrigatória.",
            ));
        }
        let mut corpo = serde_json::json!({
            "model": input.modelo,
            "max_tokens": input.max_tokens.unwrap_or(1024),
            "messages": mensagens,
        });
        if !input.ferramentas.is_empty() {
            corpo["tools"] = serde_json::json!(input
                .ferramentas
                .iter()
                .map(|t| serde_json::json!({
                    "name": nome_fio(&t.nome),
                    "description": t.descricao,
                    "input_schema": t.schema,
                }))
                .collect::<Vec<_>>());
        }
        if let Some(sys) = sistema {
            corpo["system"] = serde_json::json!(sys);
        }
        if let Some(t) = input.temperatura {
            corpo["temperature"] = serde_json::json!(t);
        }
        let r = self
            .autenticados(
                self.geracao
                    .post(format!("{}/v1/messages", self.base))
                    .header(header::CONTENT_TYPE, "application/json"),
            )
            .json(&corpo)
            .send()
            .await
            .map_err(|e| erro_http("anthropic.messages", &e))?;
        if !r.status().is_success() {
            return Err(erro_status("anthropic.messages", r).await);
        }
        let resp: serde_json::Value = r
            .json()
            .await
            .map_err(|e| erro_http("anthropic.parse", &e))?;
        let mut texto = String::new();
        let mut calls: Vec<IaChamadaFerramenta> = Vec::new();
        for b in resp["content"].as_array().into_iter().flatten() {
            match b["type"].as_str() {
                Some("text") => {
                    if let Some(t) = b["text"].as_str() {
                        texto.push_str(t);
                    }
                }
                Some("tool_use") => {
                    let wire = b["name"].as_str().unwrap_or_default().to_string();
                    calls.push(IaChamadaFerramenta {
                        id: b["id"].as_str().unwrap_or_default().to_string(),
                        nome: fio.get(&wire).cloned().unwrap_or(wire),
                        argumentos: b["input"].clone(),
                    });
                }
                _ => {}
            }
        }
        Ok(IaGeracao {
            provedor: "anthropic".into(),
            modelo: input.modelo.clone(),
            texto,
            id_provedor: resp["id"].as_str().map(str::to_string),
            prompt_tokens: resp["usage"]["input_tokens"].as_i64().unwrap_or(0),
            completion_tokens: resp["usage"]["output_tokens"].as_i64().unwrap_or(0),
            latencia_ms: iniciar.elapsed().as_millis() as i64,
            finish_reason: resp["stop_reason"].as_str().map(str::to_string),
            tool_calls: calls,
        })
    }

    fn capabilities(&self) -> serde_json::Value {
        serde_json::json!({
            "chat": true, "streaming": false, "function_calling": true,
            "structured_outputs": false, "vision": true, "prompt_caching": true,
            "api": "messages",
        })
    }
}

// -- xAI Grok ----------------------------------------------------------------

pub struct XaiAdapter {
    provedor: ProvedorIntegracao,
    leitura: Client,
    geracao: Client,
    api_key: String,
    base: String,
}

impl XaiAdapter {
    pub fn new(c: &CredenciaisIa) -> Self {
        Self {
            provedor: ProvedorIntegracao::Xai,
            leitura: http(TIMEOUT_LEITURA),
            geracao: http(TIMEOUT_GERACAO),
            api_key: c.api_key.clone(),
            base: base_da(c, XAI_BASE),
        }
    }
    fn muse(c: &CredenciaisIa) -> Self {
        Self {
            provedor: ProvedorIntegracao::Muse,
            base: "https://api.meta.ai".into(),
            leitura: Self::cliente_muse(TIMEOUT_LEITURA),
            geracao: Self::cliente_muse(TIMEOUT_GERACAO),
            ..Self::new(c)
        }
    }

    fn cliente_muse(timeout: Duration) -> Client {
        Client::builder()
            .timeout(timeout)
            .https_only(true)
            .redirect(reqwest::redirect::Policy::none())
            .build()
            .expect("static Meta HTTP configuration")
    }

    async fn erro_resposta(&self, contexto: &str, r: reqwest::Response) -> DomainError {
        if self.provedor != ProvedorIntegracao::Muse {
            return erro_status(contexto, r).await;
        }
        let status = r.status();
        match status.as_u16() {
            401 | 403 => DomainError::regra(format!(
                "Chave da Meta recusada ou acesso indisponivel ({status})."
            )),
            429 => DomainError::regra(
                "Limite da Meta Model API atingido. Tente novamente em instantes.",
            ),
            _ => DomainError::regra(format!("A Meta Model API recusou a chamada ({status}).")),
        }
    }
}

#[async_trait]
impl IaProvedor for XaiAdapter {
    fn provedor(&self) -> ProvedorIntegracao {
        self.provedor
    }

    async fn listar_modelos(&self) -> Result<Vec<IaModeloInfo>, DomainError> {
        let r = self
            .leitura
            .get(format!("{}/v1/models", self.base))
            .bearer_auth(&self.api_key)
            .send()
            .await
            .map_err(|e| erro_http("xai.models", &e))?;
        if !r.status().is_success() {
            return Err(self.erro_resposta("ia.models", r).await);
        }
        let resp: serde_json::Value = r.json().await.map_err(|e| erro_http("xai.parse", &e))?;
        Ok(resp["data"]
            .as_array()
            .into_iter()
            .flatten()
            .filter_map(|m| {
                let id = m["id"].as_str()?;
                if self.provedor == ProvedorIntegracao::Muse
                    && !["muse-spark-", "muse-wonder-", "muse-ember-"]
                        .iter()
                        .any(|p| id.starts_with(p))
                {
                    return None;
                }
                Some(IaModeloInfo {
                    id: id.to_string(),
                    nome: None,
                    criado_epoch: m["created"].as_i64(),
                })
            })
            .collect())
    }

    /// Chat Completions — xAI é OpenAI-compatible (`api.x.ai/v1`):
    /// `tools` function + `tool_calls` na resposta + `role:"tool"` de
    /// volta — mesmo ciclo do Chat Completions clássico.
    async fn gerar(&self, input: &IaGeracaoInput) -> Result<IaGeracao, DomainError> {
        let iniciar = Instant::now();
        let fio = mapa_fio(&input.ferramentas);
        let mut mensagens: Vec<serde_json::Value> = Vec::new();
        if let Some(sys) = &input.instrucoes {
            mensagens.push(serde_json::json!({"role": "system", "content": sys}));
        }
        for m in &input.mensagens {
            match m.papel.as_str() {
                "tool" => mensagens.push(serde_json::json!({
                    "role": "tool",
                    "tool_call_id": m.tool_call_id.clone().unwrap_or_default(),
                    "content": m.conteudo,
                })),
                "assistant" if !m.tool_calls.is_empty() => {
                    mensagens.push(serde_json::json!({
                        "role": "assistant",
                        "content": if m.conteudo.is_empty() { None } else { Some(&m.conteudo) },
                        "tool_calls": m.tool_calls.iter().map(|c| serde_json::json!({
                            "id": c.id,
                            "type": "function",
                            "function": {
                                "name": nome_fio(&c.nome),
                                "arguments": c.argumentos.to_string(),
                            },
                        })).collect::<Vec<_>>(),
                    }));
                }
                "assistant" => {
                    mensagens.push(serde_json::json!({"role": "assistant", "content": m.conteudo}));
                }
                "system" => {
                    mensagens.push(serde_json::json!({"role": "system", "content": m.conteudo}));
                }
                _ => mensagens.push(serde_json::json!({"role": "user", "content": m.conteudo})),
            }
        }
        let mut corpo = serde_json::json!({
            "model": input.modelo,
            "messages": mensagens,
        });
        if !input.ferramentas.is_empty() {
            corpo["tools"] = serde_json::json!(input
                .ferramentas
                .iter()
                .map(|t| serde_json::json!({
                    "type": "function",
                    "function": {
                        "name": nome_fio(&t.nome),
                        "description": t.descricao,
                        "parameters": t.schema,
                    },
                }))
                .collect::<Vec<_>>());
        }
        if let Some(mt) = input.max_tokens {
            corpo[if self.provedor == ProvedorIntegracao::Muse {
                "max_completion_tokens"
            } else {
                "max_tokens"
            }] = serde_json::json!(mt);
        }
        if let Some(t) = input.temperatura {
            corpo["temperature"] = serde_json::json!(t);
        }
        let r = self
            .geracao
            .post(format!("{}/v1/chat/completions", self.base))
            .bearer_auth(&self.api_key)
            .json(&corpo)
            .send()
            .await
            .map_err(|e| erro_http("xai.chat", &e))?;
        if !r.status().is_success() {
            return Err(self.erro_resposta("ia.chat", r).await);
        }
        let resp: serde_json::Value = r.json().await.map_err(|e| erro_http("xai.parse", &e))?;
        let escolha = &resp["choices"][0];
        let texto = escolha["message"]["content"]
            .as_str()
            .unwrap_or_default()
            .to_string();
        let calls: Vec<IaChamadaFerramenta> = escolha["message"]["tool_calls"]
            .as_array()
            .into_iter()
            .flatten()
            .map(|tc| {
                let wire = tc["function"]["name"]
                    .as_str()
                    .unwrap_or_default()
                    .to_string();
                IaChamadaFerramenta {
                    id: tc["id"].as_str().unwrap_or_default().to_string(),
                    nome: fio.get(&wire).cloned().unwrap_or(wire),
                    argumentos: tc["function"]["arguments"]
                        .as_str()
                        .and_then(|s| serde_json::from_str(s).ok())
                        .unwrap_or_else(|| serde_json::json!({})),
                }
            })
            .collect();
        Ok(IaGeracao {
            provedor: self.provedor.as_str().into(),
            modelo: input.modelo.clone(),
            texto,
            id_provedor: resp["id"].as_str().map(str::to_string),
            prompt_tokens: resp["usage"]["prompt_tokens"].as_i64().unwrap_or(0),
            completion_tokens: resp["usage"]["completion_tokens"].as_i64().unwrap_or(0),
            latencia_ms: iniciar.elapsed().as_millis() as i64,
            finish_reason: escolha["finish_reason"].as_str().map(str::to_string),
            tool_calls: calls,
        })
    }

    fn capabilities(&self) -> serde_json::Value {
        serde_json::json!({
            "chat": true, "streaming": false, "function_calling": true,
            "structured_outputs": false, "vision": self.provedor != ProvedorIntegracao::Muse, "search": self.provedor != ProvedorIntegracao::Muse,
            "api": "chat_completions",
        })
    }
}

/// Constrói o adapter do provedor a partir das credenciais abertas.
fn adapter_da(c: &CredenciaisIa, provedor: ProvedorIntegracao) -> Arc<dyn IaProvedor> {
    match provedor {
        ProvedorIntegracao::Openai => Arc::new(OpenAiAdapter::new(c)),
        ProvedorIntegracao::Anthropic => Arc::new(AnthropicAdapter::new(c)),
        ProvedorIntegracao::Xai => Arc::new(XaiAdapter::new(c)),
        ProvedorIntegracao::Muse => Arc::new(XaiAdapter::muse(c)),
        _ => unreachable!("adapter IA para provedor não-IA"),
    }
}

// ---------------------------------------------------------------------------
// Gateway — resolve integração gerenciada → cofre → adapter (com cache),
// com fallback de ambiente quando não há integração persistida.
// ---------------------------------------------------------------------------

type CacheAdapter = (i64, i32, Arc<dyn IaProvedor>);

pub struct PgIaGateway {
    repo: Arc<dyn IntegracaoRepository>,
    vault: Arc<dyn CredentialVault>,
    /// `OPENAI_API_KEY` / `ANTHROPIC_API_KEY` / `XAI_API_KEY` do
    /// ambiente — fallback fora do cofre (modo "gerenciado pelo env").
    legados: HashMap<ProvedorIntegracao, String>,
    cache: RwLock<HashMap<ProvedorIntegracao, CacheAdapter>>,
}

impl PgIaGateway {
    pub fn new(repo: Arc<dyn IntegracaoRepository>, vault: Arc<dyn CredentialVault>) -> Self {
        let mut legados = HashMap::new();
        for (p, var) in [
            (ProvedorIntegracao::Openai, "OPENAI_API_KEY"),
            (ProvedorIntegracao::Anthropic, "ANTHROPIC_API_KEY"),
            (ProvedorIntegracao::Xai, "XAI_API_KEY"),
        ] {
            if let Ok(k) = std::env::var(var) {
                if !k.trim().is_empty() {
                    legados.insert(p, k);
                }
            }
        }
        Self {
            repo,
            vault,
            legados,
            cache: RwLock::new(HashMap::new()),
        }
    }

    async fn segredos_abertos(
        &self,
        integ: &Integracao,
    ) -> Result<HashMap<String, String>, DomainError> {
        let enc = self.repo.segredos_enc(integ.id).await?;
        let mut abertos = HashMap::new();
        for (campo, envelope) in enc {
            let v = self.vault.abrir(
                &contexto_aad(integ.provedor, integ.ambiente, &campo, integ.id),
                &envelope,
            )?;
            abertos.insert(campo, v);
        }
        Ok(abertos)
    }

    /// Resolve o adapter com ou sem o gate de `habilitado` — `false`
    /// serve para setup admin (testar/sincronizar antes de habilitar).
    async fn adapter_resolvido(
        &self,
        provedor: ProvedorIntegracao,
        exigir_habilitada: bool,
    ) -> Result<Option<Arc<dyn IaProvedor>>, DomainError> {
        let Some(c) = self.credenciais(provedor, exigir_habilitada).await? else {
            // Fallback de ambiente — mesma convenção dos emissores legados.
            return Ok(self.legados.get(&provedor).map(|key| {
                adapter_da(
                    &CredenciaisIa {
                        idintegracao: 0,
                        api_key: key.clone(),
                        modelo_padrao: None,
                        base_url: None,
                    },
                    provedor,
                )
            }));
        };
        let integ = self.repo.buscar_por_id(c.idintegracao).await?;
        if let Some(i) = &integ {
            let cache = self.cache.read().await;
            if let Some((id, v, ad)) = cache.get(&provedor) {
                if *id == i.id && *v == i.versao {
                    return Ok(Some(ad.clone()));
                }
            }
        }
        let ad = adapter_da(&c, provedor);
        if let Some(i) = integ {
            self.cache
                .write()
                .await
                .insert(provedor, (i.id, i.versao, ad.clone()));
        }
        Ok(Some(ad))
    }
}

#[async_trait]
impl IaGateway for PgIaGateway {
    async fn credenciais(
        &self,
        provedor: ProvedorIntegracao,
        exigir_habilitada: bool,
    ) -> Result<Option<CredenciaisIa>, DomainError> {
        if !PROVEDORES_IA.contains(&provedor) {
            return Ok(None);
        }
        let Some(integ) = self
            .repo
            .buscar(provedor, AmbienteIntegracao::Producao)
            .await?
        else {
            return Ok(None);
        };
        if exigir_habilitada && !integ.habilitado {
            return Ok(None);
        }
        let s = self.segredos_abertos(&integ).await?;
        let Some(key) = s.get("api_key") else {
            return Ok(None);
        };
        Ok(Some(CredenciaisIa {
            idintegracao: integ.id,
            api_key: key.clone(),
            modelo_padrao: integ.config["modelo_padrao"].as_str().map(str::to_string),
            base_url: integ.config["base_url"].as_str().map(str::to_string),
        }))
    }

    async fn provedor(
        &self,
        provedor: ProvedorIntegracao,
        exigir_habilitada: bool,
    ) -> Result<Option<Arc<dyn IaProvedor>>, DomainError> {
        self.adapter_resolvido(provedor, exigir_habilitada).await
    }

    async fn testar(&self, provedor: ProvedorIntegracao) -> Result<Option<String>, DomainError> {
        let Some(ad) = self.adapter_resolvido(provedor, false).await? else {
            return Ok(None);
        };
        let modelos = ad.listar_modelos().await?;
        if modelos.is_empty() {
            return Ok(Some("credencial válida — nenhum modelo listado".into()));
        }
        let destaque = modelos
            .iter()
            .map(|m| m.id.as_str())
            .take(2)
            .collect::<Vec<_>>()
            .join(", ");
        Ok(Some(format!("{} modelos — ex.: {destaque}", modelos.len())))
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn base_url_override_e_padrao() {
        let c = CredenciaisIa {
            idintegracao: 1,
            api_key: "k".into(),
            modelo_padrao: None,
            base_url: Some("https://proxy.corp/".into()),
        };
        assert_eq!(base_da(&c, OPENAI_BASE), "https://proxy.corp");
        let c2 = CredenciaisIa {
            base_url: None,
            ..c
        };
        assert_eq!(base_da(&c2, OPENAI_BASE), OPENAI_BASE);
    }
}

#[cfg(test)]
mod muse_contract {
    use super::*;
    use clarituz_domain::entities::IaMensagem;
    use tokio::io::{AsyncReadExt, AsyncWriteExt};

    #[tokio::test]
    async fn muse_usa_endpoint_oficial_e_contrato_chat() {
        let listener = tokio::net::TcpListener::bind("127.0.0.1:0").await.unwrap();
        let endpoint = format!("http://{}", listener.local_addr().unwrap());
        let c = CredenciaisIa {
            idintegracao: 1,
            api_key: "qa-muse-ficticia".into(),
            modelo_padrao: Some("muse-spark-1.3".into()),
            base_url: Some("https://extraneous.invalid".into()),
        };
        let mut a = XaiAdapter::muse(&c);
        assert_eq!(a.provedor(), ProvedorIntegracao::Muse);
        assert_eq!(a.base, "https://api.meta.ai");
        a.base = endpoint;
        a.leitura = http(Duration::from_secs(5));
        a.geracao = http(Duration::from_secs(5));

        let mock = tokio::spawn(async move {
            for i in 0..3 {
                let (mut s, _) = listener.accept().await.unwrap();
                let mut dados = Vec::new();
                let mut buf = [0u8; 2048];
                let (hdr, body) = loop {
                    let n = s.read(&mut buf).await.unwrap();
                    assert!(n > 0);
                    dados.extend_from_slice(&buf[..n]);
                    assert!(dados.len() < 30_000);
                    let Some(end) = dados.windows(4).position(|w| w == b"\r\n\r\n") else {
                        continue;
                    };
                    let hdr = String::from_utf8_lossy(&dados[..end]).to_string();
                    let size = hdr
                        .lines()
                        .filter_map(|l| l.split_once(':'))
                        .find(|(key, _)| key.eq_ignore_ascii_case("content-length"))
                        .map(|(_, v)| v.trim().parse::<usize>().unwrap())
                        .unwrap_or(0);
                    if dados.len() >= end + 4 + size {
                        break (hdr, dados[end + 4..end + 4 + size].to_vec());
                    }
                };
                assert!(hdr
                    .to_ascii_lowercase()
                    .contains("authorization: bearer qa-muse-ficticia"));
                let (status, json) = match i {
                    0 => {
                        assert!(hdr.starts_with("GET /v1/models "));
                        (
                            "200 OK",
                            r#"{"data":[{"id":"muse-spark-1.3"},{"id":"muse-ember-1.1"},{"id":"muse-image-1.0"}]}"#,
                        )
                    }
                    1 => {
                        assert!(hdr.starts_with("POST /v1/chat/completions "));
                        let b: serde_json::Value = serde_json::from_slice(&body).unwrap();
                        assert_eq!(b["model"], "muse-spark-1.3");
                        assert_eq!(b["messages"][0]["role"], "system");
                        assert_eq!(b["messages"][1]["content"], "Teste ficticio");
                        assert_eq!(b["max_completion_tokens"], 32);
                        assert!(b.get("max_tokens").is_none());
                        (
                            "200 OK",
                            r#"{"id":"fake-chat","choices":[{"message":{"content":"OK"},"finish_reason":"stop"}],"usage":{"prompt_tokens":11,"completion_tokens":3}}"#,
                        )
                    }
                    _ => (
                        "401 Unauthorized",
                        r#"{"error":{"message":"do-not-expose-provider-body"}}"#,
                    ),
                };
                let resp = format!("HTTP/1.1 {status}\r\nContent-Type: application/json\r\nContent-Length: {}\r\nConnection: close\r\n\r\n{json}",json.len());
                s.write_all(resp.as_bytes()).await.unwrap();
            }
        });
        let modelos = a.listar_modelos().await.unwrap();
        assert_eq!(
            modelos.iter().map(|m| m.id.as_str()).collect::<Vec<_>>(),
            ["muse-spark-1.3", "muse-ember-1.1"]
        );
        let out = a
            .gerar(&IaGeracaoInput {
                modelo: "muse-spark-1.3".into(),
                instrucoes: Some("Responda OK.".into()),
                mensagens: vec![IaMensagem::usuario("Teste ficticio")],
                ferramentas: vec![],
                max_tokens: Some(32),
                temperatura: None,
            })
            .await
            .unwrap();
        assert_eq!(
            (
                out.provedor.as_str(),
                out.texto.as_str(),
                out.prompt_tokens,
                out.completion_tokens
            ),
            ("muse", "OK", 11, 3)
        );
        let erro = a.listar_modelos().await.unwrap_err().to_string();
        assert!(erro.contains("401"));
        assert!(!erro.contains("do-not-expose-provider-body"));
        mock.await.unwrap();
    }
}
