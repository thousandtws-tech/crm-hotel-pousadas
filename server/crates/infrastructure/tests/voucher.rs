//! Voucher público da reserva — o documento do hóspede abre por token opaco
//! e deve reunir reserva + hóspede + acomodação + totais + estabelecimento.

use clarituz_domain::ports::AutomacaoRepository;
use clarituz_infrastructure::repositories::PgAutomacaoRepository;
use sqlx::PgPool;

async fn cenario_voucher(pool: &PgPool) -> uuid::Uuid {
    let idacomodacao = sqlx::query_scalar::<_, i64>(
        "INSERT INTO acomodacao (nome, numero, valor, capacidade)
         VALUES ('Suíte Voucher', 201, 300.00, 3) RETURNING id",
    )
    .fetch_one(pool)
    .await
    .unwrap();
    let idcliente = sqlx::query_scalar::<_, i64>(
        "INSERT INTO cliente (nome, cpf, email, telefone, data_nascimento)
         VALUES ('Hóspede Voucher', '11122233344', 'h@x.com', '84999990000', '1990-05-10')
         RETURNING id",
    )
    .fetch_one(pool)
    .await
    .unwrap();
    sqlx::query(
        "INSERT INTO estabelecimento
            (razao_social, cnpj, email, telefone, celular, site,
             horario_checkin, horario_checkout, horario_cafe, info_servicos,
             politica_cancelamento, retencao_dados_anos)
         VALUES ('Pousada Espírito do Mar LTDA', '00.000.000/0001-00', 'contato@pousada.com',
                 '8433334444', '84988887777', 'https://pousada.com',
                 '14:00', '11:00', '07:00-10:00', 'Piscina e café inclusos',
                 '{\"faixas\":[]}', 5)",
    )
    .execute(pool)
    .await
    .unwrap();
    sqlx::query(
        "INSERT INTO endereco_estabelecimento
            (idestabelecimento, logradouro, numero, bairro, cidade, cep)
         VALUES ((SELECT id FROM estabelecimento LIMIT 1),
                 'Av. da Praia', '100', 'Ponta Negra', 'Natal', '59090-000')",
    )
    .execute(pool)
    .await
    .unwrap();

    let (idreserva, token) = sqlx::query_as::<_, (i64, uuid::Uuid)>(
        "INSERT INTO reserva
            (idacomodacao, idcliente, quantidade_hospedes,
             entradaprevista, saidaprevista, valordiaria)
         VALUES ($1, $2, 2, '2026-01-10', '2026-01-12', 300.00)
         RETURNING id, token_publico",
    )
    .bind(idacomodacao)
    .bind(idcliente)
    .fetch_one(pool)
    .await
    .unwrap();

    // Pagamento parcial — 30% de sinal confirmado.
    sqlx::query(
        "INSERT INTO pagamento (idreserva, tipo, status, valor_centavos, metodo, paid_em)
         VALUES ($1, 'sinal', 'pago', 18000, 'pix', now())",
    )
    .bind(idreserva)
    .execute(pool)
    .await
    .unwrap();
    token
}

#[sqlx::test(migrations = "../../migrations")]
async fn voucher_retorna_reserva_hospede_acomodacao_e_estabelecimento(pool: PgPool) {
    let token = cenario_voucher(&pool).await;
    let repo = PgAutomacaoRepository::new(pool.clone());

    let d = repo.voucher_por_token(token).await.unwrap().unwrap();

    assert!(d.vencimento.is_none());
    assert!(d.acompanhantes.is_none());
    sqlx::query("INSERT INTO reserva_acompanhante (idreserva,nome,parentesco) VALUES ($1,'  Ana Maria  Teste  ','Filha'),($1,'Bia',NULL),($1,'João Ávila',NULL)")
        .bind(d.idreserva).execute(&pool).await.unwrap();
    let atualizado = repo.voucher_por_token(token).await.unwrap().unwrap();
    assert_eq!(
        atualizado.acompanhantes.as_deref(),
        Some("Ana T.; Bia; João Á.")
    );
    assert_eq!(d.cliente_nome, "Hóspede Voucher");
    assert_eq!(d.acomodacao_nome.as_deref(), Some("Suíte Voucher"));
    assert_eq!(d.quarto_numero.as_deref(), Some("201"));
    assert_eq!(d.quantidade_hospedes, 2);
    assert_eq!(d.pago_centavos, 18000);
    assert_eq!(d.metodo_pagamento.as_deref(), Some("pix"));
    assert_eq!(d.est_nome.as_deref(), Some("Pousada Espírito do Mar LTDA"));
    assert_eq!(d.est_horario_checkin.as_deref(), Some("14:00"));
    assert_eq!(d.end_cidade.as_deref(), Some("Natal"));
}

