//! Endpoints de clientes e funcionários.

use crate::http::error::ApiError as AppError;
use crate::http::state::AppState;
use axum::body::Bytes;
use axum::extract::{Path, Query, State};
use axum::http::{header, HeaderMap, HeaderName, StatusCode};
use axum::Json;
use clarituz_application::actor::Ator;
use clarituz_application::dto::{
    AtivoInput, ClienteInput, ClienteInternacionalInput, DocumentoInput, FuncionarioInput,
    FuncionarioUpdate, RegistroInput,
};
use clarituz_domain::entities::{Cliente, ClienteDocumento, Fnrh, Funcionario};
use clarituz_domain::DomainError;
use clarituz_shared::{Page, PageParams};
use serde::Deserialize;

// ---------------------------------------------------------------------------
// clientes
// ---------------------------------------------------------------------------

#[derive(Debug, Deserialize)]
pub struct ClientesQuery {
    #[serde(flatten)]
    pub page: PageParams,
    pub busca: Option<String>,
    #[serde(default)]
    pub apenas_ativos: bool,
    #[serde(default)]
    pub apenas_internacionais: bool,
}

pub async fn listar_clientes(
    State(s): State<AppState>,
    _ator: Ator,
    Query(q): Query<ClientesQuery>,
) -> Result<Json<Page<Cliente>>, AppError> {
    Ok(Json(
        s.services
            .clientes
            .listar(q.busca, q.apenas_ativos, q.apenas_internacionais, q.page)
            .await?,
    ))
}

pub async fn buscar_cliente(
    State(s): State<AppState>,
    _ator: Ator,
    Path(id): Path<i64>,
) -> Result<Json<Cliente>, AppError> {
    Ok(Json(s.services.clientes.buscar(id).await?))
}

pub async fn criar_cliente(
    State(s): State<AppState>,
    ator: Ator,
    Json(body): Json<ClienteInput>,
) -> Result<(axum::http::StatusCode, Json<Cliente>), AppError> {
    let c = s.services.clientes.criar(&ator, body).await?;
    Ok((axum::http::StatusCode::CREATED, Json(c)))
}

#[derive(Debug, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct ClienteProvisorioInput {
    nome: String,
}

pub async fn criar_cliente_provisorio(
    State(s): State<AppState>,
    ator: Ator,
    Json(body): Json<ClienteProvisorioInput>,
) -> Result<(StatusCode, Json<Cliente>), AppError> {
    let cliente = s
        .services
        .clientes
        .criar_provisorio(&ator, &body.nome)
        .await?;
    Ok((StatusCode::CREATED, Json(cliente)))
}

pub async fn criar_cliente_internacional(
    State(s): State<AppState>,
    ator: Ator,
    Json(body): Json<ClienteInternacionalInput>,
) -> Result<(StatusCode, Json<Cliente>), AppError> {
    let cliente = s.services.clientes.criar_internacional(&ator, body).await?;
    Ok((StatusCode::CREATED, Json(cliente)))
}

pub async fn atualizar_cliente(
    State(s): State<AppState>,
    ator: Ator,
    Path(id): Path<i64>,
    Json(body): Json<ClienteInput>,
) -> Result<Json<Cliente>, AppError> {
    Ok(Json(s.services.clientes.atualizar(&ator, id, body).await?))
}

pub async fn status_cliente(
    State(s): State<AppState>,
    ator: Ator,
    Path(id): Path<i64>,
    Json(body): Json<AtivoInput>,
) -> Result<Json<Cliente>, AppError> {
    Ok(Json(
        s.services
            .clientes
            .definir_ativo(&ator, id, body.ativo)
            .await?,
    ))
}

/// `DELETE /clientes/{id}` — exclui o cliente (admin) e apaga foto/scans do
/// object store. Falha (409) quando há reservas ou fichas FNRH.
pub async fn remover_cliente(
    State(s): State<AppState>,
    ator: Ator,
    Path(id): Path<i64>,
) -> Result<StatusCode, AppError> {
    let chaves = s.services.clientes.remover(&ator, id).await?;
    for k in chaves {
        s.store.delete(&k).await.ok();
    }
    Ok(StatusCode::NO_CONTENT)
}

