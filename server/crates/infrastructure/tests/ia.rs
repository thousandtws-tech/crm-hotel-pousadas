//! E2E do AI Integration Hub — Postgres real.
//! Regressões de produção:
//!  - `resumo(dias)` 500: make_interval exige `int`, bind i64 falhava
//!    (reproduzir: `SELECT make_interval(days => 30::bigint)` → function does not exist)
//!  - `salvar` 422: CHECK `integracao_categoria_check` sem 'ia'/'google'/'governo'
//!    fazia `garantir` falhar com 23514 → regra → 422.

mod common;

use std::sync::Arc;

use clarituz_domain::entities::ia::IaUsoNovo;
use clarituz_domain::entities::{AmbienteIntegracao, ProvedorIntegracao};
use clarituz_domain::ports::ia::{
    IaAgenteRepository, IaExecucaoRepository, IaToolCtx, IaToolRegistry, IaUsoRepository,
    NovoIaAgente,
};
use clarituz_domain::ports::{IntegracaoRepository, NovaIntegracao};
use clarituz_infrastructure::integrations::ia_tools::PgIaToolRegistry;
use clarituz_infrastructure::repositories::{
    PgClienteRepository, PgGovernancaRepository, PgIaAgente, PgIaExecucao, PgIaUso,
    PgIntegracaoRepository, PgReservaRepository,
};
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

// ---------------------------------------------------------------------------
// Fase 2 — Agent Runtime. Migration 0081 semeia os agentes padrão; o Tool
// Registry executa ferramentas reais com args validados por JSON Schema.
// ---------------------------------------------------------------------------

#[sqlx::test(migrations = "../../migrations")]
async fn seed_agentes_padrao_e_ciclo_vida(pool: PgPool) {
    let repo = PgIaAgente::new(pool);
    let agentes = repo.listar().await.unwrap();

    let assistente = agentes.iter().find(|a| a.nome == "assistente").unwrap();
    assert_eq!(assistente.politica_aprovacao, "leitura_livre");
    assert!(assistente.ativo);
    assert!(assistente
        .ferramentas
        .as_array()
        .unwrap()
        .iter()
        .any(|t| t == "reservas.listar"));

    let recepcao = agentes.iter().find(|a| a.nome == "recepcao").unwrap();
    assert_eq!(recepcao.politica_aprovacao, "sempre");
    assert!(recepcao
        .ferramentas
        .as_array()
        .unwrap()
        .iter()
        .any(|t| t == "governanca.tarefas.criar"));

    // Ciclo de vida: desativar persiste e reflete no buscar.
    repo.definir_ativo(recepcao.id, false).await.unwrap();
    assert!(!repo.buscar(recepcao.id).await.unwrap().unwrap().ativo);
}

#[sqlx::test(migrations = "../../migrations")]
async fn execucao_e_aprovacao_persistem(pool: PgPool) {
    let agentes = PgIaAgente::new(pool.clone());
    let id = agentes
        .criar(&NovoIaAgente {
            nome: "agente-teste".into(),
            descricao: String::new(),
            objetivo: String::new(),
            provedor: "openai".into(),
            modelo: String::new(),
            instrucoes: String::new(),
            ferramentas: vec!["reservas.listar".into()],
            limites: serde_json::json!({}),
            politica_aprovacao: "sempre".into(),
            ativo: true,
            criado_por: None,
        })
        .await
        .unwrap();

    let repo = PgIaExecucao::new(pool.clone());
    let ex = repo.abrir(id, None, None, "oi").await.unwrap();
    let tc = repo
        .tool_call_registrar(ex, "reservas.listar", &serde_json::json!({}), "read_only")
        .await
        .unwrap();
    let ap = repo.aprovacao_criar(tc).await.unwrap();
    assert_eq!(repo.aprovacao_pendente(tc).await.unwrap(), Some(ap));

    let pendentes = repo.aprovacoes_pendentes().await.unwrap();
    assert!(pendentes
        .iter()
        .any(|p| p.id == ap && p.ferramenta == "reservas.listar"));

    let idf = sqlx::query_scalar::<_, i64>(
        "INSERT INTO funcionario (nome, login, senha_hash, nivel, cargo_id)
         VALUES ('Admin Teste', 'admin.ia.teste', 'x', 3,
                 (SELECT id FROM cargo ORDER BY nivel DESC LIMIT 1)) RETURNING id",
    )
    .fetch_one(&pool)
    .await
    .unwrap();
    repo.aprovacao_decidir(ap, "aprovada", idf, None)
        .await
        .unwrap();
    assert_eq!(repo.aprovacao_pendente(tc).await.unwrap(), None);

    repo.tool_call_concluir(
        tc,
        "executada",
        Some(&serde_json::json!({"total": 0})),
        None,
    )
    .await
    .unwrap();
    repo.fechar(ex, "concluida", Some("ok"), None)
        .await
        .unwrap();

    let fim = repo.buscar(ex).await.unwrap().unwrap();
    assert_eq!(fim.status, "concluida");
    assert!(fim.concluido_em.is_some());
}

#[sqlx::test(migrations = "../../migrations")]
async fn tool_registry_catalogo_validacao_e_execucao(pool: PgPool) {
    let registry = PgIaToolRegistry::new(
        Arc::new(PgReservaRepository::new(pool.clone())),
        Arc::new(PgClienteRepository::new(pool.clone())),
        Arc::new(PgGovernancaRepository::new(pool)),
    );

    let cat = registry.catalogo();
    assert_eq!(cat.len(), 6);
    assert!(cat.iter().all(|t| t["schema"].is_object()));

    // Allowlist do agente restringe os specs expostos ao modelo.
    let specs = registry.specs(&["reservas.listar".into()]);
    assert_eq!(specs.len(), 1);
    assert_eq!(specs[0].nome, "reservas.listar");

    assert!(registry.tool("nao.existe").is_none());

    let ctx = IaToolCtx {
        idfuncionario: 1,
        admin: true,
        idexecucao: 1,
    };

    // Args fora do schema tipado → `args()` rejeita antes de tocar no banco.
    let busca = registry.tool("clientes.buscar").unwrap();
    assert!(busca.executar(&serde_json::json!({}), &ctx).await.is_err());
    // Busca curta demais → regra da tool volta como payload `{"erro": ...}`
    // (não aborta — o modelo lê o erro e corrige os argumentos).
    let r = busca
        .executar(&serde_json::json!({ "busca": "x" }), &ctx)
        .await
        .unwrap();
    assert!(r["erro"].is_string());

    // Tool read-only real executa no Postgres do teste e devolve JSON tipado.
    let tarefas = registry.tool("governanca.tarefas_dia").unwrap();
    let r = tarefas
        .executar(&serde_json::json!({}), &ctx)
        .await
        .unwrap();
    assert_eq!(r["total"], 0);
    assert!(r["itens"].is_array());

    let disp = registry.tool("disponibilidade.consultar").unwrap();
    assert!(disp
        .executar(
            &serde_json::json!({ "entrada": "2020-01-10", "saida": "2020-01-09" }),
            &ctx,
        )
        .await
        .is_err());
}
