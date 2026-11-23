//! Orçamentos — cotação consultiva da recepção + PDF da proposta.

use crate::http::error::ApiError as AppError;
use crate::http::state::AppState;
use axum::extract::{Path, Query, State};
use axum::http::{header, HeaderMap, HeaderValue, StatusCode};
use axum::response::IntoResponse;
use axum::Json;
use clarituz_application::actor::Ator;
use clarituz_application::dto::{OrcamentoCotacaoQuery, OrcamentoInput, OrcamentoStatusInput};
use clarituz_shared::PageParams;

/// Vagas por categoria no período — leitura pura, não reserva nada.
pub async fn cotacao(
    State(s): State<AppState>,
    _ator: Ator,
    Json(q): Json<OrcamentoCotacaoQuery>,
) -> Result<Json<clarituz_application::dto::OrcamentoCotacaoResponse>, AppError> {
    Ok(Json(s.services.orcamentos.cotacao(q).await?))
}

pub async fn criar_orcamento(
    State(s): State<AppState>,
    ator: Ator,
    Json(input): Json<OrcamentoInput>,
) -> Result<(StatusCode, Json<clarituz_domain::entities::Orcamento>), AppError> {
    let o = s.services.orcamentos.criar(&ator, input).await?;
    Ok((StatusCode::CREATED, Json(o)))
}

pub async fn listar_orcamentos(
    State(s): State<AppState>,
    _ator: Ator,
    Query(page): Query<PageParams>,
) -> Result<Json<clarituz_shared::Page<clarituz_domain::entities::Orcamento>>, AppError> {
    Ok(Json(s.services.orcamentos.listar(page).await?))
}

pub async fn buscar_orcamento(
    State(s): State<AppState>,
    _ator: Ator,
    Path(id): Path<i64>,
) -> Result<Json<serde_json::Value>, AppError> {
    let (o, itens) = s.services.orcamentos.buscar(id).await?;
    Ok(Json(serde_json::json!({ "orcamento": o, "itens": itens })))
}

/// PDF da proposta — download autenticado, marca como enviado.
pub async fn pdf_orcamento(
    State(s): State<AppState>,
    ator: Ator,
    Path(id): Path<i64>,
) -> Result<impl IntoResponse, AppError> {
    let (bytes, numero) = s.services.orcamentos.pdf(&ator, id).await?;
    let mut h = HeaderMap::new();
    h.insert(
        header::CONTENT_TYPE,
        HeaderValue::from_static("application/pdf"),
    );
    h.insert(
        header::CONTENT_DISPOSITION,
        HeaderValue::from_str(&format!("inline; filename=\"orcamento-{numero}.pdf\""))
            .unwrap_or_else(|_| HeaderValue::from_static("inline")),
    );
    Ok((h, bytes))
}

pub async fn status_orcamento(
    State(s): State<AppState>,
    ator: Ator,
    Path(id): Path<i64>,
    Json(input): Json<OrcamentoStatusInput>,
) -> Result<StatusCode, AppError> {
    s.services
        .orcamentos
        .atualizar_status(&ator, id, input)
        .await?;
    Ok(StatusCode::NO_CONTENT)
}
