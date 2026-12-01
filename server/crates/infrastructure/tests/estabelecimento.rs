//! Regressão do singleton `estabelecimento`/`endereco_estabelecimento`.
//!
//! O save antigo fazia `INSERT ... ON CONFLICT (id)` sem informar `id` —
//! GENERATED ALWAYS AS IDENTITY atribuía um id novo a cada chamada, o conflito
//! nunca disparava e a tabela acumulava cópias. Como `obter()` lê
//! `ORDER BY id LIMIT 1` (a mais antiga), edições "sumiam" no reload — foi o
//  caso dos campos do Concierge Maria (wi-fi, horários, serviços) perdidos no F5.

mod common;

use clarituz_domain::entities::NovoLog;
use clarituz_domain::ports::{DadosEndereco, DadosEstabelecimento, EstabelecimentoRepository};
use clarituz_infrastructure::repositories::PgEstabelecimentoRepository;
use rust_decimal::Decimal;
use sqlx::PgPool;

async fn log(pool: &PgPool) -> NovoLog {
    let idfuncionario = sqlx::query_scalar::<_, i64>(
        "INSERT INTO funcionario (nome, login, senha_hash, nivel, cargo_id)
         VALUES ('Admin Estab', 'adm.' || gen_random_uuid(), 'x', 1,
                 (SELECT id FROM cargo WHERE nivel = 1 LIMIT 1)) RETURNING id",
    )
    .fetch_one(pool)
    .await
    .unwrap();
    NovoLog {
        idfuncionario: Some(idfuncionario),
        acao: "edição".into(),
        obs: "teste".into(),
        tabela: "estabelecimento",
        idtabela: 0,
        dados: None,
    }
}

fn dados(wifi: &str, version: Option<i64>) -> DadosEstabelecimento {
    DadosEstabelecimento {
        razao_social: Some("Pousada Espírito do Mar".into()),
        impressora_porta: 9100,
        taxa_early: Decimal::ZERO,
        taxa_late: Decimal::ZERO,
        wifi_nome: Some(wifi.into()),
        wifi_senha: Some("senha-do-wifi".into()),
        horario_checkin: Some("14:00".into()),
        horario_checkout: Some("11:00".into()),
        horario_cafe: Some("07:00-10:00".into()),
        info_servicos: Some("Piscina, café da manhã, estacionamento".into()),
        // politica_cancelamento/retencao_dados_anos são NOT NULL no schema —
        // o admin sempre manda.
        politica_cancelamento: Some(serde_json::json!({"faixas": []})),
        retencao_dados_anos: Some(5),
        temporada_alta: Some(serde_json::json!([])),
        fnrh_assinatura: true,
        pix_chave: Some("pix@espiritomar.com.br".into()),
        pix_tipo: Some("email".into()),
        pix_beneficiario: Some("Pousada Espirito do Mar".into()),
        pix_banco: Some("Banco do Brasil".into()),
        pagamento_recepcao_ativo: false,
        pagamento_recepcao_msg: Some("Quite no check-in — fale com a recepção.".into()),
        version,
        ..Default::default()
    }
}

#[sqlx::test(migrations = "../../migrations")]
async fn primeiro_save_insere_e_obter_retorna_concierge(pool: PgPool) {
    let repo = PgEstabelecimentoRepository::new(pool.clone());

    let salvo = repo
        .salvar_dados(&dados("Pousada_WiFi", None), log(&pool).await)
        .await
        .unwrap();

    let lido = repo.obter().await.unwrap().unwrap();
    assert_eq!(lido.id, salvo.id);
    assert_eq!(lido.wifi_nome.as_deref(), Some("Pousada_WiFi"));
    assert_eq!(lido.wifi_senha.as_deref(), Some("senha-do-wifi"));
    assert_eq!(lido.horario_checkin.as_deref(), Some("14:00"));
    assert_eq!(lido.horario_checkout.as_deref(), Some("11:00"));
    assert_eq!(lido.horario_cafe.as_deref(), Some("07:00-10:00"));
    assert_eq!(
        lido.info_servicos.as_deref(),
        Some("Piscina, café da manhã, estacionamento")
    );
    // pix de recebimento direto faz o round-trip completo
    assert_eq!(lido.pix_chave.as_deref(), Some("pix@espiritomar.com.br"));
    assert_eq!(lido.pix_tipo.as_deref(), Some("email"));
    assert_eq!(
        lido.pix_beneficiario.as_deref(),
        Some("Pousada Espirito do Mar")
    );
    assert_eq!(lido.pix_banco.as_deref(), Some("Banco do Brasil"));
    assert!(!lido.pagamento_recepcao_ativo);
    assert_eq!(
        lido.pagamento_recepcao_msg.as_deref(),
        Some("Quite no check-in — fale com a recepção.")
    );
}

