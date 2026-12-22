use axum::http::StatusCode;
use axum::response::{IntoResponse, Response};
use axum::Json;
use clarituz_application::AppError;
use clarituz_domain::DomainError;
use serde_json::json;

#[derive(Debug)]
pub struct ApiError(pub AppError);

impl From<AppError> for ApiError {
    fn from(e: AppError) -> Self {
        Self(e)
    }
}

impl From<DomainError> for ApiError {
    fn from(e: DomainError) -> Self {
        Self(e.into())
    }
}

impl IntoResponse for ApiError {
    fn into_response(self) -> Response {
        let (status, mensagem) = match self.0.domain() {
            DomainError::Validacao(m) => (StatusCode::BAD_REQUEST, m.clone()),
            DomainError::NaoEncontrado(m) => (StatusCode::NOT_FOUND, m.clone()),
            DomainError::Conflito(m) => (StatusCode::CONFLICT, m.clone()),
            e @ DomainError::CpfJaCadastrado => (StatusCode::CONFLICT, e.to_string()),
            DomainError::RegraNegocio(m) => (StatusCode::UNPROCESSABLE_ENTITY, m.clone()),
            DomainError::Proibido(m) => (StatusCode::FORBIDDEN, m.clone()),
            DomainError::NaoAutenticado(m) => (StatusCode::UNAUTHORIZED, m.clone()),
            DomainError::Infra => (
                StatusCode::INTERNAL_SERVER_ERROR,
                "Erro interno. Tente novamente.".to_string(),
            ),
        };

        let body = json!({
            "erro": {
                "codigo": self.0.code(),
                "mensagem": mensagem,
            }
        });
        (status, Json(body)).into_response()
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use axum::body::to_bytes;

    #[tokio::test]
    async fn resposta_cpf_duplicado_tem_codigo_estavel_sem_dados_do_cliente() {
        let resposta = ApiError::from(DomainError::CpfJaCadastrado).into_response();
        assert_eq!(resposta.status(), StatusCode::CONFLICT);
        let body = to_bytes(resposta.into_body(), 1024).await.unwrap();
        let retorno: serde_json::Value = serde_json::from_slice(&body).unwrap();
        assert_eq!(
            retorno,
            json!({
                "erro": {
                    "codigo": "CPF_JA_CADASTRADO",
                    "mensagem": "CPF já cadastrado. Use a busca para localizar o cadastro existente."
                }
            })
        );
    }
}
