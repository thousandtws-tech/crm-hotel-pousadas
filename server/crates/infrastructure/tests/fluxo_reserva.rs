//! e2e do fluxo crítico de reserva — services reais, repositórios PG
//! reais, constraint anti-overbooking e auditoria no banco de verdade.
//! `#[sqlx::test]` cria um database fresco por caso e roda as migrations.
//!
//! Requer `DATABASE_URL` (ex.: `docker compose up -d postgres` e
//! `postgres://clarituz:clarituz@localhost:5432/clarituz`); na CI o job
//! sobe um postgres:17 service.

mod common;

use chrono::{Duration, NaiveDate, Utc};
use clarituz_application::dto::{
    AdicionalInput, CancelarReservaRequest, CheckoutRequest, ItemConsumidoRequest,
    ReservaPublicaInput,
};
use clarituz_domain::enums::{StatusConsumo, StatusReserva};
use common::{cenario, datas, input_reserva};
use rust_decimal_macros::dec;
use sqlx::PgPool;

// O relógio do check-in acompanha a entrada planejada dos casos sintéticos.
fn instante_operacional(entrada: NaiveDate) -> chrono::DateTime<Utc> {
    entrada.and_hms_opt(15, 0, 0).unwrap().and_utc()
}

#[sqlx::test(migrations = "../../migrations")]
async fn turno_lista_sem_total_preserva_filtros_e_limites(pool: PgPool) {
    use clarituz_domain::ports::reserva::FiltroReserva;
    let c = cenario(pool).await;
    let (entrada, saida) = datas();
    let a = c
        .services
        .reservas
        .criar(&c.ator, input_reserva(&c, entrada, saida))
        .await
        .unwrap();
    let b = c
        .services
        .reservas
        .criar(
            &c.ator,
            input_reserva(&c, saida + Duration::days(1), saida + Duration::days(3)),
        )
        .await
        .unwrap();
    let page = clarituz_shared::pagination::PageParams {
        page: 1,
        per_page: 1,
    };
    let filtro = |status| FiltroReserva {
        periodo: None,
        status: Some(status),
        idacomodacao: None,
        idcliente: None,
        busca: None,
        saida_em: None,
        saida_ate: None,
        agrupar_estadia: false,
    };
    let reservas = &c.services.reservas;
    let totalizado = reservas
        .listar(filtro(StatusReserva::Pendente), page)
        .await
        .unwrap();
    let turno = reservas
        .listar_itens(filtro(StatusReserva::Pendente), page)
        .await
        .unwrap();
    assert_eq!(totalizado.total, 2);
    assert_eq!(
        turno.iter().map(|r| r.id).collect::<Vec<_>>(),
        vec![totalizado.items[0].id]
    );
    assert_eq!(turno[0].id, b.id);
    reservas
        .checkin(&c.ator, a.id, instante_operacional(entrada))
        .await
        .unwrap();
    let na_casa = reservas
        .listar_itens(filtro(StatusReserva::Iniciada), page)
        .await
        .unwrap();
    assert_eq!(na_casa.iter().map(|r| r.id).collect::<Vec<_>>(), vec![a.id]);
}

#[sqlx::test(migrations = "../../migrations")]
async fn pacote_exato(pool: PgPool) {
    let c = cenario(pool.clone()).await;
    let (entrada, _) = datas();
    let mut input = input_reserva(&c, entrada, entrada + Duration::days(7));
    input.valor_pacote = Some(dec!(3700.00));
    let r = c.services.reservas.criar(&c.ator, input).await.unwrap();
    assert_eq!(r.valordiaria, dec!(528.57));
    let total: rust_decimal::Decimal =
        sqlx::query_scalar("SELECT valor_estadia FROM consumo WHERE idreserva=$1")
            .bind(r.id)
            .fetch_one(&pool)
            .await
            .unwrap();
    assert_eq!(total, dec!(3700.00));
}

