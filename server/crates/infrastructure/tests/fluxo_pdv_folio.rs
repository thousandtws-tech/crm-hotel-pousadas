//! P1/P7: charge a restaurant order to a modern room without a legacy quarto.
mod common;

use chrono::{Duration, Utc};
use clarituz_application::dto::{
    AbrirComandaInput, CheckoutRequest, FecharComandaInput, ItemComandaInput,
    RecebimentoCheckoutInput,
};
use clarituz_domain::enums::{PdvComandaStatus, PdvComandaTipo, StatusReserva};
use clarituz_domain::ports::FiltroComanda;
use clarituz_shared::{PageParams, time};
use common::{cenario, input_reserva};
use rust_decimal_macros::dec;
use sqlx::PgPool;

#[sqlx::test(migrations = "../../migrations")]
async fn pdv_quarto_integra_tres_estadias_sem_duplicar_estoque_ou_recebimento(pool: PgPool) {
    let c = cenario(pool.clone()).await;
    let pdv = &c.services.pdv;
    let reservas = &c.services.reservas;
    let hoje = time::hoje();
    let mut liquidados = dec!(0);
    let mut estadias = Vec::new();
    let checkout = || CheckoutRequest {
        idforma_pagamento: c.idforma_pagamento,
        total_desconto: None,
        adicionais: vec![],
        recebimento: Some(RecebimentoCheckoutInput {
            idconta_financeira: c.idconta_financeira,
            saldo_confirmado: dec!(710),
        }),
    };

    sqlx::query("UPDATE estoque SET quantidade = 10, nome = 'Café Teste', valor_unitario = 10 WHERE id = $1")
        .bind(c.idestoque).execute(&pool).await.unwrap();

    for numero in 201..=203 {
        let idacomodacao = sqlx::query_scalar::<_, i64>(
            "INSERT INTO acomodacao (nome, numero, valor, capacidade)
             VALUES ('Standard Teste', $1, 350, 2) RETURNING id",
        )
        .bind(numero)
        .fetch_one(&pool)
        .await
        .unwrap();
        let idcliente = sqlx::query_scalar::<_, i64>(
            "INSERT INTO cliente (nome, cpf, data_nascimento)
             VALUES ($1, $2, '1990-01-01') RETURNING id",
        )
        .bind(format!("Hóspede QA {numero}"))
        .bind(format!("{numero:011}"))
        .fetch_one(&pool)
        .await
        .unwrap();
        let mut req = input_reserva(&c, hoje, hoje + Duration::days(2));
        req.idacomodacao = idacomodacao;
        req.idcliente = idcliente;
        let r = reservas.criar(&c.ator, req).await.unwrap();
        let entrada = AbrirComandaInput {
            tipo: PdvComandaTipo::Quarto,
            idmesa: None,
            idquarto: None,
            idreserva: Some(r.id),
            idcliente: None,
            idgarcom: None,
            rotulo: None,
        };
        let abrir = || AbrirComandaInput {
            idreserva: entrada.idreserva,
            tipo: entrada.tipo,
            idmesa: None,
            idquarto: None,
            idcliente: None,
            idgarcom: None,
            rotulo: None,
        };
        assert!(
            pdv.abrir_comanda(&c.ator, abrir()).await.is_err(),
            "pendente não é estadia"
        );
        let r = reservas.checkin(&c.ator, r.id, Utc::now()).await.unwrap();
        assert_eq!(r.status, StatusReserva::Iniciada);
        assert!(r.idquarto.is_none());
        let cartao = pdv
            .listar_estadias()
            .await
            .unwrap()
            .into_iter()
            .find(|e| e.id == r.id)
            .unwrap();
        assert!(!cartao.consumo_lancado);
        assert_eq!(cartao.idcomanda_aberta, None);
        let (a, b) = tokio::join!(
            pdv.abrir_comanda(&c.ator, abrir()),
            pdv.abrir_comanda(&c.ator, abrir()),
        );
        assert_ne!(
            a.is_ok(),
            b.is_ok(),
            "apenas uma comanda aberta concorrente"
        );
        let comanda = a.or(b).unwrap();
        assert_eq!(comanda.idreserva, Some(r.id));
        assert_eq!(comanda.idcliente, Some(idcliente));
        let abertas = pdv
            .listar_comandas(
                FiltroComanda {
                    status: Some(PdvComandaStatus::Aberta),
                    ..Default::default()
                },
                PageParams::default(),
            )
            .await
            .unwrap();
        assert_eq!(abertas.total, 1, "a comanda sem mesa aparece em Abertas");
        assert_eq!(
            abertas.items.len(),
            1,
            "a primeira página não pode pular a comanda"
        );
        assert_eq!(abertas.items[0].id, comanda.id);
        assert_eq!(
            abertas.items[0].quarto_numero.as_deref(),
            Some(numero.to_string().as_str())
        );

        let item = pdv
            .adicionar_item(
                &c.ator,
                comanda.id,
                ItemComandaInput {
                    iditem: c.idestoque,
                    quantidade: 1,
                },
            )
            .await
            .unwrap();
        // Exercita também um estorno sem transferir o item cancelado ao folio.
        if numero == 201 {
            let cancelado = pdv
                .adicionar_item(
                    &c.ator,
                    comanda.id,
                    ItemComandaInput {
                        iditem: c.idestoque,
                        quantidade: 1,
                    },
                )
                .await
                .unwrap();
            pdv.cancelar_item(&c.ator, comanda.id, cancelado.id, Some("Revisão".into()))
                .await
                .unwrap();
        }
        let cartao = pdv
            .listar_estadias()
            .await
            .unwrap()
            .into_iter()
            .find(|e| e.id == r.id)
            .unwrap();
        assert!(!cartao.consumo_lancado);
        assert_eq!(
            (
                cartao.idcomanda_aberta,
                cartao.itens_abertos,
                cartao.valor_aberto
            ),
            (Some(comanda.id), 1, dec!(10))
        );
        assert!(
            reservas.checkout(&c.ator, r.id, checkout()).await.is_err(),
            "não omitir consumo ainda aberto no PDV"
        );
        assert!(
            pdv.fechar_comanda(
                &c.ator,
                comanda.id,
                FecharComandaInput {
                    modo: "pagar".into(),
                    desconto: None,
                    idforma_pagamento: Some(c.idforma_pagamento),
                    idconta_financeira: Some(c.idconta_financeira),
                    observacao: None,
                }
            )
            .await
            .is_err(),
            "o quarto tem um único pagamento no checkout"
        );

        let faturar = || FecharComandaInput {
            modo: "faturar".into(),
            desconto: None,
            idforma_pagamento: None,
            idconta_financeira: None,
            observacao: None,
        };
        let fechada = pdv
            .fechar_comanda(&c.ator, comanda.id, faturar())
            .await
            .unwrap();
        assert_eq!(fechada.status, PdvComandaStatus::Fechada);
        assert!(
            fechada.idlancamento.is_none(),
            "não cria título financeiro do PDV"
        );
        assert!(
            pdv.fechar_comanda(&c.ator, comanda.id, faturar())
                .await
                .is_err(),
            "não replica itens"
        );

        let caixa_antes = sqlx::query_scalar::<_, i64>(
            "SELECT count(*) FROM baixa_lancamento b JOIN lancamento l ON l.id = b.idlancamento
             WHERE l.idreserva = $1",
        )
        .bind(r.id)
        .fetch_one(&pool)
        .await
        .unwrap();
        assert_eq!(caixa_antes, 0, "faturamento não é recebimento");
        let itens = reservas.itens_consumidos(r.id).await.unwrap();
        assert_eq!(itens.len(), 1);
        assert_eq!(itens[0].nome, "Café Teste");
        assert_eq!(itens[0].iditem, item.iditem);
        assert_eq!(itens[0].valor_total, dec!(10));

        let ler_cartao = || async {
            pdv.listar_estadias()
                .await
                .unwrap()
                .into_iter()
                .find(|e| e.id == r.id)
                .unwrap()
        };
        let cartao = ler_cartao().await;
        assert!(cartao.consumo_lancado);
        assert_eq!(
            (
                cartao.valor_lancado,
                cartao.idcomanda_aberta,
                cartao.itens_abertos,
                cartao.valor_aberto
            ),
            (dec!(10), None, 0, dec!(0))
        );
        if numero == 201 {
            let nova = pdv.abrir_comanda(&c.ator, abrir()).await.unwrap();
            pdv.adicionar_item(
                &c.ator,
                nova.id,
                ItemComandaInput {
                    iditem: c.idestoque,
                    quantidade: 1,
                },
            )
            .await
            .unwrap();
            let misto = ler_cartao().await;
            assert_eq!(
                (misto.valor_lancado, misto.valor_aberto),
                (dec!(10), dec!(10))
            );
            pdv.cancelar_comanda(&c.ator, nova.id, Some("Teste de estorno".into()))
                .await
                .unwrap();
            let mantido = ler_cartao().await;
            assert!(mantido.consumo_lancado);
            assert_eq!(
                (mantido.valor_lancado, mantido.valor_aberto),
                (dec!(10), dec!(0))
            );
        }
        estadias.push(r.id);
    }
    let hospedados =
        sqlx::query_scalar::<_, i64>("SELECT count(*) FROM reserva WHERE status = 'i'")
            .fetch_one(&pool)
            .await
            .unwrap();
    assert_eq!(hospedados, 3, "três hóspedes em estadia simultânea");
    for idreserva in estadias {
        let (r, conta) = reservas
            .checkout(&c.ator, idreserva, checkout())
            .await
            .unwrap();
        assert_eq!(r.status, StatusReserva::Finalizada);
        assert_eq!(conta.valor_estadia, dec!(700));
        assert_eq!(conta.valor_itens, dec!(10));
        assert_eq!(conta.valor_final, Some(dec!(710)));
        liquidados += conta.valor_final.unwrap();
        let (_, receipt) = reservas.comprovante_texto(r.id).await.unwrap();
        assert!(receipt.contains("Café Teste x1"));
        assert!(receipt.contains("TOTAL PAGO: R$ 710.00"));
        assert!(reservas.checkout(&c.ator, r.id, checkout()).await.is_err());
    }
    assert!(
        pdv.listar_estadias().await.unwrap().is_empty(),
        "não mostrar checkout antigo em nova estadia"
    );
    assert_eq!(liquidados, dec!(2130));
    let (recebimentos, valor) = sqlx::query_as::<_, (i64, rust_decimal::Decimal)>(
        "SELECT count(*), COALESCE(sum(b.valor), 0) FROM baixa_lancamento b
         JOIN lancamento l ON l.id = b.idlancamento
         WHERE l.idreserva IS NOT NULL AND b.idconta_financeira = $1",
    )
    .bind(c.idconta_financeira)
    .fetch_one(&pool)
    .await
    .unwrap();
    assert_eq!(
        (recebimentos, valor),
        (3, dec!(2130)),
        "um único recebimento por checkout"
    );
    let fluxo = c
        .services
        .tesouraria
        .fluxo_caixa(Some(hoje), Some(hoje))
        .await
        .unwrap();
    assert_eq!(
        fluxo.total_entradas,
        dec!(2130),
        "Fluxo de Caixa não duplica checkouts"
    );
    let contas = c
        .services
        .financeiro
        .resumo(Some(hoje), Some(hoje))
        .await
        .unwrap();
    assert_eq!(
        contas.recebido,
        dec!(2130),
        "Contas concilia com Fluxo de Caixa"
    );
    let saldo = sqlx::query_scalar::<_, i32>("SELECT quantidade FROM estoque WHERE id = $1")
        .bind(c.idestoque)
        .fetch_one(&pool)
        .await
        .unwrap();
    assert_eq!(saldo, 7);
}
