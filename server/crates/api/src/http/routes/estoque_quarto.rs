use crate::http::{error::ApiError, state::AppState};
use axum::{
    extract::{Path, State},
    Json,
};
use chrono::{DateTime, Utc};
use clarituz_application::actor::Ator;
use clarituz_domain::DomainError;
use serde::{Deserialize, Serialize};
use sqlx::FromRow;
use uuid::Uuid;

#[derive(Serialize, FromRow)]
pub struct Quarto {
    id: i64,
    nome: String,
    numero: i32,
    faltando: i64,
}

#[derive(Serialize, FromRow)]
pub struct Item {
    id: i64,
    nome: String,
    saldo: Option<i32>,
    meta: Option<i32>,
}

#[derive(Serialize, FromRow)]
pub struct Movimento {
    operacao: Uuid,
    item: String,
    tipo: String,
    delta: i32,
    quantidade: i32,
    outro_quarto: Option<String>,
    motivo: String,
    responsavel: String,
    criado_em: DateTime<Utc>,
}

#[derive(Deserialize)]
pub struct Configuracao {
    meta: i32,
}

#[derive(Deserialize)]
pub struct EntradaMovimento {
    operacao: Uuid,
    iditem: i64,
    iddestino: Option<i64>,
    tipo: String,
    quantidade: i32,
    motivo: Option<String>,
}

#[allow(clippy::needless_pass_by_value)]
fn db_error(error: sqlx::Error) -> ApiError {
    if let sqlx::Error::Database(ref db) = error {
        match db.code().as_deref() {
            Some("P0002") => return DomainError::nao_encontrado(db.message()).into(),
            Some("22023") => return DomainError::validacao(db.message()).into(),
            Some("23505") => {
                return DomainError::conflito("Operação já registrada com outros dados.").into()
            }
            _ => {}
        }
    }
    tracing::error!(%error, "falha no estoque por acomodação");
    DomainError::Infra.into()
}

pub async fn quartos(
    State(s): State<AppState>,
    _ator: Ator,
) -> Result<Json<Vec<Quarto>>, ApiError> {
    let quartos = sqlx::query_as(
        "SELECT a.id, a.nome, a.numero,
           count(eq.iditem) FILTER (WHERE e.ativo AND eq.saldo < eq.meta) AS faltando
         FROM acomodacao a LEFT JOIN estoque_quarto eq ON eq.idquarto=a.id
         LEFT JOIN estoque e ON e.id=eq.iditem WHERE a.ativo
         GROUP BY a.id ORDER BY a.numero",
    )
    .fetch_all(&s.pool)
    .await
    .map_err(db_error)?;
    Ok(Json(quartos))
}

pub async fn itens(
    State(s): State<AppState>,
    _ator: Ator,
    Path(quarto): Path<i64>,
) -> Result<Json<Vec<Item>>, ApiError> {
    let itens = sqlx::query_as(
        "SELECT e.id,e.nome,eq.saldo,eq.meta FROM acomodacao a CROSS JOIN estoque e
         LEFT JOIN estoque_quarto eq ON eq.iditem=e.id AND eq.idquarto=a.id
         WHERE a.id=$1 AND a.ativo AND e.ativo ORDER BY e.nome",
    )
    .bind(quarto)
    .fetch_all(&s.pool)
    .await
    .map_err(db_error)?;
    Ok(Json(itens))
}

pub async fn configurar(
    State(s): State<AppState>,
    ator: Ator,
    Path((quarto, item)): Path<(i64, i64)>,
    Json(entrada): Json<Configuracao>,
) -> Result<axum::http::StatusCode, ApiError> {
    ator.exigir_gerencial()?;
    if entrada.meta < 0 {
        return Err(DomainError::validacao("A quantidade esperada não pode ser negativa.").into());
    }
    let aplicado = sqlx::query(
        "INSERT INTO estoque_quarto(idquarto,iditem,meta)
         SELECT a.id,e.id,$3 FROM acomodacao a CROSS JOIN estoque e
         WHERE a.id=$1 AND e.id=$2 AND a.ativo AND e.ativo
         ON CONFLICT(idquarto,iditem) DO UPDATE SET meta=EXCLUDED.meta",
    )
    .bind(quarto)
    .bind(item)
    .bind(entrada.meta)
    .execute(&s.pool)
    .await
    .map_err(db_error)?;
    if aplicado.rows_affected() == 0 {
        return Err(DomainError::nao_encontrado("Quarto ou item ativo não encontrado.").into());
    }
    Ok(axum::http::StatusCode::NO_CONTENT)
}

pub async fn historico(
    State(s): State<AppState>,
    _ator: Ator,
    Path(quarto): Path<i64>,
) -> Result<Json<Vec<Movimento>>, ApiError> {
    let movimentos = sqlx::query_as(
        "SELECT m.operacao,e.nome AS item,m.tipo,
                CASE WHEN m.iddestino=$1 THEN -m.delta ELSE m.delta END AS delta,
                m.quantidade,a.nome AS outro_quarto,m.motivo,f.nome AS responsavel,m.criado_em
         FROM estoque_quarto_movimento m JOIN estoque e ON e.id=m.iditem
         JOIN funcionario f ON f.id=m.idfuncionario
         LEFT JOIN acomodacao a ON a.id=CASE WHEN m.idquarto=$1 THEN m.iddestino ELSE m.idquarto END
         WHERE m.idquarto=$1 OR m.iddestino=$1 ORDER BY m.criado_em DESC,m.operacao LIMIT 100",
    )
    .bind(quarto)
    .fetch_all(&s.pool)
    .await
    .map_err(db_error)?;
    Ok(Json(movimentos))
}

pub async fn movimentar(
    State(s): State<AppState>,
    ator: Ator,
    Path(quarto): Path<i64>,
    Json(e): Json<EntradaMovimento>,
) -> Result<axum::http::StatusCode, ApiError> {
    sqlx::query("SELECT registrar_estoque_quarto($1,$2,$3,$4,$5,$6,$7,$8)")
        .bind(e.operacao)
        .bind(quarto)
        .bind(e.iddestino)
        .bind(e.iditem)
        .bind(e.tipo)
        .bind(e.quantidade)
        .bind(e.motivo)
        .bind(ator.id)
        .execute(&s.pool)
        .await
        .map_err(db_error)?;
    Ok(axum::http::StatusCode::NO_CONTENT)
}