/// reserva → check-in → item do frigobar → check-out com adicional e
/// desconto — verifica status, valores e trilha de auditoria.
#[sqlx::test(migrations = "../../migrations")]
async fn fluxo_estadia_completo(pool: PgPool) {
    let c = cenario(pool.clone()).await;
    let (entrada, saida) = datas();

    let reserva = c
        .services
        .reservas
        .criar(&c.ator, input_reserva(&c, entrada, saida))
        .await
        .expect("criar reserva");
    assert_eq!(reserva.status, StatusReserva::Pendente);
    assert_eq!(reserva.valordiaria, dec!(350.00));

    let reserva = c
        .services
        .reservas
        .checkin(&c.ator, reserva.id, instante_operacional(entrada))
        .await
        .expect("check-in");
    assert_eq!(reserva.status, StatusReserva::Iniciada);
    assert!(reserva.checkin_em.is_some());

    let item = c
        .services
        .reservas
        .registrar_item_consumido(
            &c.ator,
            reserva.id,
            ItemConsumidoRequest {
                iditem_frigobar: c.iditem_frigobar,
                quantidade: 2,
            },
        )
        .await
        .expect("lançar item");
    assert_eq!(item.valor_total, dec!(10.00));

    let (reserva, consumo) = c
        .services
        .reservas
        .checkout(
            &c.ator,
            reserva.id,
            CheckoutRequest {
                recebimento: None,
                idforma_pagamento: c.idforma_pagamento,
                total_desconto: Some(dec!(50.00)),
                adicionais: vec![AdicionalInput {
                    motivo: "early check-in".into(),
                    valor: dec!(30.00),
                }],
            },
        )
        .await
        .expect("check-out");

    // 2 diárias × 350 + 10 frigobar + 30 adicional − 50 desconto = 690
    assert_eq!(reserva.status, StatusReserva::Finalizada);
    assert!(reserva.checkout_em.is_some());
    assert_eq!(consumo.status, StatusConsumo::Concluido);
    assert_eq!(consumo.valor_estadia, dec!(700.00));
    assert_eq!(consumo.valor_itens, dec!(10.00));
    assert_eq!(consumo.valor_final, Some(dec!(690.00)));

    // trilha: cadastro + checkin + consumo + checkout na mesma reserva
    let logs = sqlx::query_scalar::<_, i64>(
        "SELECT COUNT(*) FROM log WHERE tabela = 'reserva' AND idtabela = $1",
    )
    .bind(reserva.id)
    .fetch_one(&pool)
    .await
    .unwrap();
    assert_eq!(logs, 3, "cadastro + check-in + check-out auditados");
}

/// O período sobreposto é barrado pela exclusion constraint do Postgres
/// (GiST no daterange) — `23P01` vira `DomainError::Conflito`.
#[sqlx::test(migrations = "../../migrations")]
async fn overbooking_bloqueado(pool: PgPool) {
    let c = cenario(pool).await;
    let (entrada, saida) = datas();

    c.services
        .reservas
        .criar(&c.ator, input_reserva(&c, entrada, saida))
        .await
        .expect("primeira reserva");

    let err = c
        .services
        .reservas
        .criar(
            &c.ator,
            input_reserva(&c, entrada + Duration::days(1), saida),
        )
        .await
        .expect_err("segunda reserva sobreposta deve falhar");
    assert_eq!(err.code(), "CONFLITO");

    // janela começando no dia seguinte à saída é permitida (o constraint
    // cobre as noites: range [entrada, saida) — checkout não ocupa noite)
    let ok = c
        .services
        .reservas
        .criar(
            &c.ator,
            input_reserva(&c, saida + Duration::days(1), saida + Duration::days(3)),
        )
        .await;
    assert!(ok.is_ok(), "período seguinte à saída deve ser aceito");
}

