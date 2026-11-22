//! Integrações de pagamento — catálogo, configuração, teste de conexão,
//! habilitação, provedor padrão e eventos de webhook (admin-only).
//!
//! Segredos nunca saem pela API: `segredos.campos` expõe apenas o mapa
//! campo→configurado. `services.integracoes` é `None` sem
//! `INTEGRACOES_MASTER_KEY` — 503 explícito em vez de cofre improvisado.

use crate::http::error::ApiError as AppError;
use crate::http::state::AppState;
use axum::extract::{Path, Query, State};
use axum::http::StatusCode;
use axum::response::Redirect;
use axum::Json;
use clarituz_application::actor::Ator;
use clarituz_application::dto::{
    EmailTesteInput, GoogleOauthIniciarInput, HabilitacaoInput, MensagemTesteInput,
    SalvarIntegracaoInput,
};
use clarituz_application::services::integracoes::TesteConexaoOutput;
use clarituz_application::services::IntegracoesService;
use clarituz_domain::entities::{AmbienteIntegracao, ProvedorIntegracao};
use clarituz_domain::ports::{EventoIntegracaoView, IntegracaoView};
use clarituz_domain::DomainError;
use std::sync::Arc;

fn svc(s: &AppState) -> Result<&Arc<IntegracoesService>, AppError> {
    s.services
        .integracoes
        .as_ref()
        .ok_or_else(|| DomainError::regra("Módulo de integrações não configurado.").into())
}

fn par(
    provedor: &str,
    ambiente: &str,
) -> Result<(ProvedorIntegracao, AmbienteIntegracao), AppError> {
    let p = ProvedorIntegracao::parse(provedor)
        .ok_or_else(|| DomainError::nao_encontrado("Provedor desconhecido."))?;
    let a = AmbienteIntegracao::parse(ambiente)
        .ok_or_else(|| DomainError::nao_encontrado("Ambiente desconhecido."))?;
    Ok((p, a))
}

pub async fn listar_integracoes(
    State(s): State<AppState>,
    ator: Ator,
) -> Result<Json<Vec<IntegracaoView>>, AppError> {
    Ok(Json(svc(&s)?.catalogo(&ator).await?))
}

pub async fn detalhe_integracao(
    State(s): State<AppState>,
    ator: Ator,
    Path((provedor, ambiente)): Path<(String, String)>,
) -> Result<Json<IntegracaoView>, AppError> {
    let (p, a) = par(&provedor, &ambiente)?;
    Ok(Json(svc(&s)?.detalhe(&ator, p, a).await?))
}

pub async fn salvar_integracao(
    State(s): State<AppState>,
    ator: Ator,
    Path((provedor, ambiente)): Path<(String, String)>,
    Json(input): Json<SalvarIntegracaoInput>,
) -> Result<Json<IntegracaoView>, AppError> {
    let (p, a) = par(&provedor, &ambiente)?;
    Ok(Json(svc(&s)?.salvar(&ator, p, a, input).await?))
}

pub async fn habilitacao_integracao(
    State(s): State<AppState>,
    ator: Ator,
    Path((provedor, ambiente)): Path<(String, String)>,
    Json(input): Json<HabilitacaoInput>,
) -> Result<Json<IntegracaoView>, AppError> {
    let (p, a) = par(&provedor, &ambiente)?;
    Ok(Json(svc(&s)?.habilitacao(&ator, p, a, input).await?))
}

pub async fn testar_integracao(
    State(s): State<AppState>,
    ator: Ator,
    Path((provedor, ambiente)): Path<(String, String)>,
) -> Result<Json<TesteConexaoOutput>, AppError> {
    let (p, a) = par(&provedor, &ambiente)?;
    Ok(Json(svc(&s)?.testar(&ator, p, a).await?))
}