/// Foto do cliente (recepção): imagem cruda no body, `Content-Type: image/*`,
/// ≤ 4 MB. Persiste na chave `clientes/{id}.{ext}` do object store e registra o caminho.
pub async fn upload_foto_cliente(
    State(s): State<AppState>,
    ator: Ator,
    Path(id): Path<i64>,
    headers: HeaderMap,
    body: Bytes,
) -> Result<StatusCode, AppError> {
    let content_type = headers
        .get(header::CONTENT_TYPE)
        .and_then(|v| v.to_str().ok())
        .unwrap_or("");
    if !content_type.starts_with("image/") {
        return Err(DomainError::validacao("Envie uma imagem (png, jpg ou webp).").into());
    }
    if body.is_empty() || body.len() > 4 * 1024 * 1024 {
        return Err(DomainError::validacao("Imagem vazia ou maior que 4 MB.").into());
    }
    s.services.clientes.buscar(id).await?;
    let anterior = s.services.clientes.foto_caminho(id).await?;

    let ext = content_type
        .strip_prefix("image/")
        .map_or_else(|| "bin".into(), |e| e.replace("jpeg", "jpg"));
    let key = format!("clientes/{id}.{ext}");
    s.store.put(&key, &body, content_type).await?;

    s.services.clientes.definir_foto(&ator, id, &key).await?;
    if let Some(antigo) = anterior.filter(|a| a != &key) {
        s.store.delete(&antigo).await.ok();
    }
    Ok(StatusCode::CREATED)
}

/// Serve a foto do cliente — `404` quando não cadastrada.
pub async fn foto_cliente(
    State(s): State<AppState>,
    _ator: Ator,
    Path(id): Path<i64>,
) -> Result<([(HeaderName, String); 2], Vec<u8>), AppError> {
    let Some(caminho) = s.services.clientes.foto_caminho(id).await? else {
        return Err(DomainError::nao_encontrado("Cliente não possui foto.").into());
    };
    let bytes =
        s.store.get(&caminho).await?.ok_or_else(|| {
            DomainError::nao_encontrado("Arquivo de foto não encontrado no storage.")
        })?;
    let mime = match caminho.rsplit('.').next() {
        Some("png") => "image/png",
        Some("jpg" | "jpeg") => "image/jpeg",
        Some("webp") => "image/webp",
        _ => "application/octet-stream",
    };
    Ok((
        [
            (header::CONTENT_TYPE, mime.to_string()),
            (header::CACHE_CONTROL, "private, max-age=60".into()),
        ],
        bytes,
    ))
}

/// Remove a foto do cliente (coluna + arquivo no storage).
pub async fn remover_foto_cliente(
    State(s): State<AppState>,
    ator: Ator,
    Path(id): Path<i64>,
) -> Result<StatusCode, AppError> {
    let anterior = s.services.clientes.remover_foto(&ator, id).await?;
    s.store.delete(&anterior).await.ok();
    Ok(StatusCode::NO_CONTENT)
}

// ---------------------------------------------------------------------------
// documentos de identidade do cliente
// ---------------------------------------------------------------------------

pub async fn listar_documentos(
    State(s): State<AppState>,
    _ator: Ator,
    Path(id): Path<i64>,
) -> Result<Json<Vec<ClienteDocumento>>, AppError> {
    Ok(Json(s.services.documentos.listar(id).await?))
}

pub async fn criar_documento(
    State(s): State<AppState>,
    ator: Ator,
    Path(id): Path<i64>,
    Json(body): Json<DocumentoInput>,
) -> Result<(StatusCode, Json<ClienteDocumento>), AppError> {
    let d = s.services.documentos.criar(&ator, id, body).await?;
    Ok((StatusCode::CREATED, Json(d)))
}

pub async fn atualizar_documento(
    State(s): State<AppState>,
    ator: Ator,
    Path(id): Path<i64>,
    Json(body): Json<DocumentoInput>,
) -> Result<Json<ClienteDocumento>, AppError> {
    Ok(Json(
        s.services.documentos.atualizar(&ator, id, body).await?,
    ))
}

