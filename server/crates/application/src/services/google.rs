//! Google Hub — adapters dos conectores de Produtividade sobre as APIs
//! oficiais (People v1, Drive v3, Sheets v4, Calendar v3, Docs v1).
//!
//! Toda chamada passa por `int.google_token_acesso()` (Identity Core —
//! refresh automático + cofre) e `GoogleApi` valida o host
//! `*.googleapis.com` na borda. Nenhum endpoint é inventado: URLs e
//! parâmetros seguem a referência oficial de cada API.
//!
//! Escrita é sempre ação explícita do admin — nada sai em lote ou em
//! background nesta fase (o Sync Engine é entrega posterior).

use std::fmt::Write as _;
use std::sync::Arc;

use crate::actor::Ator;
use crate::dto::*;
use crate::error::AppResult;
use crate::services::integracoes::{url_enc, IntegracoesService};
use clarituz_domain::ports::GoogleApi;
use clarituz_domain::DomainError;

const PEOPLE: &str = "https://people.googleapis.com/v1";
const DRIVE: &str = "https://www.googleapis.com/drive/v3";
const SHEETS: &str = "https://sheets.googleapis.com/v4";
const CALENDAR: &str = "https://www.googleapis.com/calendar/v3";
const DOCS: &str = "https://docs.googleapis.com/v1";

/// Campos pessoais do People API — pedidos só o que o Hub exibe.
const PERSON_FIELDS: &str = "names,emailAddresses,phoneNumbers,organizations,biographies,metadata";

/// Teto do upload Drive via JSON base64 — 10 MiB (custos sob controle).
const UPLOAD_MAX: usize = 10 * 1024 * 1024;

fn q(pairs: &[(&str, &str)]) -> Vec<(String, String)> {
    pairs
        .iter()
        .filter(|(_, v)| !v.is_empty())
        .map(|(k, v)| (k.to_string(), v.to_string()))
        .collect()
}

/// Adapter dos conectores Google — um método por operação oficial.
/// Token resolvido por chamada (renovação transparente).
pub struct GoogleService {
    int: Arc<IntegracoesService>,
    api: Arc<dyn GoogleApi>,
}

impl GoogleService {
    pub fn new(int: Arc<IntegracoesService>, api: Arc<dyn GoogleApi>) -> Self {
        Self { int, api }
    }

    async fn call(
        &self,
        metodo: &str,
        url: &str,
        query: &[(String, String)],
        body: Option<serde_json::Value>,
    ) -> AppResult<serde_json::Value> {
        let token =
            self.int.google_token_acesso().await?.ok_or_else(|| {
                DomainError::regra("Conta Google não conectada — conecte no Hub.")
            })?;
        Ok(self.api.chamar(&token, metodo, url, query, body).await?)
    }

    async fn call_texto(&self, url: &str, query: &[(String, String)]) -> AppResult<String> {
        let token =
            self.int.google_token_acesso().await?.ok_or_else(|| {
                DomainError::regra("Conta Google não conectada — conecte no Hub.")
            })?;
        Ok(self.api.chamar_texto(&token, url, query).await?)
    }

    // ==================================================================
    // People API v1 — Google Contacts
    // ==================================================================

    /// `people.connections.list` (paginado) ou `people.searchContacts`
    /// quando `q` vem preenchida — o campo de busca é o da API oficial.
    pub async fn contatos_listar(
        &self,
        ator: &Ator,
        busca: Option<&str>,
        pagina: Option<&str>,
    ) -> AppResult<serde_json::Value> {
        ator.exigir_admin()?;
        if let Some(t) = busca.map(str::trim).filter(|s| !s.is_empty()) {
            return self
                .call(
                    "GET",
                    &format!("{PEOPLE}/people:searchContacts"),
                    &q(&[
                        ("query", t),
                        ("pageSize", "30"),
                        ("readMask", PERSON_FIELDS),
                    ]),
                    None,
                )
                .await;
        }
        self.call(
            "GET",
            &format!("{PEOPLE}/people/me/connections"),
            &q(&[
                ("personFields", PERSON_FIELDS),
                ("pageSize", "100"),
                ("pageToken", pagina.unwrap_or("")),
                ("sortOrder", "FIRST_NAME_ASCENDING"),
            ]),
            None,
        )
        .await
    }

