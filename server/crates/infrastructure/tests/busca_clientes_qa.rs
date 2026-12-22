use clarituz_domain::ports::pessoas::{ClienteRepository, FiltroCliente};
use clarituz_infrastructure::persistence::repositories::pessoas::PgClienteRepository;
use clarituz_shared::PageParams;
use sqlx::PgPool;

#[sqlx::test(migrations = "../../migrations")]
async fn busca_por_nome_completo_com_ou_sem_acento_preserva_os_cadastros(pool: PgPool) {
    let inserir = |nome: &str, cpf: &str, ativo: bool| {
        sqlx::query_scalar::<_, i64>(
            "INSERT INTO cliente (nome, cpf, data_nascimento, ativo)
             VALUES ($1, $2, '1990-01-01', $3) RETURNING id",
        )
        .bind(nome.to_owned())
        .bind(cpf.to_owned())
        .bind(ativo)
        .fetch_one(&pool)
    };
    let a = inserir("João Simulação", "11100000001", true)
        .await
        .unwrap();
    let b = inserir("Joao Simulacao", "11100000002", true)
        .await
        .unwrap();
    inserir("JOÃO SIMULAÇÃO", "11100000003", false)
        .await
        .unwrap();
    let ficha = inserir("Teste   Hospedagem", "11100000004", true)
        .await
        .unwrap();
    let clientes = PgClienteRepository::new(pool);
    let pag = PageParams {
        page: 1,
        per_page: 10,
    };

    for busca in [
        "João Simulação",
        "JOAO SIMULACAO",
        "Joa\u{303}o Simulac\u{327}a\u{303}o",
    ] {
        let encontrados = clientes
            .listar(
                &FiltroCliente {
                    busca: Some(busca.into()),
                    apenas_ativos: true,
                    apenas_internacionais: false,
                },
                pag,
            )
            .await
            .unwrap();
        assert_eq!(encontrados.total, 2, "busca={busca}");
        assert!(encontrados
            .items
            .iter()
            .any(|c| c.id == a && c.nome == "João Simulação"));
        assert!(encontrados
            .items
            .iter()
            .any(|c| c.id == b && c.nome == "Joao Simulacao"));
    }

    for busca in ["Teste Hospedagem", "11100000004"] {
        let encontrados = clientes
            .listar(
                &FiltroCliente {
                    busca: Some(busca.into()),
                    apenas_ativos: true,
                    apenas_internacionais: false,
                },
                pag,
            )
            .await
            .unwrap();
        assert_eq!(encontrados.total, 1, "busca={busca}");
        assert_eq!(encontrados.items[0].id, ficha);
    }
}