#[sqlx::test(migrations = "../../migrations")]
async fn voucher_token_inexistente_retorna_none(pool: PgPool) {
    let repo = PgAutomacaoRepository::new(pool);
    let r = repo.voucher_por_token(uuid::Uuid::new_v4()).await.unwrap();
    assert!(r.is_none());
}

#[sqlx::test(migrations = "../../migrations")]
async fn editar_preserva_token_e_pagamento(pool: PgPool) {
    use clarituz_domain::{
        entities::NovoLog,
        ports::{EdicaoReserva, ReservaRepository},
        value_objects::PeriodoEstadia,
    };
    use clarituz_infrastructure::repositories::PgReservaRepository;
    let token = cenario_voucher(&pool).await;
    let vouchers = PgAutomacaoRepository::new(pool.clone());
    let repo = PgReservaRepository::new(pool);
    let original = vouchers.voucher_por_token(token).await.unwrap().unwrap();
    let anterior = repo.buscar(original.idreserva).await.unwrap().unwrap();
    let periodo = PeriodoEstadia::new(anterior.entradaprevista, anterior.saidaprevista).unwrap();
    let log = || NovoLog {
        idfuncionario: None,
        acao: "remanejamento".into(),
        obs: "Teste".into(),
        tabela: "reserva",
        idtabela: anterior.id,
        dados: None,
    };
    let editar = || EdicaoReserva {
        anterior: anterior.clone(),
        valor_total: None,
        quantidade_hospedes: 3,
        obs: Some("Chegada à noite".into()),
    };
    let nova = repo
        .remanejar(
            anterior.id,
            anterior.idacomodacao,
            &periodo,
            editar(),
            log(),
        )
        .await
        .unwrap();
    assert_eq!(nova.quantidade_hospedes, 3);
    assert_eq!(nova.obs.as_deref(), Some("Chegada à noite"));
    let atual = vouchers.voucher_por_token(token).await.unwrap().unwrap();
    assert_eq!(atual.pago_centavos, original.pago_centavos);
    assert!(repo
        .remanejar(
            anterior.id,
            anterior.idacomodacao,
            &periodo,
            editar(),
            log()
        )
        .await
        .is_err());
}

#[sqlx::test(migrations = "../../migrations")]
async fn agrupa_quartos_antes_de_paginar(pool: PgPool) {
    use clarituz_domain::ports::{DashboardRepository, FiltroReserva, ReservaRepository};
    use clarituz_infrastructure::repositories::{PgDashboardRepository, PgReservaRepository};
    use clarituz_shared::pagination::PageParams;
    let token = cenario_voucher(&pool).await;
    for numero in [202, 203] {
        sqlx::query("WITH unidade AS (
          INSERT INTO acomodacao (nome, numero, valor, capacidade)
          VALUES ('Quarto', $1, 250, 3) RETURNING id
        ) INSERT INTO reserva (idacomodacao, idcliente, quantidade_hospedes, entradaprevista, saidaprevista, valordiaria)
        SELECT u.id, r.idcliente, 1, r.entradaprevista, r.saidaprevista, 250
        FROM unidade u CROSS JOIN reserva r WHERE r.token_publico = $2")
        .bind(numero).bind(token).execute(&pool).await.unwrap();
    }
    let dashboard = PgDashboardRepository::new(pool.clone());
    assert_eq!(dashboard.ultimas_reservas(1).await.unwrap().len(), 3);
    let repo = PgReservaRepository::new(pool);
    let pagina = PageParams {
        page: 1,
        per_page: 1,
    };
    let filtro = FiltroReserva {
        agrupar_estadia: true,
        ..FiltroReserva::default()
    };
    let lista = repo.listar(&filtro, pagina).await.unwrap();
    assert_eq!(lista.total, 1);
    assert_eq!(lista.items.len(), 3);
    let individuais = repo
        .listar(&FiltroReserva::default(), pagina)
        .await
        .unwrap();
    assert_eq!(individuais.total, 3);
    assert_eq!(individuais.items.len(), 1);
}