pub async fn padrao_integracao(
    State(s): State<AppState>,
    ator: Ator,
    Path((provedor, ambiente)): Path<(String, String)>,
) -> Result<StatusCode, AppError> {
    let (p, a) = par(&provedor, &ambiente)?;
    svc(&s)?.definir_padrao(&ator, p, a).await?;
    Ok(StatusCode::NO_CONTENT)
}

pub async fn eventos_integracao(
    State(s): State<AppState>,
    ator: Ator,
    Path((provedor, ambiente)): Path<(String, String)>,
) -> Result<Json<Vec<EventoIntegracaoView>>, AppError> {
    let (p, a) = par(&provedor, &ambiente)?;
    Ok(Json(svc(&s)?.eventos(&ator, p, a, 50).await?))
}

fn zapi_par(ambiente: &str) -> Result<AmbienteIntegracao, AppError> {
    if AmbienteIntegracao::parse(ambiente) != Some(AmbienteIntegracao::Producao) {
        return Err(DomainError::nao_encontrado("Z-API opera apenas em produção.").into());
    }
    Ok(AmbienteIntegracao::Producao)
}

pub async fn zapi_qr(
    State(s): State<AppState>,
    ator: Ator,
    Path(ambiente): Path<String>,
) -> Result<Json<serde_json::Value>, AppError> {
    zapi_par(&ambiente)?;
    Ok(Json(svc(&s)?.zapi_qr(&ator).await?))
}

pub async fn zapi_webhooks(
    State(s): State<AppState>,
    ator: Ator,
    Path(ambiente): Path<String>,
) -> Result<Json<serde_json::Value>, AppError> {
    zapi_par(&ambiente)?;
    let base = s
        .api_base
        .clone()
        .ok_or_else(|| DomainError::regra("PUBLIC_API_URL não configurada."))?;
    Ok(Json(svc(&s)?.zapi_configurar_webhooks(&ator, &base).await?))
}

/// Mensagem de teste única — destinatário explícito, sem retry.
pub async fn zapi_teste(
    State(s): State<AppState>,
    ator: Ator,
    Path(ambiente): Path<String>,
    Json(input): Json<MensagemTesteInput>,
) -> Result<Json<serde_json::Value>, AppError> {
    zapi_par(&ambiente)?;
    Ok(Json(svc(&s)?.zapi_enviar_teste(&ator, &input).await?))
}

/// Logout remoto da sessão — ação explícita do operador.
pub async fn zapi_desconectar(
    State(s): State<AppState>,
    ator: Ator,
    Path(ambiente): Path<String>,
) -> Result<StatusCode, AppError> {
    zapi_par(&ambiente)?;
    svc(&s)?.zapi_desconectar(&ator).await?;
    Ok(StatusCode::NO_CONTENT)
}

fn infobip_par(ambiente: &str) -> Result<AmbienteIntegracao, AppError> {
    if AmbienteIntegracao::parse(ambiente) != Some(AmbienteIntegracao::Producao) {
        return Err(DomainError::nao_encontrado("Infobip opera apenas em produção.").into());
    }
    Ok(AmbienteIntegracao::Producao)
}

pub async fn infobip_teste(
    State(s): State<AppState>,
    ator: Ator,
    Path(ambiente): Path<String>,
    Json(input): Json<MensagemTesteInput>,
) -> Result<Json<serde_json::Value>, AppError> {
    infobip_par(&ambiente)?;
    Ok(Json(svc(&s)?.infobip_enviar_teste(&ator, &input).await?))
}

fn resend_par(ambiente: &str) -> Result<AmbienteIntegracao, AppError> {
    if AmbienteIntegracao::parse(ambiente) != Some(AmbienteIntegracao::Producao) {
        return Err(DomainError::nao_encontrado("Resend opera apenas em produção.").into());
    }
    Ok(AmbienteIntegracao::Producao)
}