#[sqlx::test(migrations = "../../migrations")]
async fn cancelamento_de_pendente(pool: PgPool) {
    let c = cenario(pool).await;
    let (entrada, saida) = datas();

    let reserva = c
        .services
        .reservas
        .criar(&c.ator, input_reserva(&c, entrada, saida))
        .await
        .expect("criar reserva");

    c.services
        .reservas
        .cancelar(
            &c.ator,
            reserva.id,
            CancelarReservaRequest {
                motivo: Some("hóspede desistiu".into()),
                login_admin: None,
                senha_admin: None,
            },
        )
        .await
        .expect("cancelar");

    let cancelada = c
        .services
        .reservas
        .buscar(reserva.id)
        .await
        .expect("recarregar");
    assert_eq!(cancelada.status, StatusReserva::Cancelada);

    // após cancelar, o período volta a ficar disponível
    let outra = c
        .services
        .reservas
        .criar(&c.ator, input_reserva(&c, entrada, saida))
        .await;
    assert!(outra.is_ok(), "período liberado pelo cancelamento");
}

/// Reserva pública do site: find-or-create do cliente e período ocupado
/// viram `consulta_registrada` (lead), nunca erro.
#[sqlx::test(migrations = "../../migrations")]
async fn reserva_publica_site(pool: PgPool) {
    let c = cenario(pool.clone()).await;
    let (entrada, saida) = datas();

    let input_site = |check_in: NaiveDate, check_out: NaiveDate| ReservaPublicaInput {
        slug: None,
        idacomodacao: Some(c.idacomodacao),
        unidade_exata: false,
        valor_total_esperado_centavos: None,
        pagamento: None,
        check_in,
        check_out,
        hospedes: 2,
        nome: "Visitante Site".into(),
        email: "visitante@exemplo.com".into(),
        telefone: "(48) 99999-0000".into(),
        cpf: None,
        data_nascimento: None,
        observacoes: None,
        early_checkin: None,
        late_checkout: None,
        aceito_termos: true,
        aceito_marketing: false,
        aceito_whatsapp: false,
        telefone_ddi: None,
        codigo_corporativo: None,
    };

    let out = c
        .services
        .reservas
        .criar_reserva_site(input_site(entrada, saida), None)
        .await
        .expect("reserva do site");
    assert_eq!(out.status, "reserva_criada");

    // cliente criado pelo fluxo público (CPF sintético SITE-…)
    let clientes = sqlx::query_scalar::<_, i64>(
        "SELECT COUNT(*) FROM cliente WHERE email = 'visitante@exemplo.com'",
    )
    .fetch_one(&pool)
    .await
    .unwrap();
    assert_eq!(clientes, 1);

    // período agora ocupado → consulta_registrada, não erro nem duplicata
    let out = c
        .services
        .reservas
        .criar_reserva_site(input_site(entrada, saida), None)
        .await
        .expect("período ocupado vira consulta");
    assert_eq!(out.status, "consulta_registrada");

    let reservas = sqlx::query_scalar::<_, i64>("SELECT COUNT(*) FROM reserva")
        .fetch_one(&pool)
        .await
        .unwrap();
    assert_eq!(reservas, 1, "conflito não insere segunda reserva");
}