/// Exclui o documento e apaga o arquivo de scan, se houver.
pub async fn remover_documento(
    State(s): State<AppState>,
    ator: Ator,
    Path(id): Path<i64>,
) -> Result<StatusCode, AppError> {
    if let Some(scan) = s.services.documentos.remover(&ator, id).await? {
        s.store.delete(&scan).await.ok();
    }
    Ok(StatusCode::NO_CONTENT)
}

/// Scan do documento (imagem cruda no body, `Content-Type: image/*`, ≤ 4 MB).
/// Persiste na chave `documentos/{id}.{ext}` do object store e registra o caminho.
pub async fn upload_scan_documento(
    State(s): State<AppState>,
    ator: Ator,
    Path(id): Path<i64>,
    headers: HeaderMap,
    body: Bytes,
) -> Result<StatusCode, AppError> {
    let content_type = headers
        .get(header::CONTENT_TYPE)
        .and_then(|v| v.to_str().ok())
        .unwrap_or("");
    if !content_type.starts_with("image/") {
        return Err(DomainError::validacao("Envie uma imagem (png, jpg ou webp).").into());
    }
    if body.is_empty() || body.len() > 4 * 1024 * 1024 {
        return Err(DomainError::validacao("Imagem vazia ou maior que 4 MB.").into());
    }
    s.services.documentos.buscar(id).await?;
    let anterior = s.services.documentos.scan_caminho(id).await?;
    let ext = content_type
        .strip_prefix("image/")
        .map_or_else(|| "bin".into(), |e| e.replace("jpeg", "jpg"));
    let key = format!("documentos/{id}.{ext}");
    s.store.put(&key, &body, content_type).await?;

    s.services.documentos.definir_scan(&ator, id, &key).await?;
    if let Some(antigo) = anterior.filter(|a| a != &key) {
        s.store.delete(&antigo).await.ok();
    }
    Ok(StatusCode::CREATED)
}

/// Serve o scan do documento — `404` quando não digitalizado.
pub async fn scan_documento(
    State(s): State<AppState>,
    _ator: Ator,
    Path(id): Path<i64>,
) -> Result<([(HeaderName, String); 2], Vec<u8>), AppError> {
    let Some(caminho) = s.services.documentos.scan_caminho(id).await? else {
        return Err(DomainError::nao_encontrado("Documento não possui scan.").into());
    };
    let bytes =
        s.store.get(&caminho).await?.ok_or_else(|| {
            DomainError::nao_encontrado("Arquivo de scan não encontrado no storage.")
        })?;
    let mime = match caminho.rsplit('.').next() {
        Some("png") => "image/png",
        Some("jpg" | "jpeg") => "image/jpeg",
        Some("webp") => "image/webp",
        _ => "application/octet-stream",
    };
    Ok((
        [
            (header::CONTENT_TYPE, mime.to_string()),
            (header::CACHE_CONTROL, "private, max-age=60".into()),
        ],
        bytes,
    ))
}

/// Remove apenas o scan do documento (mantém os dados).
pub async fn remover_scan_documento(
    State(s): State<AppState>,
    ator: Ator,
    Path(id): Path<i64>,
) -> Result<StatusCode, AppError> {
    let anterior = s.services.documentos.remover_scan(&ator, id).await?;
    s.store.delete(&anterior).await.ok();
    Ok(StatusCode::NO_CONTENT)
}

/// Arquivo digital do hóspede — FNRHs emitidas em todas as estadias.
pub async fn fnrh_cliente(
    State(s): State<AppState>,
    _ator: Ator,
    Path(id): Path<i64>,
) -> Result<Json<Vec<Fnrh>>, AppError> {
    Ok(Json(s.services.reservas.listar_fnrh_cliente(id).await?))
}

// ---------------------------------------------------------------------------
// funcionários
// ---------------------------------------------------------------------------

#[derive(Debug, Deserialize)]
pub struct FuncionariosQuery {
    #[serde(flatten)]
    pub page: PageParams,
    #[serde(default)]
    pub apenas_ativos: bool,
}

pub async fn listar_funcionarios(
    State(s): State<AppState>,
    ator: Ator,
    Query(q): Query<FuncionariosQuery>,
) -> Result<Json<Page<Funcionario>>, AppError> {
    Ok(Json(
        s.services
            .funcionarios
            .listar_contas(&ator, q.apenas_ativos, q.page)
            .await?,
    ))
}

