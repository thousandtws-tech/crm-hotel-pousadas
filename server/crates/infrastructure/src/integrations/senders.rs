use std::time::Duration;

use async_trait::async_trait;
use base64::engine::general_purpose::URL_SAFE_NO_PAD;
use base64::Engine;
use clarituz_domain::enums::CanalEnvio;
use clarituz_domain::error::DomainError;
use clarituz_domain::ports::Emissor;
use reqwest::Client;

fn http() -> Client {
    Client::builder()
        .timeout(Duration::from_secs(15))
        .build()
        .unwrap_or_default()
}

fn erro_http(ctx: &str, e: &reqwest::Error) -> DomainError {
    tracing::warn!(contexto = ctx, erro = %e, "sender: falha de rede");
    DomainError::Infra
}

async fn erro_status(ctx: &str, r: reqwest::Response) -> DomainError {
    let status = r.status();
    let corpo: serde_json::Value = r.json().await.unwrap_or_default();
    tracing::warn!(contexto = ctx, %status, corpo = %corpo, "sender: resposta de erro");
    DomainError::regra("Operação recusada pelo provedor.")
}

pub struct ResendEmissor {
    http: Client,
    api_key: String,
    remetente: String,
    reply_to: Option<String>,
}

impl ResendEmissor {
    pub fn new(api_key: String, remetente: String) -> Self {
        Self {
            http: http(),
            api_key,
            remetente,
            reply_to: None,
        }
    }

    #[must_use]
    pub fn com_reply_to(mut self, reply_to: Option<String>) -> Self {
        self.reply_to = reply_to;
        self
    }

    /// `GET /domains` — leitura autenticada usada no teste de conexão
    /// e na listagem do card (status de verificação DNS por domínio).
    pub async fn listar_dominios(&self) -> Result<Vec<serde_json::Value>, DomainError> {
        let r = self
            .http
            .get("https://api.resend.com/domains")
            .bearer_auth(&self.api_key)
            .send()
            .await
            .map_err(|e| erro_http("resend.domains", &e))?;
        if !r.status().is_success() {
            return Err(erro_status("resend.domains", r).await);
        }
        let resp: serde_json::Value = r.json().await.map_err(|e| erro_http("resend.parse", &e))?;
        Ok(resp["data"].as_array().cloned().unwrap_or_default())
    }

    /// `POST /webhooks` — registra o endpoint de eventos na conta.
    /// Devolve `(id, signing_secret)` — o segredo `whsec_` vai pro
    /// cofre; só é retornado nesta criação.
    pub async fn criar_webhook(
        &self,
        endpoint: &str,
        eventos: &[&str],
    ) -> Result<(String, String), DomainError> {
        let r = self
            .http
            .post("https://api.resend.com/webhooks")
            .bearer_auth(&self.api_key)
            .json(&serde_json::json!({"endpoint": endpoint, "events": eventos}))
            .send()
            .await
            .map_err(|e| erro_http("resend.webhook.create", &e))?;
        if !r.status().is_success() {
            return Err(erro_status("resend.webhook.create", r).await);
        }
        let resp: serde_json::Value = r.json().await.map_err(|e| erro_http("resend.parse", &e))?;
        let id = resp["id"]
            .as_str()
            .ok_or_else(|| DomainError::regra("resend: webhook criado sem id"))?;
        let segredo = resp["signing_secret"]
            .as_str()
            .ok_or_else(|| DomainError::regra("resend: webhook criado sem signing_secret"))?;
        Ok((id.to_string(), segredo.to_string()))
    }
}

#[async_trait]
impl Emissor for ResendEmissor {
    fn canal(&self) -> CanalEnvio {
        CanalEnvio::Email
    }

    fn provedor(&self) -> &'static str {
        "resend"
    }

    async fn enviar(
        &self,
        destino: &str,
        _template: &str,
        payload: &serde_json::Value,
    ) -> Result<Option<String>, DomainError> {
        let mut corpo = serde_json::json!({
            "from": self.remetente,
            "to": [destino],
            "subject": payload["assunto"].as_str().unwrap_or("Pousada Espírito do Mar"),
            "html": payload["html"].as_str().unwrap_or(""),
        });
        if let Some(rt) = &self.reply_to {
            corpo["reply_to"] = serde_json::json!([rt]);
        }
        if let Some(texto) = payload["texto"].as_str() {
            corpo["text"] = serde_json::json!(texto);
        }
        // Anexos opcionais — `anexos: [{nome, conteudo_b64}]` (ex.: PDF
        // LGPD). Resend espera `attachments: [{filename, content}]`.
        if let Some(anexos) = payload["anexos"].as_array() {
            let atts: Vec<serde_json::Value> = anexos
                .iter()
                .filter_map(|a| {
                    let nome = a["nome"].as_str()?;
                    let conteudo = a["conteudo_b64"].as_str()?;
                    Some(serde_json::json!({"filename": nome, "content": conteudo}))
                })
                .collect();
            if !atts.is_empty() {
                corpo["attachments"] = serde_json::json!(atts);
            }
        }
        let r = self
            .http
            .post("https://api.resend.com/emails")
            .bearer_auth(&self.api_key)
            .json(&corpo)
            .send()
            .await
            .map_err(|e| erro_http("resend.send", &e))?;
        if !r.status().is_success() {
            return Err(erro_status("resend.send", r).await);
        }
        let resp: serde_json::Value = r.json().await.map_err(|e| erro_http("resend.parse", &e))?;
        Ok(resp["id"].as_str().map(str::to_string))
    }
}

