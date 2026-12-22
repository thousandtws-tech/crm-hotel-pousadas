mod common;

use chrono::{Duration, NaiveDate, Utc};
use clarituz_application::dto::{
    AbrirComandaInput, CheckoutRequest, FecharComandaInput, ItemComandaInput,
    RecebimentoReservaInput,
};
use clarituz_domain::enums::PdvComandaTipo;
use rust_decimal::Decimal;
use rust_decimal_macros::dec;
use sqlx::PgPool;

use common::{Cenario, cenario, input_reserva};

async fn abrir_estadia(pool: &PgPool, c: &Cenario, hoje: NaiveDate, numero: i32) -> i64 {
    let quarto: i64 = sqlx::query_scalar(
        "INSERT INTO acomodacao (nome, numero, valor, capacidade)
         VALUES ('Quarto teste', $1, 350, 2) RETURNING id",
    )
    .bind(numero)
    .fetch_one(pool)
    .await
    .unwrap();
    let mut input = input_reserva(c, hoje, hoje + Duration::days(2));
    input.idacomodacao = quarto;
    let reserva = c.services.reservas.criar(&c.ator, input).await.unwrap();
    c.services
        .reservas
        .checkin(&c.ator, reserva.id, Utc::now())
        .await
        .unwrap();
    reserva.id
}

async fn baixar(c: &Cenario, id: i64, dia: NaiveDate, valor: Decimal) -> i64 {
    c.services
        .tesouraria
        .receber_em_reserva(
            &c.ator,
            id,
            RecebimentoReservaInput {
                idconta_financeira: c.idconta_financeira,
                valor,
                data: Some(dia),
                idforma_pagamento: Some(c.idforma_pagamento),
                observacao: None,
                comprovante: None,
            },
        )
        .await
        .unwrap()
        .id
}

async fn fechar(c: &Cenario, id: i64, forma: i64) {
    let (_, consumo) = c
        .services
        .reservas
        .checkout(
            &c.ator,
            id,
            CheckoutRequest {
                recebimento: None,
                idforma_pagamento: forma,
                total_desconto: None,
                adicionais: vec![],
            },
        )
        .await
        .unwrap();
    assert_eq!(consumo.valor_final, Some(dec!(700)));
}

async fn venda_balcao(pool: &PgPool, c: &Cenario, estoque: i64) {
    let comanda = c
        .services
        .pdv
        .abrir_comanda(
            &c.ator,
            AbrirComandaInput {
                tipo: PdvComandaTipo::Balcao,
                idreserva: None,
                idmesa: None,
                idquarto: None,
                idcliente: None,
                idgarcom: None,
                rotulo: Some("Balcão teste QA".into()),
            },
        )
        .await
        .unwrap();
    c.services
        .pdv
        .adicionar_item(
            &c.ator,
            comanda.id,
            ItemComandaInput {
                iditem: estoque,
                quantidade: 1,
            },
        )
        .await
        .unwrap();
    let fechada = c
        .services
        .pdv
        .fechar_comanda(
            &c.ator,
            comanda.id,
            FecharComandaInput {
                modo: "pagar".into(),
                desconto: None,
                idconta_financeira: Some(c.idconta_financeira),
                idforma_pagamento: Some(c.idforma_pagamento),
                observacao: None,
            },
        )
        .await
        .unwrap();
    let baixa: Decimal =
        sqlx::query_scalar("SELECT valor FROM baixa_lancamento WHERE idlancamento = $1")
            .bind(fechada.idlancamento)
            .fetch_one(pool)
            .await
            .unwrap();
    assert_eq!(baixa, dec!(10));
}

#[sqlx::test(migrations = "../../migrations")]
async fn relatorio_qa_tres_baixas_iguais_sao_distintas_e_pdv_entra_no_dashboard(pool: PgPool) {
    validar_pdv_caixa(pool).await;
}

#[sqlx::test(migrations = "../../migrations")]
async fn pdv_caixa_com_infinitepay_habilitado(pool: PgPool) {
    sqlx::query("UPDATE infinitepay_config SET ativo=true, handle='fixture'")
        .execute(&pool).await.unwrap();
    validar_pdv_caixa(pool).await;
}

async fn validar_pdv_caixa(pool: PgPool) {
    let c = cenario(pool.clone()).await;
    let hoje = clarituz_shared::time::hoje();
    let estoque: i64 = sqlx::query_scalar(
        "INSERT INTO estoque (nome, unidade, quantidade, valor_unitario, eh_insumo)
         VALUES ('Café QA', 'un', 10, 10, false) RETURNING id",
    )
    .fetch_one(&pool)
    .await
    .unwrap();

    let mut ids_baixas = Vec::new();
    for numero in 201..=203 {
        let id = abrir_estadia(&pool, &c, hoje, numero).await;
        ids_baixas.push(baixar(&c, id, hoje, dec!(700)).await);
        fechar(&c, id, c.idforma_pagamento).await;
        venda_balcao(&pool, &c, estoque).await;
    }
    ids_baixas.sort_unstable();
    ids_baixas.dedup();
    assert_eq!(
        ids_baixas.len(),
        3,
        "recebimentos distintos da mesma quantia"
    );
    let (qtd, contas): (i64, Decimal) = sqlx::query_as(
        "SELECT COUNT(b.id), SUM(b.valor) FROM baixa_lancamento b
         JOIN lancamento l ON l.id = b.idlancamento
         WHERE l.tipo = 'receber' AND l.status = 'liquidado' AND b.data = $1",
    )
    .bind(hoje)
    .fetch_one(&pool)
    .await
    .unwrap();
    assert_eq!(qtd, 6);
    assert_eq!(contas, dec!(2130));

    let fluxo = c
        .services
        .tesouraria
        .fluxo_caixa(Some(hoje), Some(hoje))
        .await
        .unwrap();
    assert_eq!(
        fluxo.total_entradas, contas,
        "Fluxo de Caixa deve bater com Contas"
    );
    let resumo = c
        .services
        .financeiro
        .resumo(Some(hoje), Some(hoje))
        .await
        .unwrap();
    assert_eq!(
        resumo.recebido, contas,
        "Dashboard deve incluir as baixas do PDV"
    );
    let serie = c
        .services
        .financeiro
        .serie_recebido(Some(hoje), Some(hoje))
        .await
        .unwrap();
    assert_eq!(serie[0].valor, contas);
    assert_eq!(serie[0].quantidade, 6);
}

