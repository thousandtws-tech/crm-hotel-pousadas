//! Regressão QA: preços iguais para mesma data/ocupação e categorias
//! consistentes no estoque e no PDV.

mod common;

use chrono::Duration;
use clarituz_application::dto::TarifaPeriodoInput;
use clarituz_shared::PageParams;
use rust_decimal_macros::dec;
use sqlx::PgPool;

#[sqlx::test(migrations = "../../migrations")]
async fn disponibilidade_grade_e_reserva_usam_a_mesma_tarifa(pool: PgPool) {
    let c = common::cenario(pool).await;
    let (inicio, _) = common::datas();
    let fim = inicio + Duration::days(3);
    c.services
        .acomodacoes
        .criar_tarifa_periodo(
            &c.ator,
            c.idacomodacao,
            TarifaPeriodoInput {
                inicio,
                fim: inicio,
                valor: dec!(5.01),
                rotulo: Some("Tarifa sintética".into()),
                prioridade: Some(1),
            },
        )
        .await
        .unwrap();

    let reservas = &c.services.reservas;
    let cotacao = reservas
        .disponibilidade_tarifada(inicio, fim, Some(c.idacomodacao), None, Some(2))
        .await
        .unwrap();
    assert_eq!(cotacao.diarias, 3);
    let quarto = &cotacao.acomodacoes[0];
    assert_eq!(quarto.valor_estadia, Some(dec!(705.01)));
    assert_eq!(quarto.valor, dec!(235.00)); // 3 × a média arredondada não é o total exato.

    let grade = reservas.precos_grade(inicio, fim).await.unwrap();
    let valores: Vec<_> = grade
        .iter()
        .filter(|p| p.idacomodacao == c.idacomodacao)
        .map(|p| p.valor)
        .collect();
    assert_eq!(valores, vec![dec!(5.01), dec!(350.00), dec!(350.00)]);

    let uma_noite = reservas
        .disponibilidade_tarifada(
            inicio,
            inicio + Duration::days(1),
            Some(c.idacomodacao),
            None,
            Some(2),
        )
        .await
        .unwrap();
    assert_eq!(uma_noite.acomodacoes[0].valor, valores[0]);

    let reserva = reservas
        .criar(&c.ator, common::input_reserva(&c, inicio, fim))
        .await
        .unwrap();
    let detalhe = reservas.detalhe(reserva.id).await.unwrap();
    assert_eq!(
        detalhe.consumo.as_ref().map(|x| x.valor_estadia),
        quarto.valor_estadia
    );
}

#[sqlx::test(migrations = "../../migrations")]
async fn estoque_e_pdv_mostram_a_mesma_categoria_do_item(pool: PgPool) {
    let c = common::cenario(pool.clone()).await;
    let categoria: i64 = sqlx::query_scalar(
        "INSERT INTO categoria_estoque (nome) VALUES ('Bebidas QA') RETURNING id",
    )
    .fetch_one(&pool)
    .await
    .unwrap();
    sqlx::query("UPDATE estoque SET idcategoria = $1 WHERE id = $2")
        .bind(categoria)
        .bind(c.idestoque)
        .execute(&pool)
        .await
        .unwrap();

    let estoque = c
        .services
        .estoque
        .listar_itens(
            false,
            PageParams {
                page: 1,
                per_page: 20,
            },
        )
        .await
        .unwrap();
    let item = estoque.items.iter().find(|x| x.id == c.idestoque).unwrap();
    assert_eq!(item.categoria_nome.as_deref(), Some("Bebidas QA"));

    let pdv = c.services.pdv.listar_itens_venda(None).await.unwrap();
    let item_pdv = pdv.iter().find(|x| x.id == c.idestoque).unwrap();
    assert_eq!(item_pdv.categoria_nome, item.categoria_nome);
}