    /// `people.createContact` — nome é obrigatório; demais campos só
    /// entram no corpo quando preenchidos (sem placeholders vazios).
    pub async fn contatos_criar(
        &self,
        ator: &Ator,
        input: &GoogleContatoInput,
    ) -> AppResult<serde_json::Value> {
        ator.exigir_admin()?;
        if input.nome.trim().is_empty() {
            return Err(DomainError::validacao("Nome do contato é obrigatório.").into());
        }
        let body = pessoa_body(input, None);
        self.call(
            "POST",
            &format!("{PEOPLE}/people:createContact"),
            &[],
            Some(body),
        )
        .await
    }

    /// `people.updateContact` — exige `etag` atual: lemos o contato
    /// (`people.get`) e reenviamos; updatePersonFields limita o patch.
    pub async fn contatos_atualizar(
        &self,
        ator: &Ator,
        resource_name: &str,
        input: &GoogleContatoInput,
    ) -> AppResult<serde_json::Value> {
        ator.exigir_admin()?;
        let atual = self
            .call(
                "GET",
                &format!("{PEOPLE}/{}", url_enc(resource_name)),
                &q(&[("personFields", "metadata")]),
                None,
            )
            .await?;
        let etag = atual["metadata"]["etag"]
            .as_str()
            .ok_or_else(|| DomainError::regra("Contato sem etag — não é possível atualizar."))?;
        let body = pessoa_body(input, Some(serde_json::json!(etag)));
        self.call(
            "PATCH",
            &format!("{PEOPLE}/{}:updateContact", url_enc(resource_name)),
            &q(&[("updatePersonFields", PERSON_FIELDS)]),
            Some(body),
        )
        .await
    }

    /// `people.deleteContact` — ação explícita, sem exclusão em massa.
    pub async fn contatos_remover(&self, ator: &Ator, resource_name: &str) -> AppResult<()> {
        ator.exigir_admin()?;
        self.call(
            "DELETE",
            &format!("{PEOPLE}/{}:deleteContact", url_enc(resource_name)),
            &[],
            None,
        )
        .await?;
        Ok(())
    }

    /// `contactGroups.list` — grupos do usuário para associação.
    pub async fn contatos_grupos(&self, ator: &Ator) -> AppResult<serde_json::Value> {
        ator.exigir_admin()?;
        self.call(
            "GET",
            &format!("{PEOPLE}/contactGroups"),
            &q(&[("pageSize", "200")]),
            None,
        )
        .await
    }

    // ==================================================================
    // Drive API v3 — arquivos, pastas e compartilhamento
    // ==================================================================

    /// `files.list` — `q` do usuário vira `fullText contains` escapado;
    /// sempre `trashed = false`. Pasta filtra por `'{id}' in parents`.
    pub async fn drive_listar(
        &self,
        ator: &Ator,
        busca: Option<&str>,
        pasta: Option<&str>,
    ) -> AppResult<serde_json::Value> {
        ator.exigir_admin()?;
        let mut qd = String::from("trashed = false");
        if let Some(p) = pasta.map(str::trim).filter(|s| !s.is_empty()) {
            let _ = write!(qd, " and '{p}' in parents");
        }
        if let Some(t) = busca.map(str::trim).filter(|s| !s.is_empty()) {
            let esc = t.replace('\'', "\\'");
            let _ = write!(qd, " and fullText contains '{esc}'");
        }
        self.call(
            "GET",
            &format!("{DRIVE}/files"),
            &q(&[
                ("q", &qd),
                ("pageSize", "50"),
                ("orderBy", "modifiedTime desc"),
                (
                    "fields",
                    "files(id,name,mimeType,size,modifiedTime,webViewLink,parents),nextPageToken",
                ),
                ("supportsAllDrives", "true"),
                ("includeItemsFromAllDrives", "true"),
            ]),
            None,
        )
        .await
    }

