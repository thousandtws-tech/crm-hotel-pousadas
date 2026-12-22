mod common;

use chrono::{Duration, Utc};
use clarituz_application::dto::{ClienteInput, RecebimentoReservaInput};
use clarituz_domain::enums::StatusReserva;
use clarituz_domain::ports::{AntecipacaoCheckin, AutomacaoRepository};
use clarituz_infrastructure::repositories::PgAutomacaoRepository;
use common::{cenario, input_reserva};
use rust_decimal_macros::dec;
use serde_json::json;
use sqlx::PgPool;

#[sqlx::test(migrations = "../../migrations")]
async fn nome_provisorio_aceita_sinal_e_voucher_sem_cobranca_e_bloqueia_checkin(pool: PgPool) {
    let c = cenario(pool.clone()).await;
    let clientes = &c.services.clientes;
    assert!(clientes.criar_provisorio(&c.ator, "   ").await.is_err());
    let hospede = clientes
        .criar_provisorio(&c.ator, "  Hóspede Sintético  ")
        .await
        .unwrap();
    assert_eq!(hospede.nome, "Hóspede Sintético");
    assert!(hospede.data_nascimento.is_none());
    assert_eq!(hospede.cpf, "");
    assert!(hospede.email.is_none() && hospede.telefone.is_none());
    let homonimo = clientes
        .criar_provisorio(&c.ator, &hospede.nome)
        .await
        .unwrap();
    assert_ne!(hospede.id, homonimo.id);

    let hoje = clarituz_shared::time::hoje();
    let mut input = input_reserva(&c, hoje, hoje + Duration::days(2));
    input.idcliente = hospede.id;
    let r = c.services.reservas.criar(&c.ator, input).await.unwrap();
    assert_eq!(r.idcliente, hospede.id);

    let tesouraria = &c.services.tesouraria;
    assert!(tesouraria
        .recebimentos_da_reserva(r.id)
        .await
        .unwrap()
        .is_empty());
    tesouraria
        .receber_em_reserva(
            &c.ator,
            r.id,
            RecebimentoReservaInput {
                idconta_financeira: c.idconta_financeira,
                valor: dec!(350.01),
                data: None,
                idforma_pagamento: Some(c.idforma_pagamento),
                observacao: Some("Sinal recebido fora do sistema".into()),
                comprovante: None,
            },
        )
        .await
        .unwrap();
    let baixas = tesouraria.recebimentos_da_reserva(r.id).await.unwrap();
    assert_eq!(baixas.len(), 1);
    assert_eq!(baixas[0].valor, dec!(350.01));
    let cobrancas: i64 = sqlx::query_scalar("SELECT count(*) FROM pagamento WHERE idreserva = $1")
        .bind(r.id)
        .fetch_one(&pool)
        .await
        .unwrap();
    assert_eq!(cobrancas, 0);
    sqlx::query(
        "INSERT INTO estabelecimento
            (razao_social, cnpj, email, telefone, celular, site,
             horario_checkin, horario_checkout, horario_cafe, info_servicos,
             politica_cancelamento, retencao_dados_anos)
         VALUES ('Pousada QA', '00.000.000/0001-00', 'qa@example.invalid',
                 '21955550123', '21955550123', 'https://example.invalid',
                 '14:00', '12:00', '07:00-10:00', 'Café incluso', '{}', 5)",
    )
    .execute(&pool)
    .await
    .unwrap();
    let voucher = PgAutomacaoRepository::new(pool.clone())
        .voucher_por_token(r.token_publico)
        .await
        .unwrap()
        .unwrap();
    assert_eq!(voucher.cliente_nome, hospede.nome);
    assert_eq!(voucher.pago_centavos, 35_001);
    let financeiro = c
        .services
        .pagamentos_online
        .status_publico(r.token_publico)
        .await
        .unwrap();
    assert_eq!(financeiro.valor_total_centavos, 70_000);
    assert_eq!(
        financeiro.valor_total_centavos - voucher.pago_centavos,
        34_999
    );
    let impresso = c
        .services
        .comunicacao
        .voucher(r.token_publico)
        .await
        .unwrap();
    assert_eq!(impresso["hospede"]["nome"], json!(hospede.nome));
    assert!(impresso["hospede"]["documento"].is_null());
    assert!(impresso["hospede"]["nascimento"].is_null());
    assert_eq!(
        impresso["reserva"]["status_pagamento"],
        json!("Pagamento parcial")
    );
    let saldo: rust_decimal::Decimal =
        serde_json::from_value(impresso["valores"]["saldo"].clone()).unwrap();
    assert_eq!(saldo, dec!(349.99));

    let bloqueado = c
        .services
        .reservas
        .checkin(&c.ator, r.id, Utc::now())
        .await
        .unwrap_err();
    assert!(bloqueado.to_string().contains("Cadastro provisório"));
    let antecipado = AntecipacaoCheckin {
        entrada: hoje,
        entrada_prevista: hoje,
        saida_prevista: r.saidaprevista,
        idacomodacao: r.idacomodacao,
        acrescimo: dec!(0),
        motivo: "Teste de ficha pendente".into(),
    };
    let bloqueado = c
        .services
        .reservas
        .checkin_com_antecipacao(&c.ator, r.id, Utc::now(), Some(antecipado))
        .await
        .unwrap_err();
    assert!(bloqueado.to_string().contains("Cadastro provisório"));
    assert!(c
        .services
        .reservas
        .buscar(r.id)
        .await
        .unwrap()
        .checkin_em
        .is_none());

    let completo: ClienteInput = serde_json::from_value(json!({
        "nome": hospede.nome, "cpf": "529.982.247-25", "data_nascimento": "1990-01-01",
        "version": hospede.version
    }))
    .unwrap();
    let pessoa = clientes
        .atualizar(&c.ator, hospede.id, completo)
        .await
        .unwrap();
    assert_eq!(pessoa.id, hospede.id);
    assert!(pessoa.data_nascimento.is_some());
    let estadia = c
        .services
        .reservas
        .checkin(&c.ator, r.id, Utc::now())
        .await
        .unwrap();
    assert_eq!(estadia.status, StatusReserva::Iniciada);
}
