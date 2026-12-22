mod common;

use chrono::Duration;
use clarituz_application::dto::{CheckoutRequest, RecebimentoCheckoutInput};
use clarituz_domain::enums::StatusReserva;
use common::{cenario, input_reserva};
use rust_decimal::Decimal;
use rust_decimal_macros::dec;
use sqlx::PgPool;

#[sqlx::test(migrations = "../../migrations")]
async fn checkout_liquida_uma_vez_e_protege_o_valor_confirmado(pool: PgPool) {
    let c = cenario(pool.clone()).await;
    let hoje = clarituz_shared::time::hoje();
    let reserva = c
        .services
        .reservas
        .criar(&c.ator, input_reserva(&c, hoje, hoje + Duration::days(2)))
        .await
        .expect("reserva");
    c.services
        .reservas
        .checkin(&c.ator, reserva.id, chrono::Utc::now())
        .await
        .expect("check-in");
    let req = |saldo| CheckoutRequest {
        recebimento: Some(RecebimentoCheckoutInput {
            idconta_financeira: c.idconta_financeira,
            saldo_confirmado: saldo,
        }),
        idforma_pagamento: c.idforma_pagamento,
        total_desconto: None,
        adicionais: vec![],
    };
    assert!(c
        .services
        .reservas
        .checkout(&c.ator, reserva.id, req(dec!(690)))
        .await
        .is_err());
    let antes = c
        .services
        .tesouraria
        .recebimentos_da_reserva(reserva.id)
        .await
        .unwrap();
    assert!(antes.is_empty());
    let (finalizada, conta) = c
        .services
        .reservas
        .checkout(&c.ator, reserva.id, req(dec!(700)))
        .await
        .expect("liquidação e fechamento atômicos");
    assert_eq!(finalizada.status, StatusReserva::Finalizada);
    assert_eq!(conta.valor_final, Some(dec!(700)));
    assert!(c
        .services
        .reservas
        .checkout(&c.ator, reserva.id, req(dec!(700)))
        .await
        .is_err());
    let baixas = c
        .services
        .tesouraria
        .recebimentos_da_reserva(reserva.id)
        .await
        .unwrap();
    assert_eq!(baixas.len(), 1);
    assert_eq!(baixas[0].valor, dec!(700));
    let total: Decimal =
        sqlx::query_scalar("SELECT SUM(valor_liquidado) FROM lancamento WHERE idreserva=$1")
            .bind(reserva.id)
            .fetch_one(&pool)
            .await
            .unwrap();
    assert_eq!(total, dec!(700));
}