    /// `files.create` com mimeType folder — pasta no root ou dentro de
    /// `pai` quando informado.
    pub async fn drive_criar_pasta(
        &self,
        ator: &Ator,
        nome: &str,
        pai: Option<&str>,
    ) -> AppResult<serde_json::Value> {
        ator.exigir_admin()?;
        if nome.trim().is_empty() {
            return Err(DomainError::validacao("Nome da pasta é obrigatório.").into());
        }
        self.call(
            "POST",
            &format!("{DRIVE}/files"),
            &q(&[
                ("fields", "id,name,webViewLink"),
                ("supportsAllDrives", "true"),
            ]),
            Some(serde_json::json!({
                "name": nome.trim(),
                "mimeType": "application/vnd.google-apps.folder",
                "parents": pai.map_or_default(|p| vec![p]),
            })),
        )
        .await
    }

    /// `uploadType=multipart` — base64 → binário, teto de 10 MiB.
    pub async fn drive_upload(
        &self,
        ator: &Ator,
        input: &GoogleUploadInput,
    ) -> AppResult<serde_json::Value> {
        ator.exigir_admin()?;
        if input.nome.trim().is_empty() || input.conteudo_base64.trim().is_empty() {
            return Err(DomainError::validacao("Nome e conteúdo são obrigatórios.").into());
        }
        let bytes = base64::Engine::decode(
            &base64::engine::general_purpose::STANDARD,
            input.conteudo_base64.trim(),
        )
        .map_err(|_| DomainError::validacao("Conteúdo base64 inválido."))?;
        if bytes.len() > UPLOAD_MAX {
            return Err(DomainError::validacao("Arquivo acima de 10 MiB.").into());
        }
        let token =
            self.int.google_token_acesso().await?.ok_or_else(|| {
                DomainError::regra("Conta Google não conectada — conecte no Hub.")
            })?;
        Ok(self
            .api
            .upload(
                &token,
                input.nome.trim(),
                input.mime.as_deref().unwrap_or("application/octet-stream"),
                bytes,
                input.pasta.as_deref(),
            )
            .await?)
    }

    /// `permissions.create` — compartilhamento autorizado por e-mail.
    pub async fn drive_compartilhar(
        &self,
        ator: &Ator,
        file_id: &str,
        email: &str,
        papel: &str,
    ) -> AppResult<serde_json::Value> {
        ator.exigir_admin()?;
        let papel = match papel {
            "reader" | "commenter" | "writer" | "organizer" => papel,
            _ => "reader",
        };
        if email.trim().is_empty() || !email.contains('@') {
            return Err(DomainError::validacao("E-mail do destinatário inválido.").into());
        }
        self.call(
            "POST",
            &format!("{DRIVE}/files/{}/permissions", url_enc(file_id)),
            &q(&[
                ("sendNotificationEmail", "false"),
                ("supportsAllDrives", "true"),
                ("fields", "id,role"),
            ]),
            Some(serde_json::json!({
                "type": "user", "role": papel, "emailAddress": email.trim(),
            })),
        )
        .await
    }

    /// `files.update` `trashed=true` — lixeira reversível, nunca
    /// exclusão definitiva pela API.
    pub async fn drive_remover(&self, ator: &Ator, file_id: &str) -> AppResult<()> {
        ator.exigir_admin()?;
        self.call(
            "PATCH",
            &format!("{DRIVE}/files/{}", url_enc(file_id)),
            &q(&[("supportsAllDrives", "true")]),
            Some(serde_json::json!({"trashed": true})),
        )
        .await?;
        Ok(())
    }

    /// `files.export` — exporta Google Docs/Sheets/etc. para texto.
    pub async fn drive_exportar(
        &self,
        ator: &Ator,
        file_id: &str,
        mime: &str,
    ) -> AppResult<String> {
        ator.exigir_admin()?;
        self.call_texto(
            &format!("{DRIVE}/files/{}/export", url_enc(file_id)),
            &q(&[("mimeType", mime), ("supportsAllDrives", "true")]),
        )
        .await
    }

