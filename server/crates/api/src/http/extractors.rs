use crate::http::state::AppState;
use axum::extract::FromRequestParts;
use axum::http::request::Parts;
use axum::http::{header, StatusCode};
use axum::response::{IntoResponse, Response};
use axum::Json;
use clarituz_application::actor::{Ator, AtorBasico, RequestCtx};
use clarituz_domain::enums::NivelAcesso;
use clarituz_domain::{DomainError, TokenClaims};
use serde_json::json;

fn unauthorized(msg: &str) -> Response {
    (
        StatusCode::UNAUTHORIZED,
        Json(json!({"erro": {"codigo": "NAO_AUTENTICADO", "mensagem": msg}})),
    )
        .into_response()
}

#[allow(clippy::result_large_err)] // `Response` é o `Rejection` fixado pelo trait
fn claims_autenticadas(parts: &Parts, state: &AppState) -> Result<TokenClaims, Response> {
    let token = parts
        .headers
        .get(header::AUTHORIZATION)
        .and_then(|v| v.to_str().ok())
        .and_then(|v| v.strip_prefix("Bearer "))
        .ok_or_else(|| unauthorized("Token ausente."))?;

    state
        .issuer
        .validar(token)
        .map_err(|_| unauthorized("Token inválido ou expirado."))
}

#[allow(clippy::result_large_err)]
fn ator_do_crm(claims: TokenClaims) -> Result<Ator, Response> {
    if claims.iss != TokenClaims::EMISSOR_CRM || claims.nivel == NivelAcesso::Contador.as_i16() {
        return Err(domain_response(DomainError::proibido(
            "Esta conta acessa apenas o Portal contábil.",
        )));
    }
    ator_das_claims(claims)
}

#[allow(clippy::result_large_err)]
fn ator_das_claims(claims: TokenClaims) -> Result<Ator, Response> {
    let id = claims
        .sub
        .parse::<i64>()
        .map_err(|_| unauthorized("Token inválido ou expirado."))?;

    Ok(Ator {
        id,
        login: claims.login,
        nome: claims.nome,
        nivel: NivelAcesso::from_i16(claims.nivel),
        financeiro: claims.financeiro,
    })
}

#[allow(clippy::result_large_err)]
async fn contador_ativo(claims: TokenClaims, state: &AppState) -> Result<Ator, Response> {
    let nivel = NivelAcesso::Contador.as_i16();
    if claims.iss != TokenClaims::EMISSOR_CONTABIL || claims.nivel != nivel {
        return Err(domain_response(DomainError::proibido(
            "Acesso reservado a contas contábeis.",
        )));
    }
    let ator = ator_das_claims(claims)?;
    let conta = state
        .services
        .auth
        .me(ator.id)
        .await
        .map_err(resposta_app)?;
    if !conta.ativo || conta.nivel != nivel {
        return Err(domain_response(DomainError::proibido(
            "Acesso contábil inativo.",
        )));
    }
    Ok(ator)
}

fn resposta_app(e: clarituz_application::AppError) -> Response {
    crate::http::error::ApiError::from(e).into_response()
}

/// Acesso aos relatórios de uma conta contábil ativa com identidade aprovada.
pub struct AcessoContabil;

impl FromRequestParts<AppState> for AcessoContabil {
    type Rejection = Response;

    async fn from_request_parts(
        parts: &mut Parts,
        state: &AppState,
    ) -> Result<Self, Self::Rejection> {
        let ator = contador_ativo(claims_autenticadas(parts, state)?, state).await?;
        let verificacao = state
            .services
            .verificacao
            .as_ref()
            .ok_or_else(verificacao_pendente)?
            .minha(&ator)
            .await
            .map_err(resposta_app)?;
        if !verificacao.aprovada {
            return Err(verificacao_pendente());
        }
        Ok(Self)
    }
}

fn verificacao_pendente() -> Response {
    (
        StatusCode::FORBIDDEN,
        Json(json!({"erro": {
            "codigo": "VERIFICACAO_PENDENTE",
            "mensagem": "Verificação de identidade pendente — conclua o KYC para continuar."
        }})),
    )
        .into_response()
}

/// `Ator` = JWT válido + portão Didit (quando a integração exige).
/// Rotas que o funcionário bloqueado ainda precisa acessar usam
/// `AtorBasico` (só o JWT).
impl FromRequestParts<AppState> for Ator {
    type Rejection = Response;

    async fn from_request_parts(
        parts: &mut Parts,
        state: &AppState,
    ) -> Result<Self, Self::Rejection> {
        let ator = ator_do_crm(claims_autenticadas(parts, state)?)?;
        if let Some(v) = &state.services.verificacao {
            if !v.acesso_permitido(ator.id, ator.is_admin()).await {
                return Err(verificacao_pendente());
            }
        }
        Ok(ator)
    }
}

/// Apenas JWT — portão Didit não se aplica (self-service da verificação).
impl FromRequestParts<AppState> for AtorBasico {
    type Rejection = Response;

    async fn from_request_parts(
        parts: &mut Parts,
        state: &AppState,
    ) -> Result<Self, Self::Rejection> {
        let claims = claims_autenticadas(parts, state)?;
        let ator = if claims.iss == TokenClaims::EMISSOR_CONTABIL {
            contador_ativo(claims, state).await?
        } else {
            ator_do_crm(claims)?
        };
        Ok(Self(ator))
    }
}

impl FromRequestParts<AppState> for RequestCtx {
    type Rejection = std::convert::Infallible;

    fn from_request_parts(
        parts: &mut Parts,
        _state: &AppState,
    ) -> impl std::future::Future<Output = Result<Self, Self::Rejection>> {
        let ip = parts
            .headers
            .get("x-forwarded-for")
            .and_then(|v| v.to_str().ok())
            .and_then(|v| v.split(',').next())
            .map(|s| s.trim().to_string())
            .or_else(|| {
                parts
                    .extensions
                    .get::<axum::extract::ConnectInfo<std::net::SocketAddr>>()
                    .map(|c| c.0.ip().to_string())
            });
        let user_agent = parts
            .headers
            .get(header::USER_AGENT)
            .and_then(|v| v.to_str().ok())
            .map(|s| s.chars().take(255).collect());
        std::future::ready(Ok(RequestCtx { ip, user_agent }))
    }
}

#[allow(dead_code)]
pub fn domain_response(e: DomainError) -> Response {
    crate::http::error::ApiError::from(e).into_response()
}
