mod common;

use clarituz_application::actor::Ator;
use clarituz_domain::enums::NivelAcesso;
use clarituz_shared::PageParams;
use sqlx::PgPool;

#[sqlx::test(migrations = "../../migrations")]
async fn historico_reune_44_avisos_sem_pular_com_nova_chegada_e_respeita_visibilidade(
    pool: PgPool,
) {
    let c = common::cenario(pool.clone()).await;
    let id_outro = sqlx::query_scalar::<_, i64>(
        "INSERT INTO funcionario (nome, login, senha_hash, nivel, cargo_id)
         VALUES ('Segundo operador QA', 'operador.qa', 'x', 3,
                 (SELECT id FROM cargo WHERE nivel = 3 LIMIT 1)) RETURNING id",
    )
    .fetch_one(&pool)
    .await
    .unwrap();
    let recepcao = Ator {
        id: id_outro,
        login: "operador.qa".into(),
        nome: "Segundo operador QA".into(),
        nivel: NivelAcesso::Recepcao,
        financeiro: false,
    };
    let servico = &c.services.notificacoes;
    for i in 1..=44 {
        sqlx::query(
            "INSERT INTO notificacao (tipo, titulo, mensagem, ate_nivel)
             VALUES ('info', $1, 'aviso sintético', 3)",
        )
        .bind(format!("Aviso QA {i}"))
        .execute(&pool)
        .await
        .unwrap();
    }
    let restrito = sqlx::query_scalar::<_, i64>(
        "INSERT INTO notificacao (tipo, titulo, mensagem, ate_nivel)
         VALUES ('info', 'Apenas gestão QA', 'restrito', 1) RETURNING id",
    )
    .fetch_one(&pool)
    .await
    .unwrap();
    let page = PageParams {
        page: 1,
        per_page: 30,
    };
    let primeira = servico
        .historico(&recepcao, None, false, page)
        .await
        .unwrap();
    assert_eq!(primeira.items.len(), 30);
    assert_eq!(primeira.items[0].titulo, "Aviso QA 44");
    assert!(!primeira.items.iter().any(|n| n.id == restrito));
    let nova = sqlx::query_scalar::<_, i64>(
        "INSERT INTO notificacao (tipo, titulo, mensagem, ate_nivel)
         VALUES ('info', 'Nova entrega QA', 'nova', 3) RETURNING id",
    )
    .fetch_one(&pool)
    .await
    .unwrap();

    let segunda = servico
        .historico(&recepcao, primeira.proximo_cursor, false, page)
        .await
        .unwrap();
    assert_eq!(segunda.items.len(), 14);
    assert!(segunda.proximo_cursor.is_none());
    assert_eq!(segunda.items.last().unwrap().titulo, "Aviso QA 1");
    let ids = primeira
        .items
        .iter()
        .chain(&segunda.items)
        .map(|n| n.id)
        .collect::<std::collections::HashSet<_>>();
    assert_eq!(ids.len(), 44);
    let nova_primeira = servico
        .historico(&recepcao, None, false, page)
        .await
        .unwrap();
    assert_eq!(nova_primeira.items[0].id, nova);
    assert_eq!(servico.nao_lidas(&recepcao).await.unwrap(), 45);

    let antiga = segunda.items.last().unwrap().id;
    servico.marcar_lida(&c.ator, antiga).await.unwrap();
    assert_eq!(servico.nao_lidas(&recepcao).await.unwrap(), 45);
    servico.marcar_lida(&recepcao, restrito).await.unwrap();
    let recibos_incorretos = sqlx::query_scalar::<_, i64>(
        "SELECT count(*) FROM notificacao_lida WHERE idfuncionario = $1 AND idnotificacao = $2",
    )
    .bind(recepcao.id)
    .bind(restrito)
    .fetch_one(&pool)
    .await
    .unwrap();
    assert_eq!(recibos_incorretos, 0);

    // Filtrar no servidor deve localizar o aviso antigo e ignorar as 30 primeiras lidas.
    sqlx::query(
        "INSERT INTO notificacao_lida (idnotificacao, idfuncionario)
         SELECT id, $1 FROM notificacao WHERE ate_nivel = 3 AND id <> $2",
    )
    .bind(recepcao.id)
    .bind(antiga)
    .execute(&pool)
    .await
    .unwrap();
    let nao_lidas = servico
        .historico(&recepcao, None, true, page)
        .await
        .unwrap();
    assert_eq!(nao_lidas.items.len(), 1);
    assert_eq!(nao_lidas.items[0].id, antiga);
    assert_eq!(servico.nao_lidas(&recepcao).await.unwrap(), 1);
    assert_eq!(servico.marcar_todas(&recepcao).await.unwrap(), 1);
    assert_eq!(servico.nao_lidas(&recepcao).await.unwrap(), 0);
}