    // ==================================================================
    // Sheets API v4 — planilhas
    // ==================================================================

    /// Planilhas via Drive `files.list` (mimeType spreadsheet).
    pub async fn planilhas_listar(&self, ator: &Ator) -> AppResult<serde_json::Value> {
        ator.exigir_admin()?;
        self.call(
            "GET",
            &format!("{DRIVE}/files"),
            &q(&[
                (
                    "q",
                    "mimeType = 'application/vnd.google-apps.spreadsheet' and trashed = false",
                ),
                ("pageSize", "50"),
                ("orderBy", "modifiedTime desc"),
                ("fields", "files(id,name,modifiedTime,webViewLink)"),
                ("supportsAllDrives", "true"),
                ("includeItemsFromAllDrives", "true"),
            ]),
            None,
        )
        .await
    }

    /// `spreadsheets.values.get` — `range` A1 (aba + intervalo).
    pub async fn planilhas_ler(
        &self,
        ator: &Ator,
        id: &str,
        range: &str,
    ) -> AppResult<serde_json::Value> {
        ator.exigir_admin()?;
        self.call(
            "GET",
            &format!(
                "{SHEETS}/spreadsheets/{}/values/{}",
                url_enc(id),
                url_enc(range)
            ),
            &q(&[("valueRenderOption", "FORMATTED_VALUE")]),
            None,
        )
        .await
    }

    /// `spreadsheets.create` — planilha nova com título.
    pub async fn planilhas_criar(&self, ator: &Ator, titulo: &str) -> AppResult<serde_json::Value> {
        ator.exigir_admin()?;
        if titulo.trim().is_empty() {
            return Err(DomainError::validacao("Título da planilha é obrigatório.").into());
        }
        self.call(
            "POST",
            &format!("{SHEETS}/spreadsheets"),
            &q(&[("fields", "spreadsheetId,spreadsheetUrl")]),
            Some(serde_json::json!({"properties": {"title": titulo.trim()}})),
        )
        .await
    }

    /// `values.update` — substitui o intervalo inteiro (USER_ENTERED).
    pub async fn planilhas_escrever(
        &self,
        ator: &Ator,
        id: &str,
        range: &str,
        valores: &[Vec<serde_json::Value>],
    ) -> AppResult<serde_json::Value> {
        ator.exigir_admin()?;
        if valores.is_empty() {
            return Err(DomainError::validacao("Nenhum valor para escrever.").into());
        }
        self.call(
            "PUT",
            &format!(
                "{SHEETS}/spreadsheets/{}/values/{}",
                url_enc(id),
                url_enc(range)
            ),
            &q(&[("valueInputOption", "USER_ENTERED")]),
            Some(serde_json::json!({"values": valores})),
        )
        .await
    }

    /// `values.append` — insere linhas ao final do intervalo.
    pub async fn planilhas_acrescentar(
        &self,
        ator: &Ator,
        id: &str,
        range: &str,
        valores: &[Vec<serde_json::Value>],
    ) -> AppResult<serde_json::Value> {
        ator.exigir_admin()?;
        if valores.is_empty() {
            return Err(DomainError::validacao("Nenhuma linha para acrescentar.").into());
        }
        self.call(
            "POST",
            &format!(
                "{SHEETS}/spreadsheets/{}/values/{}:append",
                url_enc(id),
                url_enc(range)
            ),
            &q(&[
                ("valueInputOption", "USER_ENTERED"),
                ("insertDataOption", "INSERT_ROWS"),
            ]),
            Some(serde_json::json!({"values": valores})),
        )
        .await
    }

    // ==================================================================
    // Calendar API v3 — agendas e eventos
    // ==================================================================

