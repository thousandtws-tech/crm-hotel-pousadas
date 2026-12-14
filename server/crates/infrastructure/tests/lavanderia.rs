mod common;

use chrono::NaiveDate;
use clarituz_application::dto::NovoLoteInput;
use common::cenario;
use rust_decimal::Decimal;
use sqlx::PgPool;

fn mes() -> NaiveDate {
    NaiveDate::from_ymd_opt(2026, 12, 1).unwrap()
}

fn envio(id: i64, custo: i64) -> NovoLoteInput {
    NovoLoteInput {
        idfornecedor: Some(id),
        fornecedor: "Nome informado não substitui cadastro".into(),
        competencia: NaiveDate::from_ymd_opt(2026, 12, 13),
        qtd_itens: 30,
        custo_centavos: custo,
        observacao: "Dados de teste".into(),
    }
}

async fn fornecedor(p: &PgPool, nome: &str, ativo: bool) -> i64 {
    sqlx::query_scalar("INSERT INTO fornecedor(nome,ativo) VALUES ($1,$2) RETURNING id")
        .bind(nome)
        .bind(ativo)
        .fetch_one(p)
        .await
        .unwrap()
}

#[sqlx::test(migrations = "../../migrations")]
async fn retorno_parcial_tem_saldo_auditado_e_rejeita_repeticao(pool: PgPool) {
    let c = cenario(pool.clone()).await;
    let a = fornecedor(&pool, "Empresa A QA", true).await;
    let inativo = fornecedor(&pool, "Empresa inativa QA", false).await;
    let g = &c.services.governanca;
    assert!(g.abrir_lote(&c.ator, envio(inativo, 1)).await.is_err());
    assert!(g.abrir_lote(&c.ator, envio(a, -1)).await.is_err());
    let l = g.abrir_lote(&c.ator, envio(a, 12345)).await.unwrap();
    assert_eq!(l.fornecedor, "Empresa A QA");
    assert_eq!(l.competencia, mes());
    let (r1, r2) = tokio::join!(
        g.devolver_lote(&c.ator, l.id, 18, Some(0), 0, None, None),
        g.devolver_lote(&c.ator, l.id, 18, Some(0), 0, None, None)
    );
    assert_ne!(r1.is_ok(), r2.is_ok());
    assert!(g
        .devolver_lote(&c.ator, l.id, 13, Some(18), 0, None, None)
        .await
        .is_err());
    let l = g
        .devolver_lote(&c.ator, l.id, 12, Some(18), 0, None, None)
        .await
        .unwrap();
    assert_eq!(l.qtd_devolvida, 30);
    assert_eq!(l.custo_centavos, 12345);
    let contagem: (i64,i64) = sqlx::query_as("SELECT count(*),sum(quantidade) FROM lavanderia_devolucao WHERE idlote=$1 AND registrado_por=$2")
      .bind(l.id).bind(c.ator.id).fetch_one(&pool).await.unwrap();
    assert_eq!(contagem, (2, 30));
}

#[sqlx::test(migrations = "../../migrations")]
async fn fechamento_e_por_empresa_exato_e_nao_duplica(pool: PgPool) {
    let c = cenario(pool.clone()).await;
    let a = fornecedor(&pool, "Empresa A QA", true).await;
    let b = fornecedor(&pool, "Empresa B QA", true).await;
    let g = &c.services.governanca;
    let l1 = g.abrir_lote(&c.ator, envio(a, 12345)).await.unwrap();
    let l2 = g.abrir_lote(&c.ator, envio(a, 1)).await.unwrap();
    let l3 = g.abrir_lote(&c.ator, envio(b, 999)).await.unwrap();
    assert!(g
        .fechar_mes(&c.ator, mes(), Some(a), Some(mes()), Some(12346))
        .await
        .is_err());
    g.devolver_lote(&c.ator, l1.id, 30, Some(0), 0, None, None)
        .await
        .unwrap();
    g.devolver_lote(&c.ator, l2.id, 30, Some(0), 0, None, None)
        .await
        .unwrap();
    assert!(g
        .fechar_mes(&c.ator, mes(), None, Some(mes()), Some(12346))
        .await
        .is_err());
    let (f1, f2) = tokio::join!(
        g.fechar_mes(&c.ator, mes(), Some(a), Some(mes()), Some(12346)),
        g.fechar_mes(&c.ator, mes(), Some(a), Some(mes()), Some(12346))
    );
    assert_ne!(f1.is_ok(), f2.is_ok());
    let conta = f1.or(f2).unwrap();
    let dados: (String, Decimal, Decimal) =
        sqlx::query_as("SELECT favorecido, valor, valor_liquidado FROM lancamento WHERE id=$1")
            .bind(conta)
            .fetch_one(&pool)
            .await
            .unwrap();
    assert_eq!(
        dados,
        ("Empresa A QA".into(), Decimal::new(12346, 2), Decimal::ZERO)
    );
    let b_conta: Option<i64> =
        sqlx::query_scalar("SELECT idlancamento FROM lavanderia_lote WHERE id=$1")
            .bind(l3.id)
            .fetch_one(&pool)
            .await
            .unwrap();
    assert_eq!(b_conta, None);
    assert!(g.abrir_lote(&c.ator, envio(a, 1)).await.is_err());
}

#[sqlx::test(migrations = "../../migrations")]
async fn conferir_separacao_e_reinspecionar_sem_somar_outro_retorno(pool: PgPool) {
    let c = cenario(pool.clone()).await;
    let a = fornecedor(&pool, "Lavanderia A QA", true).await;
    let mut entrada = envio(a, 6540);
    entrada.qtd_itens = 20;
    let g = &c.services.governanca;
    let l = g.abrir_lote(&c.ator, entrada).await.unwrap();
    assert!(g
        .devolver_lote(&c.ator, l.id, 18, Some(0), 1, None, None)
        .await
        .is_err());
    let r = g
        .devolver_lote(&c.ator, l.id, 18, Some(0), 1, Some("Mancha"), None)
        .await
        .unwrap();
    assert_eq!((r.qtd_devolvida, r.qtd_separada), (18, 1));
    let r = g
        .devolver_lote(&c.ator, l.id, 2, Some(18), 0, None, None)
        .await
        .unwrap();
    assert_eq!((r.qtd_devolvida, r.qtd_separada), (20, 1));
    assert!(g
        .fechar_mes(&c.ator, mes(), Some(a), Some(mes()), Some(6540))
        .await
        .is_err());
    let r = g
        .reinspecionar(&c.ator, l.id, 1, 1, "Limpeza conferida")
        .await
        .unwrap();
    assert_eq!((r.qtd_devolvida, r.qtd_separada), (20, 0));
    assert!(g
        .reinspecionar(&c.ator, l.id, 1, 1, "Repetição")
        .await
        .is_err());
    assert!(g
        .fechar_mes(&c.ator, mes(), Some(a), Some(mes()), Some(6541))
        .await
        .is_err());
    let vencimento = NaiveDate::from_ymd_opt(2027, 1, 10).unwrap();
    let id = g
        .fechar_mes(&c.ator, mes(), Some(a), Some(vencimento), Some(6540))
        .await
        .unwrap();
    let data: NaiveDate = sqlx::query_scalar("SELECT vencimento FROM lancamento WHERE id=$1")
        .bind(id)
        .fetch_one(&pool)
        .await
        .unwrap();
    assert_eq!(data, vencimento);
}
