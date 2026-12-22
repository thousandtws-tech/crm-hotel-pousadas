mod common;

use chrono::NaiveDate;
use clarituz_application::dto::ClienteInput;
use clarituz_domain::ports::{ClienteRepository, NovoCliente};
use clarituz_domain::DomainError;
use clarituz_infrastructure::PgClienteRepository;
use common::cenario;
use serde_json::json;
use sqlx::PgPool;

fn formulario(nome: &str, cpf: &str, email: Option<&str>) -> ClienteInput {
    serde_json::from_value(json!({
        "nome": nome, "cpf": cpf, "data_nascimento": "1992-01-01", "email": email,
    }))
    .unwrap()
}

#[sqlx::test(migrations = "../../migrations")]
async fn cpf_duplicado_tem_o_mesmo_erro_na_validacao_e_na_unicidade_do_banco(pool: PgPool) {
    let c = cenario(pool.clone()).await;
    let svc = &c.services.clientes;
    let titular = svc
        .criar(
            &c.ator,
            formulario(
                "Cadastro de teste",
                "529.982.247-25",
                Some("qa@example.invalid"),
            ),
        )
        .await
        .unwrap();
    assert_eq!(titular.cpf, "52998224725");

    let erro = svc
        .criar(
            &c.ator,
            formulario("Não deve cadastrar", "52998224725", None),
        )
        .await
        .unwrap_err();
    assert_eq!(erro.domain(), &DomainError::CpfJaCadastrado);
    assert_eq!(erro.code(), "CPF_JA_CADASTRADO");
    let editado = svc
        .atualizar(
            &c.ator,
            titular.id,
            formulario("Alteração válida", "529.982.247-25", None),
        )
        .await
        .unwrap();
    assert_eq!(editado.id, titular.id);

    // Força a violação PostgreSQL sem o pré-teste da aplicação, como em
    // duas gravações que tentam usar o CPF após ambas verem o banco livre.
    let direto = NovoCliente {
        nome: "Outra gravação".into(),
        cpf: Some(titular.cpf.clone()),
        data_nascimento: NaiveDate::from_ymd_opt(1992, 1, 1).unwrap(),
        email: None,
        telefone: None,
        estado: None,
        cidade: None,
        nacionalidade: None,
        naturalidade: None,
        profissao: None,
        logradouro: None,
        numero: None,
        complemento: None,
        bairro: None,
        cep: None,
        pais: None,
        version: None,
    };
    let repo = PgClienteRepository::new(pool.clone());
    let log = || c.ator.log("cadastro", "Cadastro QA", "cliente", 0, None);
    assert_eq!(
        repo.criar(&direto, log()).await.unwrap_err(),
        DomainError::CpfJaCadastrado
    );
    assert_eq!(
        repo.atualizar(c.idcliente, &direto, log())
            .await
            .unwrap_err(),
        DomainError::CpfJaCadastrado
    );
    let total: i64 = sqlx::query_scalar("SELECT count(*) FROM cliente WHERE cpf = $1")
        .bind(&titular.cpf)
        .fetch_one(&pool)
        .await
        .unwrap();
    assert_eq!(total, 1);
}