    /// `calendarList.list` — agendas do usuário (id + resumo + tz).
    pub async fn agendas_listar(&self, ator: &Ator) -> AppResult<serde_json::Value> {
        ator.exigir_admin()?;
        self.call(
            "GET",
            &format!("{CALENDAR}/users/me/calendarList"),
            &q(&[("maxResults", "50")]),
            None,
        )
        .await
    }

    /// `events.list` — `singleEvents=true` expande recorrências;
    /// janela `de`/`ate` em RFC 3339.
    pub async fn eventos_listar(
        &self,
        ator: &Ator,
        cal: &str,
        de: &str,
        ate: &str,
    ) -> AppResult<serde_json::Value> {
        ator.exigir_admin()?;
        self.call(
            "GET",
            &format!("{CALENDAR}/calendars/{}/events", url_enc(cal)),
            &q(&[
                ("timeMin", de),
                ("timeMax", ate),
                ("singleEvents", "true"),
                ("orderBy", "startTime"),
                ("maxResults", "50"),
                (
                    "fields",
                    "items(id,summary,start,end,status,htmlLink,attendees),nextPageToken",
                ),
            ]),
            None,
        )
        .await
    }

    /// `events.insert` — convidados recebem convite (`sendUpdates=all`).
    pub async fn evento_criar(
        &self,
        ator: &Ator,
        input: &GoogleEventoInput,
    ) -> AppResult<serde_json::Value> {
        ator.exigir_admin()?;
        if input.resumo.trim().is_empty()
            || input.inicio.trim().is_empty()
            || input.fim.trim().is_empty()
        {
            return Err(DomainError::validacao("Resumo, início e fim são obrigatórios.").into());
        }
        let tz = input.timezone.as_deref().unwrap_or("America/Sao_Paulo");
        let cal = input.calendario.as_deref().unwrap_or("primary");
        let attendees: Vec<serde_json::Value> = input
            .participantes
            .iter()
            .filter(|e| e.contains('@'))
            .map(|e| serde_json::json!({"email": e.trim()}))
            .collect();
        self.call(
            "POST",
            &format!("{CALENDAR}/calendars/{}/events", url_enc(cal)),
            &q(&[
                ("sendUpdates", "all"),
                ("fields", "id,summary,start,end,htmlLink"),
            ]),
            Some(serde_json::json!({
                "summary": input.resumo.trim(),
                "description": input.descricao,
                "start": {"dateTime": input.inicio.trim(), "timeZone": tz},
                "end": {"dateTime": input.fim.trim(), "timeZone": tz},
                "attendees": attendees,
            })),
        )
        .await
    }

    /// `events.delete` — cancela e notifica convidados (`sendUpdates`).
    pub async fn evento_remover(&self, ator: &Ator, cal: &str, evento: &str) -> AppResult<()> {
        ator.exigir_admin()?;
        self.call(
            "DELETE",
            &format!(
                "{CALENDAR}/calendars/{}/events/{}",
                url_enc(cal),
                url_enc(evento)
            ),
            &q(&[("sendUpdates", "all")]),
            None,
        )
        .await?;
        Ok(())
    }

    // ==================================================================
    // Docs API v1 — documentos (+ Drive p/ listar e exportar)
    // ==================================================================

    /// Documentos via Drive `files.list` (mimeType document).
    pub async fn documentos_listar(&self, ator: &Ator) -> AppResult<serde_json::Value> {
        ator.exigir_admin()?;
        self.call(
            "GET",
            &format!("{DRIVE}/files"),
            &q(&[
                (
                    "q",
                    "mimeType = 'application/vnd.google-apps.document' and trashed = false",
                ),
                ("pageSize", "50"),
                ("orderBy", "modifiedTime desc"),
                ("fields", "files(id,name,modifiedTime,webViewLink)"),
                ("supportsAllDrives", "true"),
                ("includeItemsFromAllDrives", "true"),
            ]),
            None,
        )
        .await
    }

    /// `documents.get` — estrutura completa (body.content).
    pub async fn documento_ler(&self, ator: &Ator, id: &str) -> AppResult<serde_json::Value> {
        ator.exigir_admin()?;
        self.call(
            "GET",
            &format!("{DOCS}/documents/{}", url_enc(id)),
            &[],
            None,
        )
        .await
    }

