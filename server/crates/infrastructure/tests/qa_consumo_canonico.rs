mod common;

use chrono::Utc;
use clarituz_application::dto::{AdicionalInput, CheckoutRequest};
use clarituz_domain::enums::StatusReserva;
use clarituz_domain::ports::FiltroReserva;
use clarituz_shared::{time, PageParams};
use common::{cenario, input_reserva};
use rust_decimal_macros::dec;
use sqlx::PgPool;

#[sqlx::test(migrations = "../../migrations")]
async fn consumo_canonico_no_resumo_detalhe_e_pdv(pool: PgPool) {
    let c = cenario(pool.clone()).await;
    let reservas = &c.services.reservas;
    let pdv = &c.services.pdv;
    let hoje = time::hoje();
    let r = reservas
        .criar(&c.ator, input_reserva(&c, hoje, hoje.succ_opt().unwrap()))
        .await
        .unwrap();
    let listar = || async {
        reservas
            .listar(
                FiltroReserva {
                    periodo: None,
                    idcliente: Some(c.idcliente),
                    status: None,
                    idacomodacao: None,
                    busca: None,
                    saida_em: None,
                    saida_ate: None,
                    agrupar_estadia: false,
                },
                PageParams::default(),
            )
            .await
            .unwrap()
            .items
            .into_iter()
            .find(|x| x.id == r.id)
            .unwrap()
    };
    let ler_pdv = || async {
        pdv.listar_estadias()
            .await
            .unwrap()
            .into_iter()
            .find(|x| x.id == r.id)
            .unwrap()
    };
    // Diária de R$350 por si só não é consumo.
    assert!(!listar().await.consumo_lancado);
    assert!(!reservas.detalhe(r.id).await.unwrap().consumo_lancado);
    reservas.checkin(&c.ator, r.id, Utc::now()).await.unwrap();
    assert!(!ler_pdv().await.consumo_lancado);

    // Um adicional positivo aparece nas mesmas três superfícies.
    reservas
        .lancar_adicional(
            &c.ator,
            r.id,
            AdicionalInput {
                motivo: "Adicional QA".into(),
                valor: dec!(17),
            },
        )
        .await
        .unwrap();
    let confirm = listar().await;
    assert!(confirm.consumo_lancado);
    assert!(reservas.detalhe(r.id).await.unwrap().consumo_lancado);
    assert_eq!(ler_pdv().await.valor_lancado, dec!(17));
    assert!(ler_pdv().await.consumo_lancado);

    // Preservar o selo depois de concluir a reserva; só sai do PDV porque deixou a estadia.
    let (finalizada, _) = reservas
        .checkout(
            &c.ator,
            r.id,
            CheckoutRequest {
                idforma_pagamento: c.idforma_pagamento,
                total_desconto: None,
                adicionais: vec![],
                recebimento: None,
            },
        )
        .await
        .unwrap();
    assert_eq!(finalizada.status, StatusReserva::Finalizada);
    assert!(listar().await.consumo_lancado);
    assert!(reservas.detalhe(r.id).await.unwrap().consumo_lancado);
    assert!(pdv.listar_estadias().await.unwrap().is_empty());

    for status in ["reembolsado", "cancelado"] {
        sqlx::query("UPDATE consumo SET status = $2::consumo_status WHERE idreserva = $1")
            .bind(r.id)
            .bind(status)
            .execute(&pool)
            .await
            .unwrap();
        assert!(
            !listar().await.consumo_lancado,
            "status sem consumo: {status}"
        );
        assert!(!reservas.detalhe(r.id).await.unwrap().consumo_lancado);
    }
}
