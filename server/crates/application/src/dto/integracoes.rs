use serde::Deserialize;
use std::collections::HashMap;

#[derive(Debug, Deserialize)]
pub struct SalvarIntegracaoInput {
    pub versao: i32,
    pub segredos: Option<HashMap<String, String>>,
    #[serde(default)]
    pub nome_conta: Option<String>,
    #[serde(default)]
    pub webhook_url: Option<String>,
    /// Config não-secreta (Z-API: `{"instance_id": "…"}`) — merge por chave.
    #[serde(default)]
    pub config: Option<serde_json::Value>,
}

#[derive(Debug, Deserialize)]
pub struct MensagemTesteInput {
    pub telefone: String,
    #[serde(default)]
    pub texto: Option<String>,
}

#[derive(Debug, Deserialize)]
pub struct HabilitacaoInput {
    pub habilitado: bool,
}

/// E-mail de teste único (Resend) — destinatário explícito, fora da
/// fila; `texto` opcional vira corpo plaintext.
#[derive(Debug, Deserialize)]
pub struct EmailTesteInput {
    pub email: String,
    #[serde(default)]
    pub texto: Option<String>,
}

/// Início do OAuth Google — `conectores` = ids do catálogo (consent
/// incremental); `retorno` é a página do Hub que o admin estava vendo,
/// gravada junto do `state` (o callback nunca aceita destino arbitrário).
#[derive(Debug, Deserialize)]
pub struct GoogleOauthIniciarInput {
    #[serde(default)]
    pub conectores: Vec<String>,
    pub retorno: String,
}
