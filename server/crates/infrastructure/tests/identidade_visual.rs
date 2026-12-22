use clarituz_domain::entities::{AlteracaoLogo, DadosIdentidadeVisual, NovoLog};
use clarituz_domain::ports::EstabelecimentoRepository;
use clarituz_infrastructure::repositories::PgEstabelecimentoRepository;
use sqlx::PgPool;

fn registro() -> NovoLog {
    NovoLog {
        idfuncionario: None,
        acao: "edição".into(),
        obs: "Identidade visual".into(),
        tabela: "identidade_visual",
        idtabela: 0,
        dados: None,
    }
}

#[sqlx::test(migrations = "../../migrations")]
async fn publica_identidade_e_logo_na_mesma_revisao(pool: PgPool) {
    let repo = PgEstabelecimentoRepository::new(pool);
    let original = repo.identidade().await.unwrap();
    assert!(original.nome.is_none());
    let mut dados = DadosIdentidadeVisual {
        nome: Some("Pousada Aurora".into()),
        primaria: Some("#233f34".into()),
        secundaria: Some("#38614d".into()),
        destaque: Some("#b6cc91".into()),
        version: original.version,
        aparencia: Some(
            serde_json::from_value(serde_json::json!({
                "cor_icones": "#143640",
                "preenchimento_icones": 1,
                "peso_icones": 500,
                "grafico_primaria": "#924347",
                "fundo_cartoes": "#fff4e8"
            }))
            .unwrap(),
        ),
    };
    let publicada = repo
        .salvar_identidade(
            &dados,
            AlteracaoLogo::Substituir {
                nome: "logo.png".into(),
                caminho: "logo/aurora.png".into(),
            },
            AlteracaoLogo::Substituir {
                nome: "icone.png".into(),
                caminho: "icone/aurora.png".into(),
            },
            registro(),
        )
        .await
        .unwrap();
    assert_eq!(publicada.nome.as_deref(), Some("Pousada Aurora"));
    assert_eq!(publicada.version, original.version + 1);
    assert!(publicada.logo_versao.is_some());
    assert_eq!(publicada.icone_versao, Some(publicada.version));
    assert_eq!(publicada.icone_caminho.as_deref(), Some("icone/aurora.png"));
    assert!(serde_json::to_value(&publicada)
        .unwrap()
        .get("icone_caminho")
        .is_none());
    assert_eq!(publicada.aparencia.peso_icones, Some(500));
    assert_eq!(
        publicada.aparencia.grafico_primaria.as_deref(),
        Some("#924347")
    );

    let conflito = repo
        .salvar_identidade(
            &dados,
            AlteracaoLogo::Restaurar,
            AlteracaoLogo::Restaurar,
            registro(),
        )
        .await;
    assert!(conflito.is_err());
    assert_eq!(
        repo.identidade().await.unwrap().logo_versao,
        publicada.logo_versao
    );
    assert_eq!(
        repo.identidade().await.unwrap().icone_versao,
        publicada.icone_versao
    );
    assert_eq!(
        repo.logo_atual().await.unwrap().unwrap().1,
        "logo/aurora.png"
    );

    dados.version = publicada.version;
    dados.aparencia = None;
    let restaurada = repo
        .salvar_identidade(
            &dados,
            AlteracaoLogo::Restaurar,
            AlteracaoLogo::Manter,
            registro(),
        )
        .await
        .unwrap();
    assert!(restaurada.logo_versao.is_none());
    assert_eq!(restaurada.icone_versao, publicada.icone_versao);
    assert_eq!(restaurada.primaria, dados.primaria);
    assert_eq!(
        restaurada.aparencia.fundo_cartoes.as_deref(),
        Some("#fff4e8")
    );

    dados.version = restaurada.version;
    let sem_icone = repo
        .salvar_identidade(
            &dados,
            AlteracaoLogo::Manter,
            AlteracaoLogo::Restaurar,
            registro(),
        )
        .await
        .unwrap();
    assert!(sem_icone.icone_versao.is_none());
    assert!(sem_icone.icone_caminho.is_none());
}