pub async fn buscar_funcionario(
    State(s): State<AppState>,
    ator: Ator,
    Path(id): Path<i64>,
) -> Result<Json<Funcionario>, AppError> {
    ator.exigir_gerencial()?;
    Ok(Json(s.services.funcionarios.buscar(id).await?))
}

pub async fn criar_funcionario(
    State(s): State<AppState>,
    ator: Ator,
    Json(body): Json<FuncionarioInput>,
) -> Result<(axum::http::StatusCode, Json<Funcionario>), AppError> {
    let f = s.services.funcionarios.criar(&ator, body).await?;
    Ok((axum::http::StatusCode::CREATED, Json(f)))
}

pub async fn criar_contador(
    State(s): State<AppState>,
    ator: Ator,
    Json(body): Json<RegistroInput>,
) -> Result<(StatusCode, Json<Funcionario>), AppError> {
    let conta = s.services.funcionarios.criar_contador(&ator, body).await?;
    Ok((StatusCode::CREATED, Json(conta)))
}

pub async fn atualizar_funcionario(
    State(s): State<AppState>,
    ator: Ator,
    Path(id): Path<i64>,
    Json(body): Json<FuncionarioUpdate>,
) -> Result<Json<Funcionario>, AppError> {
    Ok(Json(
        s.services.funcionarios.atualizar(&ator, id, body).await?,
    ))
}

pub async fn status_funcionario(
    State(s): State<AppState>,
    ator: Ator,
    Path(id): Path<i64>,
    Json(body): Json<AtivoInput>,
) -> Result<Json<Funcionario>, AppError> {
    Ok(Json(
        s.services
            .funcionarios
            .definir_ativo(&ator, id, body.ativo)
            .await?,
    ))
}

/// `DELETE /funcionarios/{id}` — exclui o funcionário (admin). Vedado excluir
/// a si mesmo; falha (409) quando há histórico de ações/reservas.
pub async fn remover_funcionario(
    State(s): State<AppState>,
    ator: Ator,
    Path(id): Path<i64>,
) -> Result<StatusCode, AppError> {
    s.services.funcionarios.remover(&ator, id).await?;
    Ok(StatusCode::NO_CONTENT)
}

// ---------------------------------------------------------------------------
// cargos — título + nível de acesso dos funcionários
// ---------------------------------------------------------------------------

#[derive(Debug, Deserialize)]
pub struct CargosQuery {
    #[serde(default)]
    pub apenas_ativos: bool,
}

/// `GET /cargos` — autenticado: alimenta o select do formulário de
/// funcionário e a tela de gerenciamento (admin).
pub async fn listar_cargos(
    State(s): State<AppState>,
    _ator: Ator,
    Query(q): Query<CargosQuery>,
) -> Result<Json<Vec<clarituz_domain::entities::Cargo>>, AppError> {
    Ok(Json(s.services.cargos.listar(q.apenas_ativos).await?))
}

/// `POST /cargos` — cria cargo (admin).
pub async fn criar_cargo(
    State(s): State<AppState>,
    ator: Ator,
    Json(body): Json<clarituz_application::services::cargos::CargoInput>,
) -> Result<(StatusCode, Json<clarituz_domain::entities::Cargo>), AppError> {
    let c = s.services.cargos.criar(&ator, body).await?;
    Ok((StatusCode::CREATED, Json(c)))
}

/// `PUT /cargos/{id}` — edita cargo (admin). Cargos-base não mudam de nível.
pub async fn atualizar_cargo(
    State(s): State<AppState>,
    ator: Ator,
    Path(id): Path<i64>,
    Json(body): Json<clarituz_application::services::cargos::CargoUpdate>,
) -> Result<Json<clarituz_domain::entities::Cargo>, AppError> {
    Ok(Json(s.services.cargos.atualizar(&ator, id, body).await?))
}

/// `DELETE /cargos/{id}` — remove cargo (admin). Vedado para cargos-base;
/// 409 quando há funcionários vinculados.
pub async fn remover_cargo(
    State(s): State<AppState>,
    ator: Ator,
    Path(id): Path<i64>,
) -> Result<StatusCode, AppError> {
    s.services.cargos.remover(&ator, id).await?;
    Ok(StatusCode::NO_CONTENT)
}
