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
    IaAgenteRepository, IaAutomacaoRepository, IaConhecimentoRepository, IaExecucaoRepository,
    IaToolCtx, IaToolRegistry, IaUsoRepository, NovaIaAutomacao, NovoIaAgente,
};
use clarituz_domain::ports::{IntegracaoRepository, NovaIntegracao};
use clarituz_infrastructure::integrations::ia_tools::PgIaToolRegistry;
use clarituz_infrastructure::repositories::{
    PgClienteRepository, PgGovernancaRepository, PgIaAgente, PgIaAutomacao, PgIaConhecimento,
    PgIaExecucao, PgIaUso, PgIntegracaoRepository, PgReservaRepository,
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
    let ex = repo.abrir(id, None, None, "oi", None).await.unwrap();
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
        Arc::new(PgGovernancaRepository::new(pool.clone())),
        Arc::new(PgIaConhecimento::new(pool)),
    );

    let cat = registry.catalogo();
    assert_eq!(cat.len(), 7);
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

// ---------------------------------------------------------------------------
// Fase 3 — Automation Engine. Migration 0082 semeia `resumo_diario`; o
// claim `reivindicar` precisa deduplicar entre réplicas e a execução
// guarda `idautomacao` pra auditoria do histórico por automação.
// ---------------------------------------------------------------------------

#[sqlx::test(migrations = "../../migrations")]
async fn automacao_seed_claim_e_vinculo(pool: PgPool) {
    let repo = PgIaAutomacao::new(pool.clone());

    // Seed da 0082 — desativada, gatilho diário 07:00, ligada ao `assistente`.
    let seed = repo
        .listar()
        .await
        .unwrap()
        .into_iter()
        .find(|a| a.nome == "resumo_diario")
        .unwrap();
    assert_eq!(seed.gatilho, "diaria");
    assert!(!seed.ativo);

    let agente = repo.buscar(seed.id).await.unwrap().unwrap().idagente;
    let passado = chrono::Utc::now() - chrono::Duration::minutes(1);
    let futuro = chrono::Utc::now() + chrono::Duration::minutes(30);
    let aut = repo
        .criar(&NovaIaAutomacao {
            nome: "aut-teste".into(),
            descricao: String::new(),
            idagente: agente,
            gatilho: "intervalo".into(),
            config: serde_json::json!({"intervalo_min": 30}),
            instrucao: "rode".into(),
            notificar: false,
            ativo: true,
            proxima_execucao_em: Some(passado),
            criado_por: None,
        })
        .await
        .unwrap();

    // Devida → claim atômico: primeira réplica ganha, segunda perde.
    let devidas = repo.devidas(5).await.unwrap();
    assert!(devidas.iter().any(|a| a.id == aut));
    assert!(repo.reivindicar(aut).await.unwrap());
    assert!(!repo.reivindicar(aut).await.unwrap());
    assert!(repo.devidas(5).await.unwrap().iter().all(|a| a.id != aut));

    // Pós-execução registra status + próxima real.
    repo.pos_execucao(aut, "concluida", Some(futuro))
        .await
        .unwrap();
    let depois = repo.buscar(aut).await.unwrap().unwrap();
    assert_eq!(depois.ultimo_status.as_deref(), Some("concluida"));
    assert!(depois.ultima_execucao_em.is_some());
    // timestamptz trunca pra microssegundo — compara com tolerância.
    let dif = (depois.proxima_execucao_em.unwrap() - futuro)
        .num_milliseconds()
        .abs();
    assert!(dif < 5);

    // Execução carrega idautomacao e o histórico filtra por ela.
    let execs = PgIaExecucao::new(pool);
    let ex = execs
        .abrir(agente, None, None, "rode", Some(aut))
        .await
        .unwrap();
    let por_aut = execs.listar(None, Some(aut), 10).await.unwrap();
    assert_eq!(por_aut.len(), 1);
    assert_eq!(por_aut[0].id, ex);
    assert_eq!(por_aut[0].idautomacao, Some(aut));
    assert!(execs
        .listar(None, Some(999_999), 10)
        .await
        .unwrap()
        .is_empty());
}

// ---------------------------------------------------------------------------
// Fase 4 — base de conhecimento (RAG). FTS em português indexa título +
// conteúdo; a tool `conhecimento.buscar` retorna trechos rankeados.
// ---------------------------------------------------------------------------

#[sqlx::test(migrations = "../../migrations")]
async fn conhecimento_fts_e_tool(pool: PgPool) {
    let repo = PgIaConhecimento::new(pool.clone());

    let d1 = repo
        .criar(&clarituz_domain::ports::NovoIaDocumento {
            titulo: "Política de cancelamento".into(),
            origem: "manual".into(),
            conteudo: "Cancelamentos até 7 dias antes do check-in têm reembolso \
                       integral. Após esse prazo, cobramos a primeira diária."
                .into(),
            ativo: true,
            criado_por: None,
        })
        .await
        .unwrap();
    repo.criar(&clarituz_domain::ports::NovoIaDocumento {
        titulo: "Café da manhã".into(),
        origem: "manual".into(),
        conteudo: "Servido das 7h às 10h no salão principal.".into(),
        ativo: true,
        criado_por: None,
    })
    .await
    .unwrap();

    // FTS em português: "reembolso" casa o documento de cancelamento.
    let hits = repo.buscar_fts("reembolso cancelamento", 5).await.unwrap();
    assert_eq!(hits.len(), 1);
    assert_eq!(hits[0].id, d1);
    assert!(hits[0].trecho.contains("reembolso") || hits[0].trecho.contains("<b>"));
    assert!(hits[0].rank > 0.0);

    // Documento inativo sai da busca.
    repo.definir_ativo(d1, false).await.unwrap();
    assert!(repo.buscar_fts("reembolso", 5).await.unwrap().is_empty());
    repo.definir_ativo(d1, true).await.unwrap();

    // A tool usa o mesmo FTS — args tipados + resultado JSON.
    let registry = PgIaToolRegistry::new(
        Arc::new(PgReservaRepository::new(pool.clone())),
        Arc::new(PgClienteRepository::new(pool.clone())),
        Arc::new(PgGovernancaRepository::new(pool.clone())),
        Arc::new(PgIaConhecimento::new(pool.clone())),
    );
    let tool = registry.tool("conhecimento.buscar").unwrap();
    let ctx = IaToolCtx {
        idfuncionario: 1,
        admin: true,
        idexecucao: 1,
    };
    let r = tool
        .executar(&serde_json::json!({"consulta": "cancelamento"}), &ctx)
        .await
        .unwrap();
    assert_eq!(r["total"], 1);
    assert_eq!(r["itens"][0]["titulo"], "Política de cancelamento");
    assert!(tool.executar(&serde_json::json!({}), &ctx).await.is_err());

    // Agentes padrão ganharam a tool na allowlist (migration 0083).
    let assistente = PgIaAgente::new(pool)
        .listar()
        .await
        .unwrap()
        .into_iter()
        .find(|a| a.nome == "assistente")
        .unwrap();
    assert!(assistente
        .ferramentas
        .as_array()
        .unwrap()
        .iter()
        .any(|t| t == "conhecimento.buscar"));
}
