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

// ---- Google Hub — adapters de Produtividade ---------------------------

/// People API — create/update de contato (só campos preenchidos entram).
#[derive(Debug, Deserialize)]
pub struct GoogleContatoInput {
    pub nome: String,
    #[serde(default)]
    pub sobrenome: Option<String>,
    #[serde(default)]
    pub email: Option<String>,
    #[serde(default)]
    pub telefone: Option<String>,
    #[serde(default)]
    pub empresa: Option<String>,
    #[serde(default)]
    pub cargo: Option<String>,
    #[serde(default)]
    pub obs: Option<String>,
}

/// Drive upload multipart — `conteudo_base64` ≤ 10 MiB.
#[derive(Debug, Deserialize)]
pub struct GoogleUploadInput {
    pub nome: String,
    #[serde(default)]
    pub mime: Option<String>,
    pub conteudo_base64: String,
    #[serde(default)]
    pub pasta: Option<String>,
}

/// Drive `permissions.create` — papel reader/commenter/writer/organizer.
#[derive(Debug, Deserialize)]
pub struct GoogleCompartilharInput {
    pub file_id: String,
    pub email: String,
    #[serde(default)]
    pub papel: String,
}

/// Alvo por id — remover (trash), recurso People `resourceName`, etc.
#[derive(Debug, Deserialize)]
pub struct GoogleIdInput {
    pub id: String,
}

/// Calendar `events.insert` — `inicio`/`fim` RFC 3339; `calendario`
/// default `primary`; participantes viram `attendees` (sendUpdates=all).
#[derive(Debug, Deserialize)]
pub struct GoogleEventoInput {
    pub resumo: String,
    pub inicio: String,
    pub fim: String,
    #[serde(default)]
    pub descricao: Option<String>,
    #[serde(default)]
    pub timezone: Option<String>,
    #[serde(default)]
    pub calendario: Option<String>,
    #[serde(default)]
    pub participantes: Vec<String>,
}

/// Calendar `events.delete` — calendário + id do evento.
#[derive(Debug, Deserialize)]
pub struct GoogleEventoRemoverInput {
    pub calendario: String,
    pub evento: String,
}

/// Sheets — criação por título.
#[derive(Debug, Deserialize)]
pub struct GooglePlanilhaInput {
    pub titulo: String,
}

/// Sheets — `values.update`/`append` em range A1.
#[derive(Debug, Deserialize)]
pub struct GooglePlanilhaValoresInput {
    pub id: String,
    pub range: String,
    pub valores: Vec<Vec<serde_json::Value>>,
}

/// Docs — criação com título + corpo inicial.
#[derive(Debug, Deserialize)]
pub struct GoogleDocInput {
    pub titulo: String,
    #[serde(default)]
    pub conteudo: String,
}

/// Docs — `batchUpdate insertText` no fim do documento.
#[derive(Debug, Deserialize)]
pub struct GoogleDocTextoInput {
    pub id: String,
    pub texto: String,
}

/// Drive `files.create` pasta — `pai` opcional (pasta-mãe).
#[derive(Debug, Deserialize)]
pub struct GooglePastaInput {
    pub nome: String,
    #[serde(default)]
    pub pai: Option<String>,
}

/// People update — `id` = resourceName (`people/c…`) + campos do contato.
#[derive(Debug, Deserialize)]
pub struct GoogleContatoAtualizarInput {
    pub id: String,
    #[serde(flatten)]
    pub contato: GoogleContatoInput,
}
