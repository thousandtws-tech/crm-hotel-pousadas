//! Regressão P5: a chegada antecipada pode ser concluída apenas pelo administrador,
//! com a disponibilidade confirmada e o acréscimo aceito, em uma transação.

mod common;

use chrono::{Duration, Utc};
use clarituz_domain::enums::{NivelAcesso, StatusReserva};
use clarituz_domain::ports::AntecipacaoCheckin;
use common::{cenario, input_reserva};
use rust_decimal_macros::dec;
use sqlx::PgPool;

#[sqlx::test(migrations = "../../migrations")]
async fn antecipacao_requer_aceite_e_disponibilidade_e_cobra_uma_vez(pool: PgPool) {
    let c = cenario(pool.clone()).await;
    let hoje = clarituz_shared::time::hoje();
    let entrada = hoje + Duration::days(1);
    let saida = hoje + Duration::days(3);
    let reservas = &c.services.reservas;
    let reserva = reservas
        .criar(&c.ator, input_reserva(&c, entrada, saida))
        .await
        .unwrap();
    let antes = reservas
        .detalhe(reserva.id)
        .await
        .unwrap()
        .consumo
        .unwrap()
        .valor_estadia;
    let mut proposta = AntecipacaoCheckin {
        entrada: hoje,
        entrada_prevista: entrada,
        saida_prevista: saida,
        idacomodacao: c.idacomodacao,
        acrescimo: dec!(350),
        motivo: "Hóspede chegou com um dia de antecedência".into(),
    };
    assert_eq!(
        reservas
            .checkin(&c.ator, reserva.id, Utc::now())
            .await
            .unwrap_err()
            .code(),
        "REGRA_NEGOCIO",
    );
    let mut recepcao = c.ator.clone();
    recepcao.nivel = NivelAcesso::Recepcao;
    assert_eq!(
        reservas
            .checkin_com_antecipacao(&recepcao, reserva.id, Utc::now(), Some(proposta.clone()))
            .await
            .unwrap_err()
            .code(),
        "PROIBIDO",
    );
    proposta.acrescimo = dec!(1);
    assert_eq!(
        reservas
            .checkin_com_antecipacao(&c.ator, reserva.id, Utc::now(), Some(proposta.clone()))
            .await
            .unwrap_err()
            .code(),
        "CONFLITO",
    );
    proposta.acrescimo = dec!(350);
    let bloqueio = reservas
        .bloquear(&c.ator, c.idacomodacao, hoje, hoje, "Manutenção")
        .await
        .unwrap();
    assert_eq!(
        reservas
            .checkin_com_antecipacao(&c.ator, reserva.id, Utc::now(), Some(proposta.clone()))
            .await
            .unwrap_err()
            .code(),
        "CONFLITO",
    );
    let ainda_pendente = reservas.detalhe(reserva.id).await.unwrap();
    assert_eq!(ainda_pendente.status, StatusReserva::Pendente);
    assert_eq!(ainda_pendente.entradaprevista, entrada);
    assert_eq!(ainda_pendente.consumo.unwrap().valor_estadia, antes);
    reservas.desbloquear(&c.ator, bloqueio.id).await.unwrap();

    let em = Utc::now();
    let r = reservas
        .checkin_com_antecipacao(&c.ator, reserva.id, em, Some(proposta.clone()))
        .await
        .unwrap();
    assert_eq!(r.status, StatusReserva::Iniciada);
    assert_eq!(r.entradaprevista, hoje);
    assert_eq!(r.saidaprevista, saida);
    assert!(
        reservas
            .checkin_com_antecipacao(&c.ator, reserva.id, em, Some(proposta))
            .await
            .is_err()
    );
    let depois = reservas
        .detalhe(reserva.id)
        .await
        .unwrap()
        .consumo
        .unwrap()
        .valor_estadia;
    assert_eq!(depois, antes + dec!(350));
    let logs: i64 = sqlx::query_scalar(
        "SELECT COUNT(*) FROM log WHERE tabela = 'reserva' AND idtabela = $1 AND acao = 'checkin_antecipado'",
    ).bind(reserva.id).fetch_one(&pool).await.unwrap();
    assert_eq!(logs, 1);
}
