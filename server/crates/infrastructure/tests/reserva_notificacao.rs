//! P3 do QA: o aviso usa o identificador de negócio do quarto, não a chave do banco.

mod common;

use std::time::Duration;

use common::{cenario, datas, input_reserva};
use serde_json::{json, Value};
use sqlx::{postgres::PgListener, PgPool};

#[sqlx::test(migrations = "../../migrations")]
async fn nova_reserva_notifica_numero_do_quarto_e_id_da_reserva_uma_vez(pool: PgPool) {
    let c = cenario(pool.clone()).await;
    let numero_quarto = 101;
    assert_ne!(c.idacomodacao, numero_quarto);

    let mut listener = PgListener::connect_with(&pool).await.unwrap();
    listener.listen("clarituz_aviso").await.unwrap();

    let (entrada, saida) = datas();
    let reserva = c
        .services
        .reservas
        .criar(&c.ator, input_reserva(&c, entrada, saida))
        .await
        .expect("criar reserva");

    let evento = tokio::time::timeout(Duration::from_secs(5), listener.recv())
        .await
        .expect("aguardar o aviso persistido")
        .expect("receber NOTIFY");
    let aviso: Value = serde_json::from_str(evento.payload()).unwrap();
    assert_eq!(
        aviso["titulo"],
        json!(format!("Nova reserva #{}", reserva.id))
    );
    assert!(aviso["mensagem"]
        .as_str()
        .unwrap()
        .contains("Suíte Teste Nº101"));
    assert_eq!(aviso["dados"]["idreserva"], json!(reserva.id));
    assert_eq!(aviso["dados"]["idacomodacao"], json!(c.idacomodacao));
    assert_eq!(aviso["dados"]["acomodacao_numero"], json!(numero_quarto));

    let id_persistido = sqlx::query_scalar::<_, i64>(
        "SELECT id FROM notificacao WHERE dados->>'idreserva' = $1 ORDER BY id",
    )
    .bind(reserva.id.to_string())
    .fetch_all(&pool)
    .await
    .unwrap();
    assert_eq!(id_persistido, vec![aviso["id"].as_i64().unwrap()]);
}
