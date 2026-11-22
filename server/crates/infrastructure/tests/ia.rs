//! E2E do AI Integration Hub — Postgres real.
//! Regressões de produção:
//!  - `resumo(dias)` 500: make_interval exige `int`, bind i64 falhava
//!    (reproduzir: `SELECT make_interval(days => 30::bigint)` → function does not exist)
//!  - `salvar` 422: CHECK `integracao_categoria_check` sem 'ia'/'google'/'governo'
//!    fazia `garantir` falhar com 23514 → regra → 422.

mod common;

use clarituz_domain::entities::ia::IaUsoNovo;
use clarituz_domain::entities::{AmbienteIntegracao, ProvedorIntegracao};
use clarituz_domain::ports::ia::IaUsoRepository;
use clarituz_domain::ports::{IntegracaoRepository, NovaIntegracao};
use clarituz_infrastructure::repositories::{PgIaUso, PgIntegracaoRepository};
use sqlx::PgPool;

fn uso(provedor: &str, sucesso: bool) -> IaUsoNovo {
    IaUsoNovo {
        idfuncionario: None,
        idconversa: None,
        provedor: provedor.into(),
        modelo: "modelo-x".into(),
        id_provedor: Some("resp_1".into()),
        prompt_tokens: 10,
        completion_tokens: 20,
        latencia_ms: 120,
        custo_estimado_usd: None,
        sucesso,
        erro: if sucesso { None } else { Some("falhou".into()) },
    }
}

#[sqlx::test(migrations = "../../migrations")]
async fn resumo_agrega_por_provedor_na_janela(pool: PgPool) {
    let repo = PgIaUso::new(pool);
    repo.registrar(&uso("openai", true)).await.unwrap();
    repo.registrar(&uso("openai", false)).await.unwrap();
    repo.registrar(&uso("anthropic", true)).await.unwrap();

    let r = repo.resumo(30).await.unwrap();
    assert_eq!(r.len(), 2);
    let oai = r.iter().find(|x| x.provedor == "openai").unwrap();
    assert_eq!(oai.geracoes, 2);
    assert_eq!(oai.sucesso, 1);
    assert_eq!(oai.falhas, 1);
    assert_eq!(oai.prompt_tokens, 20);
    assert_eq!(oai.completion_tokens, 40);
    assert_eq!(oai.latencia_media_ms, Some(120));
}

#[sqlx::test(migrations = "../../migrations")]
async fn categoria_ia_aceita_na_constraint(pool: PgPool) {
    let repo = PgIntegracaoRepository::new(pool);
    for p in [
        ProvedorIntegracao::Openai,
        ProvedorIntegracao::Anthropic,
        ProvedorIntegracao::Xai,
        ProvedorIntegracao::Google,
        ProvedorIntegracao::Serpro,
    ] {
        repo.garantir(&NovaIntegracao {
            provedor: p,
            ambiente: AmbienteIntegracao::Producao,
            criado_por: None,
        })
        .await
        .unwrap_or_else(|e| panic!("{p:?} falhou: {e:?}"));
    }
}