#[sqlx::test(migrations = "../../migrations")]
async fn fluxo_usa_data_da_baixa_e_somente_saldo_do_checkout_sem_baixa(pool: PgPool) {
    let c = cenario(pool.clone()).await;
    let hoje = clarituz_shared::time::hoje();
    let ontem = hoje - Duration::days(1);
    let id = abrir_estadia(&pool, &c, hoje, 201).await;
    baixar(&c, id, ontem, dec!(200)).await;
    let cartao: i64 =
        sqlx::query_scalar("SELECT id FROM forma_pagamento WHERE nome = 'Cartão de Crédito'")
            .fetch_one(&pool)
            .await
            .unwrap();
    fechar(&c, id, cartao).await;
    let fluxo = c
        .services
        .tesouraria
        .fluxo_caixa(Some(hoje), Some(hoje))
        .await
        .unwrap();
    assert_eq!(fluxo.saldo_abertura, dec!(200));
    assert_eq!(fluxo.total_entradas, dec!(500));
    let meios = c
        .services
        .financeiro
        .recebido_por_pagamento(Some(ontem), Some(hoje))
        .await
        .unwrap();
    assert!(
        meios
            .iter()
            .any(|p| p.rotulo == "Dinheiro" && p.valor == dec!(200))
    );
    assert!(
        meios
            .iter()
            .any(|p| p.rotulo == "Cartão de Crédito" && p.valor == dec!(500))
    );

    // Um estorno mantém a entrada histórica (bruta) e gera saída na data da devolução.
    sqlx::query("UPDATE consumo SET status = 'reembolsado' WHERE idreserva = $1")
        .bind(id)
        .execute(&pool)
        .await
        .unwrap();
    sqlx::query(
        "INSERT INTO reembolso (idconsumo, idreserva, valor, criado_em)
         SELECT id, idreserva, 700, ($2::date::timestamp AT TIME ZONE 'America/Sao_Paulo')
         FROM consumo WHERE idreserva = $1",
    )
    .bind(id)
    .bind(hoje + Duration::days(1))
    .execute(&pool)
    .await
    .unwrap();
    let amanha = hoje + Duration::days(1);
    let fluxo = c
        .services
        .tesouraria
        .fluxo_caixa(Some(amanha), Some(amanha))
        .await
        .unwrap();
    assert_eq!(fluxo.saldo_abertura, dec!(700));
    assert_eq!(fluxo.total_entradas, dec!(0));
    assert_eq!(fluxo.total_saidas, dec!(700));
    assert_eq!(fluxo.saldo_final_previsto, dec!(0));
}

#[sqlx::test(migrations = "../../migrations")]
async fn pagamento_online_com_e_sem_espelho_aparece_uma_vez_no_caixa(pool: PgPool) {
    let c = cenario(pool.clone()).await;
    let hoje = clarituz_shared::time::hoje();
    let id = abrir_estadia(&pool, &c, hoje, 201).await;

    let pago: i64 = sqlx::query_scalar(
        "INSERT INTO pagamento (idreserva, tipo, status, valor_centavos, paid_em)
         VALUES ($1, 'sinal', 'pago', 25000, now()) RETURNING id",
    )
    .bind(id)
    .fetch_one(&pool)
    .await
    .unwrap();
    fechar(&c, id, c.idforma_pagamento).await;

    let antes = c
        .services
        .financeiro
        .resumo(Some(hoje), Some(hoje))
        .await
        .unwrap();
    assert_eq!(antes.recebido, dec!(700));
    assert_eq!(antes.recebido_online, dec!(250));

    let espelho: i64 = sqlx::query_scalar(
        "INSERT INTO lancamento (tipo, descricao, documento, idreserva, valor,
                                  valor_liquidado, vencimento, status)
         VALUES ('receber','Espelho QA',$1,$2,250,250,$3,'liquidado') RETURNING id",
    )
    .bind(format!("pagamento-{pago}"))
    .bind(id)
    .bind(hoje)
    .fetch_one(&pool)
    .await
    .unwrap();
    sqlx::query(
        "INSERT INTO baixa_lancamento (idlancamento, idconta_financeira, data, valor)
         VALUES ($1,$2,$3,250)",
    )
    .bind(espelho)
    .bind(c.idconta_financeira)
    .bind(hoje)
    .execute(&pool)
    .await
    .unwrap();

    let fluxo = c
        .services
        .tesouraria
        .fluxo_caixa(Some(hoje), Some(hoje))
        .await
        .unwrap();
    let depois = c
        .services
        .financeiro
        .resumo(Some(hoje), Some(hoje))
        .await
        .unwrap();
    assert_eq!(fluxo.total_entradas, dec!(700));
    assert_eq!(depois.recebido, dec!(700));
    assert_eq!(depois.recebido_online, dec!(250));
}