pub struct MetaWaEmissor {
    http: Client,
    token: String,
    phone_id: String,
}

impl MetaWaEmissor {
    pub fn new(token: String, phone_id: String) -> Self {
        Self {
            http: http(),
            token,
            phone_id,
        }
    }
}

#[async_trait]
impl Emissor for MetaWaEmissor {
    fn canal(&self) -> CanalEnvio {
        CanalEnvio::Whatsapp
    }

    fn provedor(&self) -> &'static str {
        "meta"
    }

    async fn enviar(
        &self,
        destino: &str,
        template: &str,
        payload: &serde_json::Value,
    ) -> Result<Option<String>, DomainError> {
        let url = format!(
            "https://graph.facebook.com/v21.0/{}/messages",
            self.phone_id
        );
        let corpo = if payload["tipo"].as_str() == Some("template") {
            serde_json::json!({
                "messaging_product": "whatsapp",
                "to": destino,
                "type": "template",
                "template": {
                    "name": template,
                    "language": {"code": "pt_BR"},
                    "components": payload["components"].clone(),
                }
            })
        } else {
            serde_json::json!({
                "messaging_product": "whatsapp",
                "to": destino,
                "type": "text",
                "text": {"body": payload["texto"].as_str().unwrap_or(""), "preview_url": true}
            })
        };
        let r = self
            .http
            .post(&url)
            .bearer_auth(&self.token)
            .json(&corpo)
            .send()
            .await
            .map_err(|e| erro_http("wa.send", &e))?;
        if !r.status().is_success() {
            return Err(erro_status("wa.send", r).await);
        }
        let resp: serde_json::Value = r.json().await.map_err(|e| erro_http("wa.parse", &e))?;
        Ok(resp["messages"][0]["id"].as_str().map(str::to_string))
    }
}

pub struct VapidPushEmissor {
    http: Client,
    chave_privada_pem: String,
    pub publica_b64: String,
    contato: String,
}

impl VapidPushEmissor {
    pub fn new(chave_privada_pem: String, publica_b64: String, contato: String) -> Self {
        Self {
            http: http(),
            chave_privada_pem,
            publica_b64,
            contato,
        }
    }
}

#[async_trait]
impl Emissor for VapidPushEmissor {
    fn canal(&self) -> CanalEnvio {
        CanalEnvio::Push
    }

    fn provedor(&self) -> &'static str {
        "push"
    }

    async fn enviar(
        &self,
        destino: &str,
        _template: &str,
        _payload: &serde_json::Value,
    ) -> Result<Option<String>, DomainError> {
        let url = url::Url::parse(destino)
            .map_err(|_| DomainError::validacao("endpoint push invÃ¡lido"))?;
        let aud = format!("{}://{}", url.scheme(), url.host_str().unwrap_or_default());
        let exp = (chrono::Utc::now() + chrono::Duration::hours(12)).timestamp() as usize;
        let claims = serde_json::json!({"aud": aud, "exp": exp, "sub": self.contato});
        let key = jsonwebtoken::EncodingKey::from_ec_pem(self.chave_privada_pem.as_bytes())
            .map_err(|e| {
                tracing::error!(erro = %e, "vapid: chave PEM invÃ¡lida");
                DomainError::Infra
            })?;
        let mut header = jsonwebtoken::Header::new(jsonwebtoken::Algorithm::ES256);
        header.typ = Some("JWT".into());
        let jwt = jsonwebtoken::encode(&header, &claims, &key).map_err(|_| DomainError::Infra)?;
        let r = self
            .http
            .post(destino)
            .header(
                "Authorization",
                format!("vapid t={jwt}, k={}", self.publica_b64),
            )
            .header("TTL", "60")
            .send()
            .await
            .map_err(|e| erro_http("push.send", &e))?;
        if r.status() == reqwest::StatusCode::GONE || r.status() == reqwest::StatusCode::NOT_FOUND {
            return Err(DomainError::regra("subscription expirada"));
        }
        if !r.status().is_success() {
            return Err(erro_status("push.send", r).await);
        }
        Ok(None)
    }
}

pub fn endpoint_hash(endpoint: &str) -> String {
    use sha2::{Digest, Sha256};
    URL_SAFE_NO_PAD.encode(Sha256::digest(endpoint.as_bytes()))
}
