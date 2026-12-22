mod common;

use std::time::Duration;

use chrono::Utc;
use clarituz_application::dto::{CancelarReservaRequest, CheckoutRequest};
use clarituz_shared::time;
use common::{cenario, datas, input_reserva};
use sqlx::PgPool;

#[sqlx::test(migrations = "../../migrations")]
async fn notificacoes_distinguem_hospede_do_operador_no_ciclo_da_reserva(pool: PgPool) {
    let c = cenario(pool.clone()).await;
    let titular = "JOÃO d’Ação QA";
    sqlx::query("UPDATE cliente SET nome = $1 WHERE id = $2")
        .bind(titular)
        .bind(c.idcliente)
        .execute(&pool)
        .await
        .unwrap();
    let hoje = time::hoje();
    let do_turno = c
        .services
        .reservas
        .criar(
            &c.ator,
            input_reserva(&c, hoje, hoje + chrono::Duration::days(1)),
        )
        .await
        .unwrap();
    c.services
        .reservas
        .checkin(&c.ator, do_turno.id, Utc::now())
        .await
        .unwrap();
    c.services
        .reservas
        .checkout(
            &c.ator,
            do_turno.id,
            CheckoutRequest {
                recebimento: None,
                idforma_pagamento: c.idforma_pagamento,
                total_desconto: None,
                adicionais: vec![],
            },
        )
        .await
        .unwrap();
    let (entrada, saida) = datas();
    let a_cancelar = c
        .services
        .reservas
        .criar(&c.ator, input_reserva(&c, entrada, saida))
        .await
        .unwrap();
    c.services
        .reservas
        .cancelar(
            &c.ator,
            a_cancelar.id,
            CancelarReservaRequest {
                motivo: Some("Cancelamento fictício QA".into()),
                login_admin: None,
                senha_admin: None,
            },
        )
        .await
        .unwrap();

    let avisos = tokio::time::timeout(Duration::from_secs(5), async {
        loop {
            let rows = sqlx::query_as::<_, (String, String, Option<i64>, Option<String>, i16)>(
                "SELECT titulo, mensagem, autor_id, autor_nome, ate_nivel
                 FROM notificacao WHERE (dados->>'idreserva') IN ($1,$2)
                 AND (titulo LIKE 'Nova reserva #%'
                    OR titulo IN ('Check-in realizado', 'Check-out realizado', 'Reserva cancelada'))
                 ORDER BY id",
            )
            .bind(do_turno.id.to_string())
            .bind(a_cancelar.id.to_string())
            .fetch_all(&pool)
            .await
            .unwrap();
            if rows.len() >= 5 {
                break rows;
            }
            tokio::time::sleep(Duration::from_millis(30)).await;
        }
    })
    .await
    .expect("avisos persistidos");
    assert_eq!(avisos.len(), 5);
    for (titulo, mensagem, autor_id, autor_nome, nivel) in avisos {
        assert!(
            mensagem.contains(&format!("Hóspede: {titular}.")),
            "{titulo}: {mensagem}"
        );
        assert!(!mensagem.contains(&c.ator.nome), "{titulo}: {mensagem}");
        assert_eq!(autor_id, Some(c.ator.id));
        assert_eq!(autor_nome.as_deref(), Some(c.ator.nome.as_str()));
        assert_eq!(nivel, 3);
        if titulo.starts_with("Nova reserva") {
            assert!(mensagem.contains("Reserva registrada em Suíte Teste Nº101"));
        }
    }
}
