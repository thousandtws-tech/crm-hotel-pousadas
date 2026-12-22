//! QA do motor público: tarifas reais por data e unidade numerada da confirmação.
mod common;

use chrono::Duration;
use clarituz_application::dto::{
    BuscaDateInput, BuscaHospedesInput, BuscaPublicaInput, ReservaPublicaInput,
};
use rust_decimal_macros::dec;
use serde_json::json;
use sqlx::PgPool;

#[sqlx::test(migrations = "../../migrations")]
async fn busca_e_confirmacao_discriminam_diarias_e_mantem_unidade_exata(pool: PgPool) {
    let c = common::cenario(pool.clone()).await;
    let (entrada, saida) = common::datas();
    let tipo: i64 = sqlx::query_scalar(
        "INSERT INTO tipo_acomodacao (nome) VALUES ('QA Standard') RETURNING id",
    )
    .fetch_one(&pool)
    .await
    .unwrap();
    sqlx::query("UPDATE acomodacao SET nome = 'Standard', idtipo_acomodacao = $1 WHERE id = $2")
        .bind(tipo)
        .bind(c.idacomodacao)
        .execute(&pool)
        .await
        .unwrap();
    let segunda: i64 = sqlx::query_scalar(
        "INSERT INTO acomodacao (nome, numero, valor, capacidade, idtipo_acomodacao)
         VALUES ('Standard', 102, 380, 2, $1) RETURNING id",
    )
    .bind(tipo)
    .fetch_one(&pool)
    .await
    .unwrap();
    sqlx::query(
        "INSERT INTO acomodacao_cms (idacomodacao, slug, status)
         VALUES ($1, 'standard-101', 'publicado'), ($2, 'standard-102', 'publicado')",
    )
    .bind(c.idacomodacao)
    .bind(segunda)
    .execute(&pool)
    .await
    .unwrap();
    sqlx::query(
        "INSERT INTO tarifa_periodo (idacomodacao, inicio, fim, valor, prioridade)
         VALUES ($1, $2, $2, 450, 1)",
    )
    .bind(c.idacomodacao)
    .bind(entrada)
    .execute(&pool)
    .await
    .unwrap();

    let consulta = |slug: Option<&str>| BuscaPublicaInput {
        date: BuscaDateInput::Dates {
            check_in: entrada,
            check_out: saida,
            tolerance_days: 0,
        },
        guests: BuscaHospedesInput {
            adults: 2,
            children: 0,
            infants: 0,
            pets: 0,
        },
        acomodacao_slug: slug.map(String::from),
    };
    let resultado = c
        .services
        .reserva_busca
        .buscar(consulta(None))
        .await
        .unwrap();
    let ac = &resultado.alternativas[0].acomodacoes;
    assert_eq!(
        ac.iter().map(|a| a.numero).collect::<Vec<_>>(),
        vec![101, 102]
    );
    assert_eq!(ac[0].nome, ac[1].nome);
    assert_eq!(ac[0].valor_total, dec!(800));
    let esperado = vec![
        (entrada, dec!(450)),
        (entrada + Duration::days(1), dec!(350)),
    ];
    assert_eq!(
        ac[0]
            .diarias
            .iter()
            .map(|d| (d.data, d.valor))
            .collect::<Vec<_>>(),
        esperado
    );
    assert_eq!(ac[1].valor_total, dec!(760));
    let filtrado = c
        .services
        .reserva_busca
        .buscar(consulta(Some("standard-102")))
        .await
        .unwrap();
    assert_eq!(filtrado.alternativas[0].acomodacoes.len(), 1);
    assert_eq!(filtrado.alternativas[0].acomodacoes[0].numero, 102);

    let entrada_exata = || {
        serde_json::from_value::<ReservaPublicaInput>(json!({
            "slug": "standard-101",
            "idacomodacao": c.idacomodacao,
            "unidade_exata": true,
            "valor_total_esperado_centavos": 80000,
            "check_in": entrada,
            "check_out": saida,
            "hospedes": 2,
            "nome": "Visitante QA",
            "email": "qa@example.com",
            "telefone": "(48) 99999-0000",
            "aceito_termos": true
        }))
        .unwrap()
    };
    let reservas = &c.services.reservas;
    let mut desatualizada = entrada_exata();
    desatualizada.valor_total_esperado_centavos = Some(79999);
    let erro = reservas
        .criar_reserva_site(desatualizada, None)
        .await
        .unwrap_err();
    assert!(erro.to_string().contains("O total da estadia mudou"));
    let criacoes: (i64, i64) = sqlx::query_as(
        "SELECT (SELECT count(*) FROM reserva), (SELECT count(*) FROM cliente WHERE email='qa@example.com')"
    ).fetch_one(&pool).await.unwrap();
    assert_eq!(
        criacoes,
        (0, 0),
        "preço revisto não cria reserva nem hóspede"
    );

    let confirmada = reservas
        .criar_reserva_site(entrada_exata(), None)
        .await
        .unwrap();
    assert_eq!(confirmada.status, "reserva_criada");
    assert_eq!(confirmada.acomodacao_nome.as_deref(), Some("Standard"));
    assert_eq!(confirmada.acomodacao_numero, Some(101));
    assert_eq!(
        confirmada
            .diarias
            .iter()
            .map(|d| (d.data, d.valor))
            .collect::<Vec<_>>(),
        esperado
    );
    assert_eq!(confirmada.valor_total, Some(dec!(800)));
    let reserva = reservas
        .detalhe(confirmada.idreserva.unwrap())
        .await
        .unwrap();
    assert_eq!(reserva.idacomodacao, c.idacomodacao);
    assert_eq!(reserva.consumo.unwrap().valor_estadia, dec!(800));

    assert!(reservas
        .criar_reserva_site(entrada_exata(), None)
        .await
        .is_err());
    let reservas_segunda: i64 =
        sqlx::query_scalar("SELECT count(*) FROM reserva WHERE idacomodacao = $1")
            .bind(segunda)
            .fetch_one(&pool)
            .await
            .unwrap();
    assert_eq!(
        reservas_segunda, 0,
        "a unidade escolhida não pode ser trocada silenciosamente"
    );
}