/// Domínios da conta Resend — status de verificação DNS exibido no card.
pub async fn resend_dominios(
    State(s): State<AppState>,
    ator: Ator,
    Path(ambiente): Path<String>,
) -> Result<Json<serde_json::Value>, AppError> {
    resend_par(&ambiente)?;
    Ok(Json(svc(&s)?.resend_dominios(&ator).await?))
}

/// Registra o webhook assinado no provedor — o `signing_secret`
/// retornado na criação é selado direto no cofre, nunca sai pela API.
pub async fn resend_webhook(
    State(s): State<AppState>,
    ator: Ator,
    Path(ambiente): Path<String>,
) -> Result<Json<serde_json::Value>, AppError> {
    resend_par(&ambiente)?;
    let base = s
        .api_base
        .clone()
        .ok_or_else(|| DomainError::regra("PUBLIC_API_URL não configurada."))?;
    Ok(Json(
        svc(&s)?.resend_configurar_webhook(&ator, &base).await?,
    ))
}

// ---- Google Hub — OAuth + catálogo de conectores ---------------------

/// Catálogo dos 16 conectores + estado real da conexão (admin).
pub async fn google_conectores(
    State(s): State<AppState>,
    ator: Ator,
) -> Result<Json<serde_json::Value>, AppError> {
    Ok(Json(svc(&s)?.google_conectores(&ator).await?))
}

/// Início do Authorization Code Flow — devolve a URL de consent do
/// Google (state anti-CSRF gravado no servidor, válido por 15 min).
pub async fn google_oauth_iniciar(
    State(s): State<AppState>,
    ator: Ator,
    Json(input): Json<GoogleOauthIniciarInput>,
) -> Result<Json<serde_json::Value>, AppError> {
    let base = s
        .api_base
        .clone()
        .ok_or_else(|| DomainError::regra("PUBLIC_API_URL não configurada."))?;
    Ok(Json(
        svc(&s)?
            .google_oauth_iniciar(&ator, &base, &input.conectores, &input.retorno)
            .await?,
    ))
}

/// Desconexão — revoga no Google (best-effort) e apaga tokens do cofre.
pub async fn google_desconectar(
    State(s): State<AppState>,
    ator: Ator,
) -> Result<StatusCode, AppError> {
    svc(&s)?.google_desconectar(&ator).await?;
    Ok(StatusCode::NO_CONTENT)
}

/// Query do redirect do Google — tudo opcional (falha ≠ 5xx pro navegador).
#[derive(serde::Deserialize)]
pub struct GoogleCallbackQuery {
    code: Option<String>,
    state: Option<String>,
    error: Option<String>,
}

/// Callback público do OAuth — a prova de legitimidade é o `state`
/// gravado no iniciar (anti-CSRF). Sempre redireciona de volta ao
/// retorno salvo (ou `/integracoes` sem retorno) — nunca responde erro
/// HTTP ao navegador vindo do Google.
pub async fn google_oauth_callback(
    State(s): State<AppState>,
    Query(q): Query<GoogleCallbackQuery>,
) -> Redirect {
    let destino = match s.services.integracoes.as_ref() {
        Some(svc) => svc
            .google_oauth_callback(
                s.api_base.as_deref().unwrap_or_default(),
                q.state.as_deref().unwrap_or(""),
                q.code.as_deref().unwrap_or(""),
                q.error.as_deref(),
            )
            .await
            .unwrap_or_else(|_| "/integracoes?google=erro&motivo=interno".into()),
        None => "/integracoes?google=erro&motivo=config".into(),
    };
    Redirect::to(&destino)
}

/// E-mail de teste único — destinatário preso à allowlist da config.
pub async fn resend_teste(
    State(s): State<AppState>,
    ator: Ator,
    Path(ambiente): Path<String>,
    Json(input): Json<EmailTesteInput>,
) -> Result<Json<serde_json::Value>, AppError> {
    resend_par(&ambiente)?;
    Ok(Json(svc(&s)?.resend_enviar_teste(&ator, &input).await?))
}
