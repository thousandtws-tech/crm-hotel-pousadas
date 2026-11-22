//! Port do Google Identity Core — OAuth 2.0 Authorization Code Flow
//! com Google Accounts (`oauth2.googleapis.com`). A application não
//! conhece `reqwest`: a infra implementa este trait e o service
//! orquestra state, cofre e consentimento incremental.
use crate::error::DomainError;
use async_trait::async_trait;

/// Resposta do token endpoint — `refresh_token` só vem no 1º consent.
#[derive(Debug, Clone)]
pub struct GoogleTokens {
    pub access_token: String,
    pub refresh_token: Option<String>,
    /// Vida útil do access token em segundos (normalmente 3599).
    pub expires_in: i64,
    /// Scopes efetivamente concedidos, separados por espaço — com
    /// `include_granted_scopes` inclui os consentidos anteriormente.
    pub scope: String,
}

/// Identidade mínima da conta conectada (endpoint `userinfo`).
#[derive(Debug, Clone)]
pub struct GoogleConta {
    pub email: String,
    pub nome: String,
}

#[async_trait]
pub trait GoogleAuth: Send + Sync {
    /// `grant_type=authorization_code` — troca o `code` do callback.
    async fn trocar_codigo(
        &self,
        client_id: &str,
        client_secret: &str,
        code: &str,
        redirect_uri: &str,
    ) -> Result<GoogleTokens, DomainError>;

    /// `grant_type=refresh_token` — renovação automática; o Google não
    /// devolve `refresh_token` aqui (o antigo permanece válido).
    async fn renovar(
        &self,
        client_id: &str,
        client_secret: &str,
        refresh_token: &str,
    ) -> Result<GoogleTokens, DomainError>;

    /// E-mail/nome da conta conectada — identifica o `nome_conta` no
    /// Hub ("conectado como …").
    async fn userinfo(&self, access_token: &str) -> Result<GoogleConta, DomainError>;

    /// Revogação oficial — chamada best-effort ao desconectar; o token
    /// local sempre é apagado do cofre mesmo se o Google falhar.
    async fn revogar(&self, token: &str) -> Result<(), DomainError>;
}

/// Chamada autenticada às Google APIs (People, Drive, Sheets, Calendar,
/// Docs…). `token` vem do Identity Core; o adapter da infra valida que
/// `url` é `*.googleapis.com` antes de sair — SSRF bloqueado na borda.
#[async_trait]
pub trait GoogleApi: Send + Sync {
    /// GET/POST/PATCH/DELETE com JSON — devolve o corpo parseado
    /// (`serde_json::Value::Null` quando a API responde vazio/204).
    async fn chamar(
        &self,
        token: &str,
        metodo: &str,
        url: &str,
        query: &[(String, String)],
        body: Option<serde_json::Value>,
    ) -> Result<serde_json::Value, DomainError>;

    /// Resposta em texto — exportações (Drive `files.export`,
    /// `?alt=media` de documentos pequenos).
    async fn chamar_texto(
        &self,
        token: &str,
        url: &str,
        query: &[(String, String)],
    ) -> Result<String, DomainError>;

    /// Upload `multipart/related` (Drive `uploadType=multipart`) —
    /// metadados JSON + binário, teto de tamanho no service.
    async fn upload(
        &self,
        token: &str,
        nome: &str,
        mime: &str,
        bytes: Vec<u8>,
        pasta: Option<&str>,
    ) -> Result<serde_json::Value, DomainError>;
}