#[sqlx::test(migrations = "../../migrations")]
async fn segundo_save_atualiza_a_mesma_linha_sem_duplicar(pool: PgPool) {
    let repo = PgEstabelecimentoRepository::new(pool.clone());

    let e1 = repo
        .salvar_dados(&dados("WiFi_Antigo", None), log(&pool).await)
        .await
        .unwrap();
    let e2 = repo
        .salvar_dados(&dados("WiFi_Novo", Some(e1.version)), log(&pool).await)
        .await
        .unwrap();

    let total: i64 = sqlx::query_scalar("SELECT count(*) FROM estabelecimento")
        .fetch_one(&pool)
        .await
        .unwrap();
    assert_eq!(total, 1, "save não pode criar linhas duplicadas");
    assert_eq!(e2.id, e1.id);
    assert!(e2.version > e1.version);

    // O que o F5 lê tem que ser o último save — não a linha mais antiga.
    let lido = repo.obter().await.unwrap().unwrap();
    assert_eq!(lido.wifi_nome.as_deref(), Some("WiFi_Novo"));
    assert_eq!(lido.horario_checkin.as_deref(), Some("14:00"));
}

#[sqlx::test(migrations = "../../migrations")]
async fn version_desatualizado_retorna_conflito(pool: PgPool) {
    let repo = PgEstabelecimentoRepository::new(pool.clone());

    repo.salvar_dados(&dados("WiFi_A", None), log(&pool).await)
        .await
        .unwrap();

    // version 99 ≠ version real → conflito, nunca sobrescreve às cegas.
    let err = repo
        .salvar_dados(&dados("WiFi_B", Some(99)), log(&pool).await)
        .await
        .unwrap_err();
    assert!(matches!(err, clarituz_domain::DomainError::Conflito(_)));

    let lido = repo.obter().await.unwrap().unwrap();
    assert_eq!(lido.wifi_nome.as_deref(), Some("WiFi_A"));
}

#[sqlx::test(migrations = "../../migrations")]
async fn endereco_salvo_duas_vezes_atualiza_sem_duplicar(pool: PgPool) {
    let repo = PgEstabelecimentoRepository::new(pool.clone());
    repo.salvar_dados(&dados("WiFi", None), log(&pool).await)
        .await
        .unwrap();

    let end = |rua: &str, version| DadosEndereco {
        logradouro: Some(rua.into()),
        numero: Some("100".into()),
        cidade: Some("Natal".into()),
        cep: Some("59000-000".into()),
        version,
        ..Default::default()
    };

    let e1 = repo
        .salvar_endereco(&end("Rua A", None), log(&pool).await)
        .await
        .unwrap();
    let e2 = repo
        .salvar_endereco(&end("Rua B", Some(e1.version)), log(&pool).await)
        .await
        .unwrap();

    let total: i64 = sqlx::query_scalar("SELECT count(*) FROM endereco_estabelecimento")
        .fetch_one(&pool)
        .await
        .unwrap();
    assert_eq!(total, 1);
    assert_eq!(e2.id, e1.id);
    assert_eq!(e2.logradouro.as_deref(), Some("Rua B"));

    let lido = repo.obter_endereco().await.unwrap().unwrap();
    assert_eq!(lido.logradouro.as_deref(), Some("Rua B"));
}
