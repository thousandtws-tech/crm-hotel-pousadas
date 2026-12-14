use crate::http::{error::ApiError, extractors::AcessoContabil, state::AppState};
use axum::body::Body;
use axum::extract::{Path, Query, State};
use axum::http::header;
use axum::response::{IntoResponse, Response};
use axum::Json;
use chrono::NaiveDate;
use clarituz_application::services::fiscal::FiscalService;
use clarituz_domain::DomainError;
use rust_decimal::Decimal;
use serde::{Deserialize, Serialize};

#[derive(Deserialize)]
pub struct Periodo {
    inicio: NaiveDate,
    fim: NaiveDate,
}

impl Periodo {
    fn validar(&self) -> Result<(), ApiError> {
        if !(0..=365).contains(&(self.fim - self.inicio).num_days()) {
            return Err(DomainError::validacao("Selecione um período de até 366 dias.").into());
        }
        Ok(())
    }
}

const PRIVADO: [(header::HeaderName, &str); 1] = [(header::CACHE_CONTROL, "private, no-store")];

pub async fn dre(
    State(s): State<AppState>,
    _: AcessoContabil,
    Query(periodo): Query<Periodo>,
) -> Result<impl IntoResponse, ApiError> {
    periodo.validar()?;
    let dre = s
        .services
        .tesouraria
        .dre(Some(periodo.inicio), Some(periodo.fim))
        .await?;
    Ok((PRIVADO, Json(dre)))
}

pub async fn fluxo_caixa(
    State(s): State<AppState>,
    _: AcessoContabil,
    Query(periodo): Query<Periodo>,
) -> Result<impl IntoResponse, ApiError> {
    periodo.validar()?;
    let fluxo = s
        .services
        .tesouraria
        .fluxo_caixa(Some(periodo.inicio), Some(periodo.fim))
        .await?;
    Ok((PRIVADO, Json(fluxo)))
}

#[derive(Deserialize)]
pub struct FiltroNotas {
    #[serde(flatten)]
    periodo: Periodo,
    #[serde(default)]
    canceladas: bool,
    pagina: Option<i64>,
}

#[derive(Serialize)]
struct NotaContabil {
    id: i64,
    numero: Option<String>,
    competencia: Option<NaiveDate>,
    valor: Decimal,
}

#[derive(Serialize)]
struct NotasContabeis {
    items: Vec<NotaContabil>,
    total: i64,
}

fn fiscal(s: &AppState) -> Result<&FiscalService, ApiError> {
    s.services
        .fiscal
        .as_deref()
        .ok_or_else(|| DomainError::regra("A consulta de notas fiscais está indisponível.").into())
}

pub async fn notas(
    State(s): State<AppState>,
    _: AcessoContabil,
    Query(filtro): Query<FiltroNotas>,
) -> Result<impl IntoResponse, ApiError> {
    filtro.periodo.validar()?;
    let (docs, total) = fiscal(&s)?
        .notas_contabeis(
            filtro.periodo.inicio,
            filtro.periodo.fim,
            filtro.canceladas,
            filtro.pagina.unwrap_or(1).clamp(1, 1_000_000),
        )
        .await?;
    let items = docs
        .into_iter()
        .map(|d| NotaContabil {
            id: d.id,
            numero: d.numero_nota,
            competencia: d.competencia,
            valor: d.valor_total,
        })
        .collect();
    Ok((PRIVADO, Json(NotasContabeis { items, total })))
}

pub async fn arquivo(
    State(s): State<AppState>,
    _: AcessoContabil,
    Path((id, tipo)): Path<(i64, String)>,
) -> Result<Response, ApiError> {
    let mime = match tipo.as_str() {
        "pdf" => "application/pdf",
        "xml" => "application/xml",
        _ => return Err(DomainError::validacao("Formato de arquivo inválido.").into()),
    };
    let (bytes, _) = fiscal(&s)?.arquivo_contabil(id, &tipo).await?;
    Ok((
        [
            (header::CONTENT_TYPE, mime.to_string()),
            (
                header::CONTENT_DISPOSITION,
                format!("attachment; filename=\"nfse-{id}.{tipo}\""),
            ),
            (header::CACHE_CONTROL, "private, no-store".to_string()),
        ],
        Body::from(bytes),
    )
        .into_response())
}
