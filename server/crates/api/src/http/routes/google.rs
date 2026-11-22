//! Google Hub — adapters de Produtividade (People/Drive/Sheets/Calendar/
//! Docs) sobre o Identity Core. Tudo admin-only: as credenciais são da
//! organização; token resolvido por chamada com refresh automático.

use crate::http::error::ApiError as AppError;
use crate::http::state::AppState;
use axum::extract::{Query, State};
use axum::http::StatusCode;
use axum::Json;
use clarituz_application::actor::Ator;
use clarituz_application::dto::*;
use clarituz_application::services::google::GoogleService;
use clarituz_domain::DomainError;
use serde::Deserialize;
use std::sync::Arc;

fn svc(s: &AppState) -> Result<&Arc<GoogleService>, AppError> {
    s.services
        .google
        .as_ref()
        .ok_or_else(|| DomainError::regra("Módulo de integrações não configurado.").into())
}

// ---- People (Contacts) ------------------------------------------------

#[derive(Deserialize)]
pub struct ContatosQuery {
    q: Option<String>,
    pagina: Option<String>,
}

pub async fn contatos(
    State(s): State<AppState>,
    ator: Ator,
    Query(q): Query<ContatosQuery>,
) -> Result<Json<serde_json::Value>, AppError> {
    Ok(Json(
        svc(&s)?
            .contatos_listar(&ator, q.q.as_deref(), q.pagina.as_deref())
            .await?,
    ))
}

pub async fn contatos_criar(
    State(s): State<AppState>,
    ator: Ator,
    Json(input): Json<GoogleContatoInput>,
) -> Result<Json<serde_json::Value>, AppError> {
    Ok(Json(svc(&s)?.contatos_criar(&ator, &input).await?))
}

pub async fn contatos_atualizar(
    State(s): State<AppState>,
    ator: Ator,
    Json(input): Json<GoogleContatoAtualizarInput>,
) -> Result<Json<serde_json::Value>, AppError> {
    Ok(Json(
        svc(&s)?
            .contatos_atualizar(&ator, &input.id, &input.contato)
            .await?,
    ))
}

pub async fn contatos_remover(
    State(s): State<AppState>,
    ator: Ator,
    Json(input): Json<GoogleIdInput>,
) -> Result<StatusCode, AppError> {
    svc(&s)?.contatos_remover(&ator, &input.id).await?;
    Ok(StatusCode::NO_CONTENT)
}

pub async fn contatos_grupos(
    State(s): State<AppState>,
    ator: Ator,
) -> Result<Json<serde_json::Value>, AppError> {
    Ok(Json(svc(&s)?.contatos_grupos(&ator).await?))
}

// ---- Drive ------------------------------------------------------------

#[derive(Deserialize)]
pub struct DriveQuery {
    q: Option<String>,
    pasta: Option<String>,
}

pub async fn drive(
    State(s): State<AppState>,
    ator: Ator,
    Query(q): Query<DriveQuery>,
) -> Result<Json<serde_json::Value>, AppError> {
    Ok(Json(
        svc(&s)?
            .drive_listar(&ator, q.q.as_deref(), q.pasta.as_deref())
            .await?,
    ))
}

pub async fn drive_pasta(
    State(s): State<AppState>,
    ator: Ator,
    Json(input): Json<GooglePastaInput>,
) -> Result<Json<serde_json::Value>, AppError> {
    Ok(Json(
        svc(&s)?
            .drive_criar_pasta(&ator, &input.nome, input.pai.as_deref())
            .await?,
    ))
}

pub async fn drive_upload(
    State(s): State<AppState>,
    ator: Ator,
    Json(input): Json<GoogleUploadInput>,
) -> Result<Json<serde_json::Value>, AppError> {
    Ok(Json(svc(&s)?.drive_upload(&ator, &input).await?))
}

pub async fn drive_compartilhar(
    State(s): State<AppState>,
    ator: Ator,
    Json(input): Json<GoogleCompartilharInput>,
) -> Result<Json<serde_json::Value>, AppError> {
    Ok(Json(
        svc(&s)?
            .drive_compartilhar(&ator, &input.file_id, &input.email, &input.papel)
            .await?,
    ))
}

pub async fn drive_remover(
    State(s): State<AppState>,
    ator: Ator,
    Json(input): Json<GoogleIdInput>,
) -> Result<StatusCode, AppError> {
    svc(&s)?.drive_remover(&ator, &input.id).await?;
    Ok(StatusCode::NO_CONTENT)
}

// ---- Sheets -----------------------------------------------------------

pub async fn planilhas(
    State(s): State<AppState>,
    ator: Ator,
) -> Result<Json<serde_json::Value>, AppError> {
    Ok(Json(svc(&s)?.planilhas_listar(&ator).await?))
}

#[derive(Deserialize)]
pub struct ValoresQuery {
    id: String,
    range: String,
}