    /// `documents.create` + `batchUpdate insertText` — título e corpo
    /// inicial na mesma operação lógica.
    pub async fn documento_criar(
        &self,
        ator: &Ator,
        titulo: &str,
        conteudo: &str,
    ) -> AppResult<serde_json::Value> {
        ator.exigir_admin()?;
        if titulo.trim().is_empty() {
            return Err(DomainError::validacao("Título do documento é obrigatório.").into());
        }
        let doc = self
            .call(
                "POST",
                &format!("{DOCS}/documents"),
                &[],
                Some(serde_json::json!({"title": titulo.trim()})),
            )
            .await?;
        let id = doc["documentId"].as_str().unwrap_or_default().to_string();
        if !conteudo.trim().is_empty() && !id.is_empty() {
            self.call(
                "POST",
                &format!("{DOCS}/documents/{}:batchUpdate", url_enc(&id)),
                &[],
                Some(serde_json::json!({
                    "requests": [{"insertText": {"location": {"index": 1}, "text": conteudo}}]
                })),
            )
            .await?;
        }
        Ok(serde_json::json!({"documentId": id, "title": titulo.trim()}))
    }

    /// `batchUpdate insertText` no fim do corpo — índice = endIndex-1 do
    /// documento lido (a Docs API exige posição explícita).
    pub async fn documento_acrescentar(
        &self,
        ator: &Ator,
        id: &str,
        texto: &str,
    ) -> AppResult<serde_json::Value> {
        ator.exigir_admin()?;
        if texto.is_empty() {
            return Err(DomainError::validacao("Texto vazio.").into());
        }
        let doc = self.documento_ler(ator, id).await?;
        let fim = doc["body"]["content"]
            .as_array()
            .and_then(|c| c.last())
            .and_then(|s| s["endIndex"].as_i64())
            .unwrap_or(1)
            .saturating_sub(1)
            .max(1);
        self.call(
            "POST",
            &format!("{DOCS}/documents/{}:batchUpdate", url_enc(id)),
            &[],
            Some(serde_json::json!({
                "requests": [{"insertText": {"location": {"index": fim}, "text": texto}}]
            })),
        )
        .await
    }
}

// ---------------------------------------------------------------------------
// Helpers do corpo de contato (create/update compartilham o shape).
// ---------------------------------------------------------------------------

fn pessoa_body(input: &GoogleContatoInput, etag: Option<serde_json::Value>) -> serde_json::Value {
    let (dado, familia) = match input
        .sobrenome
        .as_deref()
        .map(str::trim)
        .filter(|s| !s.is_empty())
    {
        Some(sob) => (input.nome.trim(), Some(sob)),
        // Só "nome" veio: tudo em givenName (o Google aceita).
        None => (input.nome.trim(), None),
    };
    let mut b = serde_json::json!({
        "names": [{"givenName": dado, "familyName": familia}],
    });
    let m = b.as_object_mut().unwrap();
    if let Some(e) = etag {
        m.insert("etag".into(), e);
    }
    if let Some(e) = input
        .email
        .as_deref()
        .map(str::trim)
        .filter(|s| !s.is_empty())
    {
        m.insert("emailAddresses".into(), serde_json::json!([{"value": e}]));
    }
    if let Some(t) = input
        .telefone
        .as_deref()
        .map(str::trim)
        .filter(|s| !s.is_empty())
    {
        m.insert("phoneNumbers".into(), serde_json::json!([{"value": t}]));
    }
    if input.empresa.is_some() || input.cargo.is_some() {
        m.insert(
            "organizations".into(),
            serde_json::json!([{"name": input.empresa, "title": input.cargo}]),
        );
    }
    if let Some(o) = input
        .obs
        .as_deref()
        .map(str::trim)
        .filter(|s| !s.is_empty())
    {
        m.insert("biographies".into(), serde_json::json!([{"value": o}]));
    }
    b
}
