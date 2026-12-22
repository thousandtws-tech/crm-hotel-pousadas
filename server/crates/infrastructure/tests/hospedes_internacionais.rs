mod common;

use clarituz_application::dto::{ClienteInput, ClienteInternacionalInput, FnrhEmitRequest};
use clarituz_shared::PageParams;
use common::{cenario, datas, input_reserva};
use serde_json::json;
use sqlx::PgPool;

fn titular(nome: &str, passaporte: &str, pais: &str) -> ClienteInternacionalInput {
    ClienteInternacionalInput {
        cliente: serde_json::from_value(json!({
            "nome": nome, "nacionalidade": "Argentina", "pais": "Uruguai",
            "data_nascimento": "1991-05-04"
        }))
        .unwrap(),
        passaporte: passaporte.into(),
        pais_emissor: pais.into(),
    }
}

#[sqlx::test(migrations = "../../migrations")]
async fn cadastra_reserva_sem_cpf_e_impede_passaporte_duplicado(pool: PgPool) {
    let c = cenario(pool.clone()).await;
    let svc = &c.services.clientes;
    let hospede = svc
        .criar_internacional(&c.ator, titular("Hóspede Teste Um", "ab-001", "ar"))
        .await
        .unwrap();
    assert!(hospede.internacional);
    assert_eq!(hospede.cpf, "");
    let doc: (Option<String>, String, String, String) = sqlx::query_as(
        "SELECT c.cpf,d.tipo,d.pais_emissor,d.numero FROM cliente c JOIN cliente_documento d ON d.idcliente=c.id WHERE c.id=$1"
    ).bind(hospede.id).fetch_one(&pool).await.unwrap();
    assert_eq!(
        doc,
        (None, "passaporte".into(), "AR".into(), "AB001".into())
    );

    assert!(svc
        .criar_internacional(&c.ator, titular("Duplicado", "AB 001", "AR"))
        .await
        .is_err());
    let orfaos: i64 = sqlx::query_scalar("SELECT count(*) FROM cliente WHERE nome = 'Duplicado'")
        .fetch_one(&pool)
        .await
        .unwrap();
    assert_eq!(orfaos, 0);
    let outro = svc
        .criar_internacional(&c.ator, titular("Hóspede Teste Dois", "AB001", "UY"))
        .await
        .unwrap();
    assert_ne!(outro.id, hospede.id);

    let lista = svc
        .listar(
            Some("Argentina".into()),
            true,
            true,
            PageParams {
                page: 1,
                per_page: 12,
            },
        )
        .await
        .unwrap();
    assert_eq!(lista.total, 2);
    assert!(lista.items.iter().all(|h| h.internacional));

    let (entrada, saida) = datas();
    let mut dados = input_reserva(&c, entrada, saida);
    dados.idcliente = hospede.id;
    let reserva = c.services.reservas.criar(&c.ator, dados).await.unwrap();
    assert_eq!(reserva.idcliente, hospede.id);
    let pessoa = svc.buscar(hospede.id).await.unwrap();
    assert!(pessoa.internacional);
    let ficha = c
        .services
        .reservas
        .emitir_fnrh(
            &c.ator,
            reserva.id,
            FnrhEmitRequest {
                motivo_viagem: None,
                placa_veiculo: None,
            },
        )
        .await;
    assert!(ficha.is_err());
    let fichas: i64 = sqlx::query_scalar("SELECT count(*) FROM fnrh WHERE idreserva = $1")
        .bind(reserva.id)
        .fetch_one(&pool)
        .await
        .unwrap();
    assert_eq!(fichas, 0);

    let sem_cpf: ClienteInput = serde_json::from_value(json!({
        "nome": "Cadastro nacional incompleto", "data_nascimento": "1990-02-10"
    }))
    .unwrap();
    assert!(svc.criar(&c.ator, sem_cpf).await.is_err());
    let nacional: ClienteInput = serde_json::from_value(json!({
        "nome": "Cadastro nacional válido", "cpf": "529.982.247-25", "data_nascimento": "1990-02-10"
    }))
    .unwrap();
    let nacional = svc.criar(&c.ator, nacional).await.unwrap();
    assert!(!nacional.internacional);
    assert_eq!(nacional.cpf, "52998224725");
}
