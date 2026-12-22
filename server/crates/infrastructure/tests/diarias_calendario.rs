use chrono::NaiveDate;
use clarituz_domain::{ports::ReservaRepository, value_objects::PeriodoEstadia};
use clarituz_infrastructure::repositories::PgReservaRepository;
use rust_decimal_macros::dec;
use sqlx::PgPool;

#[sqlx::test(migrations = "../../migrations")]
async fn retorna_a_menor_diaria_publicada_e_disponivel(pool: PgPool) {
    sqlx::query(
        "WITH novos AS (
            INSERT INTO acomodacao (nome, numero, valor, capacidade) VALUES
              ('Duplo', 901, 250, 2), ('Triplo', 902, 420, 3), ('Rascunho', 903, 50, 3)
            RETURNING id, numero
        )
        INSERT INTO acomodacao_cms (idacomodacao, slug, status)
        SELECT id, 'teste-' || numero, CASE WHEN numero = 903 THEN 'rascunho' ELSE 'publicado' END
        FROM novos",
    )
    .execute(&pool)
    .await
    .unwrap();
    sqlx::query(
        "INSERT INTO tarifa_periodo (idacomodacao, inicio, fim, valor, prioridade)
         SELECT id, '2026-12-10', '2026-12-10', 390, 10 FROM acomodacao WHERE numero = 901",
    )
    .execute(&pool)
    .await
    .unwrap();
    sqlx::query(
        "INSERT INTO bloqueio (idacomodacao, inicio, fim, motivo)
         SELECT id, '2026-12-12', '2026-12-12', 'Manutenção' FROM acomodacao WHERE numero = 901",
    )
    .execute(&pool)
    .await
    .unwrap();

    let data = |dia| NaiveDate::from_ymd_opt(2026, 12, dia).unwrap();
    let janela = PeriodoEstadia::new(data(10), data(14)).unwrap();
    let repo = PgReservaRepository::new(pool);
    let mut diarias = repo
        .menores_diarias_publicadas(janela, 2, None)
        .await
        .unwrap();
    diarias.sort_by_key(|(dia, _)| *dia);
    assert_eq!(
        diarias,
        vec![
            (data(10), dec!(390)),
            (data(11), dec!(420)),
            (data(12), dec!(420)),
            (data(13), dec!(250))
        ]
    );
    let triplo = repo
        .menores_diarias_publicadas(janela, 3, None)
        .await
        .unwrap();
    assert_eq!(triplo.len(), 4);
    assert!(triplo.iter().all(|(_, valor)| *valor == dec!(420)));
    let duplo = repo
        .menores_diarias_publicadas(janela, 2, Some("teste-901"))
        .await
        .unwrap();
    assert_eq!(duplo.len(), 2);
    assert!(duplo
        .iter()
        .all(|(dia, _)| *dia != data(11) && *dia != data(12)));
}
