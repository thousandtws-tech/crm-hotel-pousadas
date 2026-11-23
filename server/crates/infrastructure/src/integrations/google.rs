//! Google Identity Core — endpoints oficiais fixos (sem URL arbitrária
//! = sem SSRF): `oauth2.googleapis.com/token`, `…/revoke` e
//! `openidconnect.googleapis.com/v1/userinfo`.
//!
//! Client secret + access/refresh tokens trafegam apenas para hosts
//! `*.googleapis.com` — client sem redirect, timeout curto, e os erros
//! nunca carregam o corpo da resposta (pode conter eco do secret).

use std::sync::OnceLock;
use std::time::Duration;

use async_trait::async_trait;
use reqwest::Client;
use serde::Deserialize;

use clarituz_domain::error::DomainError;
use clarituz_domain::ports::{GoogleApi, GoogleAuth, GoogleConta, GoogleTokens};

const TOKEN_URL: &str = "https://oauth2.googleapis.com/token";
const REVOKE_URL: &str = "https://oauth2.googleapis.com/revoke";
const USERINFO_URL: &str = "https://openidconnect.googleapis.com/v1/userinfo";
const TIMEOUT_S: u64 = 15;

pub struct GoogleAuthClient;

impl GoogleAuthClient {
    pub fn new() -> Self {
        Self
    }
}

impl Default for GoogleAuthClient {
    fn default() -> Self {
        Self::new()
    }
}

fn http() -> Client {
    static CLI: OnceLock<Client> = OnceLock::new();
    CLI.get_or_init(|| {
        Client::builder()
            .timeout(Duration::from_secs(TIMEOUT_S))
            // Credenciais não atravessam redirect — nunca saem do host.
            .redirect(reqwest::redirect::Policy::none())
            .build()
            .unwrap_or_else(|_| Client::new())
    })
    .clone()
}

#[derive(Deserialize)]
struct TokenResp {
    access_token: String,
    refresh_token: Option<String>,
    #[serde(default)]
    expires_in: i64,
    #[serde(default)]
    scope: String,
    /// Presente em falhas: `{ "error": "invalid_grant", … }`.
    error: Option<String>,
    error_description: Option<String>,
}

async fn token_request(ctx: &str, form: &[(&str, &str)]) -> Result<GoogleTokens, DomainError> {
    let resp = http()
        .post(TOKEN_URL)
        .form(form)
        .send()
        .await
        .map_err(|e| {
            tracing::warn!(ctx, %e, "google oauth: falha de transporte");
            DomainError::Infra
        })?;
    let status = resp.status();
    let body = resp.json::<TokenResp>().await.map_err(|e| {
        tracing::warn!(ctx, %e, "google oauth: resposta ilegível");
        DomainError::Infra
    })?;
    if !status.is_success() || body.access_token.is_empty() {
        // `invalid_grant` (refresh revogado/expirado) ≠ infra: reconexão.
        let codigo = body.error.as_deref().unwrap_or("http_error");
        tracing::warn!(ctx, %status, erro = codigo, "google oauth: token negado");
        return Err(match codigo {
            "invalid_grant" => DomainError::regra(match body.error_description.as_deref() {
                Some(d) => format!("Google recusou o token ({d}). Reconecte a conta."),
                None => "Google recusou o token. Reconecte a conta.".into(),
            }),
            _ => DomainError::Infra,
        });
    }
    Ok(GoogleTokens {
        access_token: body.access_token,
        refresh_token: body.refresh_token,
        expires_in: body.expires_in.max(0),
        scope: body.scope,
    })
}

#[async_trait]
impl GoogleAuth for GoogleAuthClient {
    async fn trocar_codigo(
        &self,
        client_id: &str,
        client_secret: &str,
        code: &str,
        redirect_uri: &str,
    ) -> Result<GoogleTokens, DomainError> {
        token_request(
            "trocar_codigo",
            &[
                ("client_id", client_id),
                ("client_secret", client_secret),
                ("code", code),
                ("redirect_uri", redirect_uri),
                ("grant_type", "authorization_code"),
            ],
        )
        .await
    }

