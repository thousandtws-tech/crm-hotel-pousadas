//! AI Integration Hub — Model Registry, geração universal, telemetria
//! de consumo e conversas do chat corporativo. Admin-only; `services.ia`
//! é `None` sem `INTEGRACOES_MASTER_KEY` — 503 explícito.

use crate::http::error::ApiError as AppError;
use crate::http::state::AppState;
use axum::extract::{Path, Query, State};
use axum::Json;
use clarituz_application::actor::Ator;
use clarituz_application::dto::ia::{IaConversaNova, IaCustoInput, IaGerarInput};
use clarituz_application::services::IaService;
use clarituz_domain::entities::ia::{IaConversa, IaGeracao, IaMensagemRow, IaModelo, IaUsoResumo};
use clarituz_domain::entities::integracao::ProvedorIntegracao;
use clarituz_domain::DomainError;
use serde::Deserialize;
use std::sync::Arc;

fn svc(s: &AppState) -> Result<&Arc<IaService>, AppError> {
    s.services
        .ia
        .as_ref()
        .ok_or_else(|| DomainError::regra("AI Integration Hub não configurado.").into())
}

fn prov(s: &str) -> Result<ProvedorIntegracao, AppError> {
    ProvedorIntegracao::parse(s)
        .ok_or_else(|| DomainError::nao_encontrado("Provedor desconhecido."))
        .map_err(Into::into)
}

#[derive(Deserialize)]
pub struct ModelosQuery {
    provedor: Option<String>,
}

/// GET /ia/modelos?provedor=openai — registry persistido.
pub async fn listar_modelos(
    State(s): State<AppState>,
    ator: Ator,
    Query(q): Query<ModelosQuery>,
) -> Result<Json<Vec<IaModelo>>, AppError> {
    let p = q.provedor.as_deref().map(prov).transpose()?;
    Ok(Json(svc(&s)?.modelos(&ator, p).await?))
}

/// POST /ia/modelos/{provedor}/sincronizar — GET /models real → registry.
pub async fn sincronizar_modelos(
    State(s): State<AppState>,
    ator: Ator,
    Path(provedor): Path<String>,
) -> Result<Json<serde_json::Value>, AppError> {
    Ok(Json(
        svc(&s)?
            .sincronizar_modelos(&ator, prov(&provedor)?)
            .await?,
    ))
}

/// PATCH /ia/modelos/{id}/custo — precificação editada pelo admin.
pub async fn definir_custo(
    State(s): State<AppState>,
    ator: Ator,
    Path(id): Path<i64>,
    Json(input): Json<IaCustoInput>,
) -> Result<StatusOk, AppError> {
    svc(&s)?
        .definir_custos(
            &ator,
            id,
            input.custo_entrada_usd_1m,
            input.custo_saida_usd_1m,
        )
        .await?;
    Ok(StatusOk)
}

/// Tipo-resent de "ok" serializado — padrão `{ ok: true }` das demais
/// rotas de mutação sem payload.
#[derive(serde::Serialize)]
pub struct StatusOk;

impl axum::response::IntoResponse for StatusOk {
    fn into_response(self) -> axum::response::Response {
        Json(serde_json::json!({"ok": true})).into_response()
    }
}

/// POST /ia/gerar — geração universal com telemetria de uso.
pub async fn gerar(
    State(s): State<AppState>,
    ator: Ator,
    Json(input): Json<IaGerarInput>,
) -> Result<Json<IaGeracao>, AppError> {
    Ok(Json(svc(&s)?.gerar(&ator, input).await?))
}

#[derive(Deserialize)]
pub struct ResumoQuery {
    dias: Option<i64>,
}

/// GET /ia/uso/resumo?dias=30 — agregado por provedor p/ painel de consumo.
pub async fn resumo_uso(
    State(s): State<AppState>,
    ator: Ator,
    Query(q): Query<ResumoQuery>,
) -> Result<Json<Vec<IaUsoResumo>>, AppError> {
    Ok(Json(
        svc(&s)?.resumo_uso(&ator, q.dias.unwrap_or(30)).await?,
    ))
}

/// GET /ia/conversas — histórico do funcionário logado.
pub async fn minhas_conversas(
    State(s): State<AppState>,
    ator: Ator,
) -> Result<Json<Vec<IaConversa>>, AppError> {
    Ok(Json(svc(&s)?.minhas_conversas(&ator).await?))
}

/// POST /ia/conversas — abre uma conversa do chat corporativo.
pub async fn nova_conversa(
    State(s): State<AppState>,
    ator: Ator,
    Json(input): Json<IaConversaNova>,
) -> Result<Json<IaConversa>, AppError> {
    Ok(Json(
        svc(&s)?
            .nova_conversa(&ator, prov(&input.provedor)?, &input.modelo, &input.titulo)
            .await?,
    ))
}

/// GET /ia/conversas/{id}/mensagens — linha do tempo da conversa.
pub async fn mensagens(
    State(s): State<AppState>,
    ator: Ator,
    Path(id): Path<i64>,
) -> Result<Json<Vec<IaMensagemRow>>, AppError> {
    Ok(Json(svc(&s)?.mensagens(&ator, id).await?))
}