/// Tarifa por ocupação: a faixa do tipo sobrepõe o valor-base da acomodação
/// (maior faixa <= hóspedes); a disponibilidade reprecifica igual. Tipo sem
/// faixa cai no valor-base — comportamento anterior preservado.
#[sqlx::test(migrations = "../../migrations")]
async fn tarifa_por_ocupacao(pool: PgPool) {
    let c = cenario(pool.clone()).await;
    let (entrada, saida) = datas();

    let idtipo = sqlx::query_scalar::<_, i64>(
        "INSERT INTO tipo_acomodacao (nome) VALUES ('Suíte Faixa') RETURNING id",
    )
    .fetch_one(&pool)
    .await
    .unwrap();
    sqlx::query("UPDATE acomodacao SET idtipo_acomodacao = $1 WHERE id = $2")
        .bind(idtipo)
        .bind(c.idacomodacao)
        .execute(&pool)
        .await
        .unwrap();
    for (h, v) in [(1_i32, "280.00"), (2, "410.00")] {
        sqlx::query(
            "INSERT INTO tarifa_ocupacao (idtipo_acomodacao, hospedes, valor)
             VALUES ($1, $2, $3::numeric)",
        )
        .bind(idtipo)
        .bind(h)
        .bind(v)
        .execute(&pool)
        .await
        .unwrap();
    }

    // reserva de 2 hóspedes → faixa de 2 (410), não o valor-base (350)
    let reserva = c
        .services
        .reservas
        .criar(&c.ator, input_reserva(&c, entrada, saida))
        .await
        .expect("criar reserva");
    assert_eq!(reserva.valordiaria, dec!(410.00));

    // disponibilidade reprecifica por hóspedes; sem parâmetro volta ao base
    let datas_livres = (saida + Duration::days(30), saida + Duration::days(32));
    for (h, esperado) in [
        (Some(1), dec!(280.00)),
        (Some(2), dec!(410.00)),
        (None, dec!(350.00)),
    ] {
        let resp = c
            .services
            .reservas
            .disponibilidade(datas_livres.0, datas_livres.1, None, None, h)
            .await
            .expect("disponibilidade");
        let unit = resp
            .acomodacoes
            .iter()
            .find(|a| a.id == c.idacomodacao)
            .expect("unidade livre");
        assert_eq!(unit.valor, esperado, "hospedes={h:?}");
    }
}

/// Janelas de tarifa_ocupacao: só a faixa cuja janela cobre hoje resolve a
/// diária — janelas passadas e futuras são ignoradas (a escolha antes era
/// indeterminada). A listagem traz `diaria_vigente` resolvida idem.
#[sqlx::test(migrations = "../../migrations")]
async fn diaria_respeita_janela_vigente(pool: PgPool) {
    let c = cenario(pool.clone()).await;
    let hoje = Utc::now().date_naive();

    let idtipo = sqlx::query_scalar::<_, i64>(
        "INSERT INTO tipo_acomodacao (nome) VALUES ('Tipo Janela') RETURNING id",
    )
    .fetch_one(&pool)
    .await
    .unwrap();
    sqlx::query("UPDATE acomodacao SET idtipo_acomodacao = $1 WHERE id = $2")
        .bind(idtipo)
        .bind(c.idacomodacao)
        .execute(&pool)
        .await
        .unwrap();
    // janela vencida (999) / vigente (410) / futura (555) — todas mesma faixa
    for (ini, fim, v) in [
        (
            Some(hoje - Duration::days(30)),
            Some(hoje - Duration::days(20)),
            "999.00",
        ),
        (
            Some(hoje - Duration::days(1)),
            Some(hoje + Duration::days(10)),
            "410.00",
        ),
        (Some(hoje + Duration::days(30)), None, "555.00"),
    ] {
        sqlx::query(
            "INSERT INTO tarifa_ocupacao
                 (idtipo_acomodacao, hospedes, valor, inicio, fim, fim_semana)
             VALUES ($1, 1, $3::numeric, $2, $4, false)",
        )
        .bind(idtipo)
        .bind(ini)
        .bind(v)
        .bind(fim)
        .execute(&pool)
        .await
        .unwrap();
    }

    let acom = c
        .services
        .acomodacoes
        .buscar(c.idacomodacao)
        .await
        .expect("acomodacao");
    let diaria = c
        .services
        .reservas
        .diaria_para(&acom, 2)
        .await
        .expect("diaria");
    assert_eq!(diaria, dec!(410.00));
    assert_eq!(acom.diaria_vigente, Some(dec!(410.00)));
}