    async fn renovar(
        &self,
        client_id: &str,
        client_secret: &str,
        refresh_token: &str,
    ) -> Result<GoogleTokens, DomainError> {
        token_request(
            "renovar",
            &[
                ("client_id", client_id),
                ("client_secret", client_secret),
                ("refresh_token", refresh_token),
                ("grant_type", "refresh_token"),
            ],
        )
        .await
    }

    async fn userinfo(&self, access_token: &str) -> Result<GoogleConta, DomainError> {
        #[derive(Deserialize)]
        struct Info {
            #[serde(default)]
            email: String,
            #[serde(default)]
            name: String,
        }
        let resp = http()
            .get(USERINFO_URL)
            .bearer_auth(access_token)
            .send()
            .await
            .map_err(|e| {
                tracing::warn!(%e, "google userinfo: falha de transporte");
                DomainError::Infra
            })?;
        if !resp.status().is_success() {
            tracing::warn!(status = %resp.status(), "google userinfo: status inesperado");
            return Err(DomainError::Infra);
        }
        let i = resp.json::<Info>().await.map_err(|e| {
            tracing::warn!(%e, "google userinfo: resposta ilegível");
            DomainError::Infra
        })?;
        Ok(GoogleConta {
            email: i.email,
            nome: i.name,
        })
    }

    async fn revogar(&self, token: &str) -> Result<(), DomainError> {
        let resp = http()
            .post(REVOKE_URL)
            .form(&[("token", token)])
            .send()
            .await
            .map_err(|e| {
                tracing::warn!(%e, "google revoke: falha de transporte");
                DomainError::Infra
            })?;
        // 200 = revogado; 400 invalid_token = já inválido (ok idempotente).
        if !resp.status().is_success() && resp.status().as_u16() != 400 {
            tracing::warn!(status = %resp.status(), "google revoke: status inesperado");
            return Err(DomainError::Infra);
        }
        Ok(())
    }
}

// ---------------------------------------------------------------------------
// GoogleApi — chamadas autenticadas às APIs de dados. Host travado em
// *.googleapis.com: uma URL fora da allowlist é rejeitada antes de montar
// a requisição (SSRF). O access token nunca sai para outro host.
// ---------------------------------------------------------------------------

const UPLOAD_URL: &str = "https://www.googleapis.com/upload/drive/v3/files";

pub struct GoogleApiClient;

impl GoogleApiClient {
    pub fn new() -> Self {
        Self
    }
}

impl Default for GoogleApiClient {
    fn default() -> Self {
        Self::new()
    }
}

/// Host oficial das APIs de dados — `*.googleapis.com` apenas.
fn url_googleapis(url: &str) -> Result<(), DomainError> {
    let ok = url.starts_with("https://")
        && url[8..]
            .split('/')
            .next()
            .is_some_and(|h| h == "googleapis.com" || h.ends_with(".googleapis.com"));
    if ok {
        Ok(())
    } else {
        tracing::warn!(url, "google api: host fora da allowlist rejeitado");
        Err(DomainError::regra("URL fora dos hosts oficiais do Google."))
    }
}

fn erro_google_api(ctx: &str, status: reqwest::StatusCode, corpo: &str) -> DomainError {
    // O corpo do Google pode ecoar parâmetros — só o código do erro sai.
    let codigo = serde_json::from_str::<serde_json::Value>(corpo)
        .ok()
        .and_then(|v| v["error"]["status"].as_str().map(String::from))
        .unwrap_or_else(|| status.as_u16().to_string());
    tracing::warn!(ctx, %status, erro = codigo, "google api: chamada negada");
    match status.as_u16() {
        401 | 403 => DomainError::regra(
            "Google recusou o acesso — reconecte a conta ou revise as permissões do conector.",
        ),
        404 => DomainError::nao_encontrado("Recurso não encontrado no Google."),
        429 => DomainError::regra("Cota da API Google excedida — aguarde e tente novamente."),
        _ => DomainError::Infra,
    }
}

