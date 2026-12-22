mod common;

use chrono::{Duration, Utc};
use clarituz_application::dto::{RecebimentoReservaInput, ReservaPublicaInput};
use clarituz_domain::enums::{PagamentoReservaSite, StatusReserva, TipoPagamento};
use clarituz_domain::ports::PagamentoRepository;
use clarituz_infrastructure::repositories::PgPagamentoRepository;
use common::{cenario, datas};
use rust_decimal::Decimal;
use serde_json::json;
use sqlx::PgPool;

fn entrada(idacomodacao: i64, escolha: &str) -> serde_json::Value {
    let (check_in, check_out) = datas();
    json!({
        "pagamento": escolha,
        "idacomodacao": idacomodacao,
        "check_in": check_in,
        "check_out": check_out,
        "hospedes": 2,
        "nome": "Visitante QA",
        "email": "publico@fixture.invalid",
        "telefone": "(48) 99999-0011",
        "aceito_termos": true,
    })
}

#[test]
fn modalidade_publica_rejeita_valor_nao_suportado_e_preserva_ausencia() {
    assert!(serde_json::from_value::<ReservaPublicaInput>(entrada(1, "boleto")).is_err());
    let mut legado = entrada(1, "pix");
    legado.as_object_mut().unwrap().remove("pagamento");
    let input: ReservaPublicaInput = serde_json::from_value(legado).unwrap();
    assert_eq!(input.pagamento, None);
}

#[sqlx::test(migrations = "../../migrations")]
async fn recepcao_fica_pendente_sem_qr_e_perde_hold_se_nao_confirmada(pool: PgPool) {
    validar_recepcao(pool).await;
}

#[sqlx::test(migrations = "../../migrations")]
async fn recepcao_com_infinitepay_habilitado(pool: PgPool) {
    sqlx::query("UPDATE infinitepay_config SET ativo=true, handle='fixture', minutos=12")
        .execute(&pool)
        .await
        .unwrap();
    validar_recepcao(pool).await;
}

#[sqlx::test(migrations = "../../migrations")]
async fn infinitepay_respeita_prazo_e_impede_checkout_concorrente(pool: PgPool) {
    let c = cenario(pool.clone()).await;
    sqlx::query("UPDATE infinitepay_config SET ativo=true, handle='fixture', minutos=12")
        .execute(&pool)
        .await
        .unwrap();
    let input = serde_json::from_value(entrada(c.idacomodacao, "infinitepay")).unwrap();
    let criada = c
        .services
        .reservas
        .criar_reserva_site(input, None)
        .await
        .unwrap();
    assert_eq!(criada.status, "aguardando_infinitepay");
    let prazo = criada.expira_em.unwrap() - Utc::now();
    assert!((690..=720).contains(&prazo.num_seconds()));
    let token = criada.token_publico.unwrap();
    assert!(
        !c.services
            .pagamentos_online
            .status_publico(token)
            .await
            .unwrap()
            .confirmada
    );
    assert!(c
        .services
        .pagamentos_online
        .valor_cobranca_publico(token, TipoPagamento::Integral)
        .await
        .is_err());
}

async fn validar_recepcao(pool: PgPool) {
    let c = cenario(pool.clone()).await;
    let input: ReservaPublicaInput =
        serde_json::from_value(entrada(c.idacomodacao, "recepcao")).unwrap();
    let antes = Utc::now();
    let criada = c
        .services
        .reservas
        .criar_reserva_site(input, None)
        .await
        .unwrap();
    let id = criada.idreserva.unwrap();
    let token = criada.token_publico.unwrap();
    let expira = criada.expira_em.unwrap();
    assert_eq!(criada.status, "aguardando_recepcao");
    assert!(expira >= antes + Duration::minutes(29));
    assert!(expira <= Utc::now() + Duration::minutes(30));
    let status = c
        .services
        .pagamentos_online
        .status_publico(token)
        .await
        .unwrap();
    assert_eq!(status.pagamento, Some(PagamentoReservaSite::Recepcao));
    assert_eq!(status.expira_em, Some(expira));
    assert!(!status.confirmada && !status.prazo_expirado);
    let erro = c
        .services
        .pagamentos_online
        .valor_cobranca_publico(token, TipoPagamento::Integral)
        .await
        .unwrap_err();
    assert!(erro.to_string().contains("pagamento na recepção"));

    sqlx::query("UPDATE reserva SET expira_em = now() - interval '1 second' WHERE id = $1")
        .bind(id)
        .execute(&pool)
        .await
        .unwrap();
    let status = c
        .services
        .pagamentos_online
        .status_publico(token)
        .await
        .unwrap();
    assert!(
        status.prazo_expirado,
        "o prazo é visível mesmo antes do sweeper"
    );
    let repo = PgPagamentoRepository::new(pool.clone());
    assert!(repo
        .holds_expirados(10)
        .await
        .unwrap()
        .contains(&(id, None)));
    repo.expirar_hold(id, None).await.unwrap();
    let status = c
        .services
        .pagamentos_online
        .status_publico(token)
        .await
        .unwrap();
    assert_eq!(status.status_reserva, StatusReserva::Cancelada);
    assert!(!status.confirmada);
}