pub async fn planilhas_valores(
    State(s): State<AppState>,
    ator: Ator,
    Query(q): Query<ValoresQuery>,
) -> Result<Json<serde_json::Value>, AppError> {
    Ok(Json(svc(&s)?.planilhas_ler(&ator, &q.id, &q.range).await?))
}

pub async fn planilhas_criar(
    State(s): State<AppState>,
    ator: Ator,
    Json(input): Json<GooglePlanilhaInput>,
) -> Result<Json<serde_json::Value>, AppError> {
    Ok(Json(svc(&s)?.planilhas_criar(&ator, &input.titulo).await?))
}

pub async fn planilhas_escrever(
    State(s): State<AppState>,
    ator: Ator,
    Json(input): Json<GooglePlanilhaValoresInput>,
) -> Result<Json<serde_json::Value>, AppError> {
    Ok(Json(
        svc(&s)?
            .planilhas_escrever(&ator, &input.id, &input.range, &input.valores)
            .await?,
    ))
}

pub async fn planilhas_acrescentar(
    State(s): State<AppState>,
    ator: Ator,
    Json(input): Json<GooglePlanilhaValoresInput>,
) -> Result<Json<serde_json::Value>, AppError> {
    Ok(Json(
        svc(&s)?
            .planilhas_acrescentar(&ator, &input.id, &input.range, &input.valores)
            .await?,
    ))
}

// ---- Calendar ---------------------------------------------------------

pub async fn agendas(
    State(s): State<AppState>,
    ator: Ator,
) -> Result<Json<serde_json::Value>, AppError> {
    Ok(Json(svc(&s)?.agendas_listar(&ator).await?))
}

#[derive(Deserialize)]
pub struct EventosQuery {
    cal: Option<String>,
    de: Option<String>,
    ate: Option<String>,
}

pub async fn eventos(
    State(s): State<AppState>,
    ator: Ator,
    Query(q): Query<EventosQuery>,
) -> Result<Json<serde_json::Value>, AppError> {
    Ok(Json(
        svc(&s)?
            .eventos_listar(
                &ator,
                q.cal.as_deref().unwrap_or("primary"),
                q.de.as_deref().unwrap_or(""),
                q.ate.as_deref().unwrap_or(""),
            )
            .await?,
    ))
}

pub async fn eventos_criar(
    State(s): State<AppState>,
    ator: Ator,
    Json(input): Json<GoogleEventoInput>,
) -> Result<Json<serde_json::Value>, AppError> {
    Ok(Json(svc(&s)?.evento_criar(&ator, &input).await?))
}

pub async fn eventos_remover(
    State(s): State<AppState>,
    ator: Ator,
    Json(input): Json<GoogleEventoRemoverInput>,
) -> Result<StatusCode, AppError> {
    svc(&s)?
        .evento_remover(&ator, &input.calendario, &input.evento)
        .await?;
    Ok(StatusCode::NO_CONTENT)
}

// ---- Docs -------------------------------------------------------------

pub async fn documentos(
    State(s): State<AppState>,
    ator: Ator,
) -> Result<Json<serde_json::Value>, AppError> {
    Ok(Json(svc(&s)?.documentos_listar(&ator).await?))
}

#[derive(Deserialize)]
pub struct DocumentoQuery {
    id: String,
}

pub async fn documento(
    State(s): State<AppState>,
    ator: Ator,
    Query(q): Query<DocumentoQuery>,
) -> Result<Json<serde_json::Value>, AppError> {
    Ok(Json(svc(&s)?.documento_ler(&ator, &q.id).await?))
}

pub async fn documentos_criar(
    State(s): State<AppState>,
    ator: Ator,
    Json(input): Json<GoogleDocInput>,
) -> Result<Json<serde_json::Value>, AppError> {
    Ok(Json(
        svc(&s)?
            .documento_criar(&ator, &input.titulo, &input.conteudo)
            .await?,
    ))
}

pub async fn documentos_acrescentar(
    State(s): State<AppState>,
    ator: Ator,
    Json(input): Json<GoogleDocTextoInput>,
) -> Result<Json<serde_json::Value>, AppError> {
    Ok(Json(
        svc(&s)?
            .documento_acrescentar(&ator, &input.id, &input.texto)
            .await?,
    ))
}

#[derive(Deserialize)]
pub struct ExportarQuery {
    id: String,
    mime: Option<String>,
}

/// Exporta Google Docs/Sheets para texto — `mime` default text/plain.
pub async fn documentos_exportar(
    State(s): State<AppState>,
    ator: Ator,
    Query(q): Query<ExportarQuery>,
) -> Result<Json<serde_json::Value>, AppError> {
    let conteudo = svc(&s)?
        .drive_exportar(&ator, &q.id, q.mime.as_deref().unwrap_or("text/plain"))
        .await?;
    Ok(Json(serde_json::json!({"conteudo": conteudo})))
}