#[async_trait]
impl GoogleApi for GoogleApiClient {
    async fn chamar(
        &self,
        token: &str,
        metodo: &str,
        url: &str,
        query: &[(String, String)],
        body: Option<serde_json::Value>,
    ) -> Result<serde_json::Value, DomainError> {
        url_googleapis(url)?;
        let m = reqwest::Method::from_bytes(metodo.as_bytes())
            .map_err(|_| DomainError::regra("Método HTTP inválido."))?;
        let mut req = http().request(m, url).bearer_auth(token).query(query);
        if let Some(b) = body {
            req = req.json(&b);
        }
        let resp = req.send().await.map_err(|e| {
            tracing::warn!(%e, url, "google api: falha de transporte");
            DomainError::Infra
        })?;
        let status = resp.status();
        let texto = resp.text().await.map_err(|e| {
            tracing::warn!(%e, "google api: corpo ilegível");
            DomainError::Infra
        })?;
        if !status.is_success() {
            return Err(erro_google_api("chamar", status, &texto));
        }
        if texto.is_empty() {
            return Ok(serde_json::Value::Null);
        }
        texto.parse::<serde_json::Value>().map_err(|e| {
            tracing::warn!(%e, "google api: JSON ilegível");
            DomainError::Infra
        })
    }

    async fn chamar_texto(
        &self,
        token: &str,
        url: &str,
        query: &[(String, String)],
    ) -> Result<String, DomainError> {
        url_googleapis(url)?;
        let resp = http()
            .get(url)
            .bearer_auth(token)
            .query(query)
            .send()
            .await
            .map_err(|e| {
                tracing::warn!(%e, url, "google api: falha de transporte");
                DomainError::Infra
            })?;
        let status = resp.status();
        let texto = resp.text().await.map_err(|e| {
            tracing::warn!(%e, "google api: corpo ilegível");
            DomainError::Infra
        })?;
        if !status.is_success() {
            return Err(erro_google_api("chamar_texto", status, &texto));
        }
        Ok(texto)
    }

    async fn upload(
        &self,
        token: &str,
        nome: &str,
        mime: &str,
        bytes: Vec<u8>,
        pasta: Option<&str>,
    ) -> Result<serde_json::Value, DomainError> {
        let meta = serde_json::json!({
            "name": nome,
            "parents": pasta.map_or_default(|p| vec![p]),
        });
        let meta_part = reqwest::multipart::Part::text(meta.to_string())
            .mime_str("application/json; charset=UTF-8")
            .map_err(|_| DomainError::Infra)?;
        let dados = reqwest::multipart::Part::bytes(bytes)
            .mime_str(mime)
            .map_err(|_| DomainError::Infra)?;
        let form = reqwest::multipart::Form::new()
            .part("metadata", meta_part)
            .part("file", dados);
        let resp = http()
            .post(UPLOAD_URL)
            .bearer_auth(token)
            .query(&[
                ("uploadType", "multipart"),
                ("fields", "id,name,mimeType,webViewLink,size"),
            ])
            .multipart(form)
            .send()
            .await
            .map_err(|e| {
                tracing::warn!(%e, "google drive upload: falha de transporte");
                DomainError::Infra
            })?;
        let status = resp.status();
        let texto = resp.text().await.map_err(|e| {
            tracing::warn!(%e, "google drive upload: corpo ilegível");
            DomainError::Infra
        })?;
        if !status.is_success() {
            return Err(erro_google_api("upload", status, &texto));
        }
        texto.parse::<serde_json::Value>().map_err(|e| {
            tracing::warn!(%e, "google drive upload: JSON ilegível");
            DomainError::Infra
        })
    }
}