/// Sobreposição de tarifa_periodo com a MESMA prioridade é rejeitada (o
/// resolvedor desempataria pelo id, escondendo o conflito); prioridade
/// diferente segue permitida como override legítimo.
#[sqlx::test(migrations = "../../migrations")]
async fn tarifa_periodo_overlap_mesma_prioridade(pool: PgPool) {
    let c = cenario(pool.clone()).await;
    let hoje = Utc::now().date_naive();
    let input =
        |ini: NaiveDate, fim: NaiveDate, prio: i16| clarituz_application::dto::TarifaPeriodoInput {
            inicio: ini,
            fim,
            valor: dec!(500.00),
            rotulo: None,
            prioridade: Some(prio),
        };

    c.services
        .acomodacoes
        .criar_tarifa_periodo(
            &c.ator,
            c.idacomodacao,
            input(hoje, hoje + Duration::days(5), 0),
        )
        .await
        .expect("primeiro período");

    // mesma prioridade sobreposta → rejeita
    assert!(
        c.services
            .acomodacoes
            .criar_tarifa_periodo(
                &c.ator,
                c.idacomodacao,
                input(hoje + Duration::days(3), hoje + Duration::days(8), 0),
            )
            .await
            .is_err(),
        "overlap com mesma prioridade devia falhar"
    );

    // prioridade diferente sobreposta → override legítimo, aceita
    c.services
        .acomodacoes
        .criar_tarifa_periodo(
            &c.ator,
            c.idacomodacao,
            input(hoje + Duration::days(3), hoje + Duration::days(8), 5),
        )
        .await
        .expect("override com prioridade maior");

    // mesma prioridade sem overlap → aceita
    c.services
        .acomodacoes
        .criar_tarifa_periodo(
            &c.ator,
            c.idacomodacao,
            input(hoje + Duration::days(10), hoje + Duration::days(12), 0),
        )
        .await
        .expect("mesma prioridade sem overlap");
}

/// Bloquear um período com reserva ativa esconde o hóspede no mapa — o
/// service rejeita apontando a reserva em conflito; sem reserva, cria.
#[sqlx::test(migrations = "../../migrations")]
async fn bloqueio_sobre_reserva_rejeitado(pool: PgPool) {
    let c = cenario(pool).await;
    let (entrada, saida) = datas();

    c.services
        .reservas
        .criar(&c.ator, input_reserva(&c, entrada, saida))
        .await
        .expect("reserva");

    let err = c
        .services
        .reservas
        .bloquear(&c.ator, c.idacomodacao, entrada, saida, "pintura")
        .await
        .expect_err("bloqueio sobre reserva deve falhar");
    assert_eq!(err.code(), "CONFLITO");
    assert!(err.to_string().contains("reserva"));

    // período livre — mesma unidade, dias seguintes → aceita
    c.services
        .reservas
        .bloquear(
            &c.ator,
            c.idacomodacao,
            saida + Duration::days(1),
            saida + Duration::days(3),
            "pintura",
        )
        .await
        .expect("bloqueio em período livre");
}

/// 'i' com check-out vencido segue hóspede na casa: o mapa não pode
/// mostrar o quarto livre enquanto a reserva não foi finalizada —
/// mesmo com o período da estadia já encerrado.
#[sqlx::test(migrations = "../../migrations")]
async fn hospede_sem_checkout_nao_some_do_mapa(pool: PgPool) {
    let c = cenario(pool.clone()).await;
    let (entrada, saida) = datas();

    let reserva = c
        .services
        .reservas
        .criar(&c.ator, input_reserva(&c, entrada, saida))
        .await
        .expect("reserva");
    c.services
        .reservas
        .checkin(&c.ator, reserva.id, instante_operacional(entrada))
        .await
        .expect("check-in");

    // simula o passar do checkout sem finalizar: período inteiro no passado
    sqlx::query(
        "UPDATE reserva SET entradaprevista = CURRENT_DATE - 3, saidaprevista = CURRENT_DATE - 1
         WHERE id = $1",
    )
    .bind(reserva.id)
    .execute(&pool)
    .await
    .expect("mover período para o passado");

    let mapa = c.services.reservas.mapa_quartos().await.expect("mapa");
    let quarto = mapa
        .iter()
        .find(|q| q.id == c.idacomodacao)
        .expect("quarto no mapa");
    assert_eq!(
        quarto.status_hoje.as_deref(),
        Some("i"),
        "hóspede sem check-out deve ocupar o quarto no mapa"
    );
    assert_eq!(quarto.idreserva_hoje, Some(reserva.id));
}