#[sqlx::test(migrations = "../../migrations")]
async fn pix_permite_cotacao_no_hold_e_baixa_manual_confirma_sem_cobrar_de_novo(pool: PgPool) {
    let c = cenario(pool.clone()).await;
    let input: ReservaPublicaInput =
        serde_json::from_value(entrada(c.idacomodacao, "pix")).unwrap();
    let criada = c
        .services
        .reservas
        .criar_reserva_site(input, None)
        .await
        .unwrap();
    let id = criada.idreserva.unwrap();
    let token = criada.token_publico.unwrap();
    assert_eq!(criada.status, "aguardando_pix");
    let status = c
        .services
        .pagamentos_online
        .status_publico(token)
        .await
        .unwrap();
    assert_eq!(status.pagamento, Some(PagamentoReservaSite::Pix));
    assert!(!status.confirmada);
    assert_eq!(
        c.services
            .pagamentos_online
            .valor_cobranca_publico(token, TipoPagamento::Integral)
            .await
            .unwrap(),
        (id, 70_000)
    );

    c.services
        .tesouraria
        .receber_em_reserva(
            &c.ator,
            id,
            RecebimentoReservaInput {
                idconta_financeira: c.idconta_financeira,
                valor: Decimal::new(69999, 2),
                data: None,
                idforma_pagamento: Some(c.idforma_pagamento),
                observacao: None,
                comprovante: None,
            },
        )
        .await
        .unwrap();
    let parcial = c
        .services
        .pagamentos_online
        .status_publico(token)
        .await
        .unwrap();
    assert!(!parcial.confirmada);
    assert!(!parcial.pagamento_confirmado);
    assert_eq!(parcial.pago_centavos, 69_999);
    assert_eq!(
        c.services
            .pagamentos_online
            .valor_cobranca_publico(token, TipoPagamento::Integral)
            .await
            .unwrap(),
        (id, 1),
    );
    c.services
        .tesouraria
        .receber_em_reserva(
            &c.ator,
            id,
            RecebimentoReservaInput {
                idconta_financeira: c.idconta_financeira,
                valor: Decimal::new(1, 2),
                data: None,
                idforma_pagamento: Some(c.idforma_pagamento),
                observacao: None,
                comprovante: None,
            },
        )
        .await
        .unwrap();
    assert!(c
        .services
        .pagamentos_online
        .valor_cobranca_publico(token, TipoPagamento::Integral)
        .await
        .is_err());

    sqlx::query("UPDATE reserva SET expira_em = now() - interval '1 second' WHERE id = $1")
        .bind(id)
        .execute(&pool)
        .await
        .unwrap();
    let status = c
        .services
        .pagamentos_online
        .status_publico(token)
        .await
        .unwrap();
    assert!(status.confirmada);
    assert_eq!(status.pago_centavos, 70_000);
    assert!(!status.prazo_expirado);
    assert_eq!(status.expira_em, None, "não mostra prazo após confirmação");
    let repo = PgPagamentoRepository::new(pool.clone());
    assert!(!repo
        .holds_expirados(10)
        .await
        .unwrap()
        .iter()
        .any(|r| r.0 == id));
}

#[sqlx::test(migrations = "../../migrations")]
async fn recepcao_com_garantia_explicitamente_habilitada_nao_expira_nem_registra_pagamento(
    pool: PgPool,
) {
    let c = common::cenario_com_recepcao_garantida(pool.clone(), true).await;
    assert!(c.services.reservas.recepcao_garante_reserva());
    let body = entrada(c.idacomodacao, "recepcao");
    let input: ReservaPublicaInput = serde_json::from_value(body.clone()).unwrap();
    let criada = c
        .services
        .reservas
        .criar_reserva_site(input, None)
        .await
        .unwrap();
    let id = criada.idreserva.unwrap();
    let token = criada.token_publico.unwrap();
    assert_eq!(criada.status, "reserva_pagamento_recepcao");
    assert_eq!(criada.expira_em, None);

    sqlx::query("UPDATE reserva SET criado_em = now() - interval '31 minutes' WHERE id = $1")
        .bind(id)
        .execute(&pool)
        .await
        .unwrap();
    let status = c
        .services
        .pagamentos_online
        .status_publico(token)
        .await
        .unwrap();
    assert!(status.confirmada);
    assert!(!status.pagamento_confirmado);
    assert_eq!(status.pago_centavos, 0);
    assert_eq!(status.expira_em, None);
    assert!(!status.prazo_expirado);
    let repo = PgPagamentoRepository::new(pool.clone());
    assert!(!repo
        .holds_expirados(10)
        .await
        .unwrap()
        .iter()
        .any(|r| r.0 == id));

    // A garantia ocupa a mesma unidade na regra de inventário, sem criar
    // título de pagamento e sem habilitar QR ou reclassificar reservas antigas.
    let repetida = c
        .services
        .reservas
        .criar_reserva_site(serde_json::from_value(body).unwrap(), None)
        .await
        .unwrap();
    assert_eq!(repetida.status, "consulta_registrada");
    assert!(c
        .services
        .pagamentos_online
        .valor_cobranca_publico(token, TipoPagamento::Integral)
        .await
        .is_err());
    let qtd: i64 = sqlx::query_scalar("SELECT COUNT(*) FROM pagamento WHERE idreserva = $1")
        .bind(id)
        .fetch_one(&pool)
        .await
        .unwrap();
    assert_eq!(qtd, 0);

    let (_, saida) = datas();
    let mut legado = entrada(c.idacomodacao, "pix");
    let objeto = legado.as_object_mut().unwrap();
    objeto.remove("pagamento");
    objeto.insert("check_in".to_owned(), json!(saida + Duration::days(1)));
    objeto.insert("check_out".to_owned(), json!(saida + Duration::days(3)));
    let legado = c
        .services
        .reservas
        .criar_reserva_site(serde_json::from_value(legado).unwrap(), None)
        .await
        .unwrap();
    assert_eq!(legado.status, "reserva_criada");
    assert!(legado.expira_em.is_some(), "flag somente opt-in explícito");
}
