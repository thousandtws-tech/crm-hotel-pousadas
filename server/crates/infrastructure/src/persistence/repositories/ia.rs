//! Repositórios do AI Integration Hub — Model Registry, telemetria de
//! uso e conversas (fundação do runtime da fase 2).

use async_trait::async_trait;
use clarituz_domain::entities::ia::{
    IaConversa, IaMensagemRow, IaModelo, IaModeloInfo, IaUsoNovo, IaUsoResumo,
};
use clarituz_domain::error::DomainError;
use clarituz_domain::ports::{IaConversaRepository, IaModeloRepository, IaUsoRepository};
use sqlx::PgPool;

use crate::persistence::db::map_db_err;

pub struct PgIaModelo {
    pool: PgPool,
}

impl PgIaModelo {
    pub fn new(pool: PgPool) -> Self {
        Self { pool }
    }
}

#[async_trait]
impl IaModeloRepository for PgIaModelo {
    /// Upsert só toca os campos "observados" — custo e status editados
    /// pelo admin sobrevivem à sincronização do registry.
    async fn registrar_observados(
        &self,
        provedor: &str,
        modelos: &[IaModeloInfo],
    ) -> Result<usize, DomainError> {
        let mut n = 0usize;
        for m in modelos {
            sqlx::query(
                "INSERT INTO ai_modelo (provedor, modelo, nome)
                 VALUES ($1,$2,$3)
                 ON CONFLICT (provedor, modelo) DO UPDATE
                    SET nome = COALESCE(EXCLUDED.nome, ai_modelo.nome),
                        ultimo_visto_em = now()",
            )
            .bind(provedor)
            .bind(&m.id)
            .bind(&m.nome)
            .execute(&self.pool)
            .await
            .map_err(map_db_err)?;
            n += 1;
        }
        Ok(n)
    }

    async fn listar(&self, provedor: Option<&str>) -> Result<Vec<IaModelo>, DomainError> {
        match provedor {
            Some(p) => sqlx::query_as::<_, IaModelo>(
                "SELECT * FROM ai_modelo WHERE provedor = $1 ORDER BY modelo",
            )
            .bind(p)
            .fetch_all(&self.pool)
            .await
            .map_err(map_db_err),
            None => {
                sqlx::query_as::<_, IaModelo>("SELECT * FROM ai_modelo ORDER BY provedor, modelo")
                    .fetch_all(&self.pool)
                    .await
                    .map_err(map_db_err)
            }
        }
    }

    async fn definir_custos(
        &self,
        id: i64,
        entrada: Option<rust_decimal::Decimal>,
        saida: Option<rust_decimal::Decimal>,
    ) -> Result<(), DomainError> {
        sqlx::query(
            "UPDATE ai_modelo SET custo_entrada_usd_1m = $2, custo_saida_usd_1m = $3
             WHERE id = $1",
        )
        .bind(id)
        .bind(entrada)
        .bind(saida)
        .execute(&self.pool)
        .await
        .map_err(map_db_err)?;
        Ok(())
    }

    async fn custos(
        &self,
        provedor: &str,
        modelo: &str,
    ) -> Result<Option<(rust_decimal::Decimal, rust_decimal::Decimal)>, DomainError> {
        sqlx::query_as::<_, (rust_decimal::Decimal, rust_decimal::Decimal)>(
            "SELECT custo_entrada_usd_1m, custo_saida_usd_1m FROM ai_modelo
             WHERE provedor = $1 AND modelo = $2
               AND custo_entrada_usd_1m IS NOT NULL
               AND custo_saida_usd_1m IS NOT NULL",
        )
        .bind(provedor)
        .bind(modelo)
        .fetch_optional(&self.pool)
        .await
        .map_err(map_db_err)
    }
}

pub struct PgIaUso {
    pool: PgPool,
}

impl PgIaUso {
    pub fn new(pool: PgPool) -> Self {
        Self { pool }
    }
}

#[async_trait]
impl IaUsoRepository for PgIaUso {
    async fn registrar(&self, u: &IaUsoNovo) -> Result<i64, DomainError> {
        sqlx::query_scalar::<_, i64>(
            "INSERT INTO ai_uso
                (idfuncionario, idconversa, provedor, modelo, id_provedor,
                 prompt_tokens, completion_tokens, latencia_ms,
                 custo_estimado_usd, sucesso, erro)
             VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11) RETURNING id",
        )
        .bind(u.idfuncionario)
        .bind(u.idconversa)
        .bind(&u.provedor)
        .bind(&u.modelo)
        .bind(&u.id_provedor)
        .bind(u.prompt_tokens)
        .bind(u.completion_tokens)
        .bind(u.latencia_ms)
        .bind(u.custo_estimado_usd)
        .bind(u.sucesso)
        .bind(&u.erro)
        .fetch_one(&self.pool)
        .await
        .map_err(map_db_err)
    }

    async fn resumo(&self, dias: i64) -> Result<Vec<IaUsoResumo>, DomainError> {
        sqlx::query_as::<_, IaUsoResumoRow>(
            "SELECT provedor,
                    COUNT(*) AS geracoes,
                    COUNT(*) FILTER (WHERE sucesso) AS sucesso,
                    COUNT(*) FILTER (WHERE NOT sucesso) AS falhas,
                    COALESCE(SUM(prompt_tokens),0) AS prompt_tokens,
                    COALESCE(SUM(completion_tokens),0) AS completion_tokens,
                    SUM(custo_estimado_usd) AS custo_estimado_usd,
                    AVG(latencia_ms)::BIGINT AS latencia_media_ms
               FROM ai_uso
              WHERE criado_em >= now() - make_interval(days => $1::int)
              GROUP BY provedor ORDER BY provedor",
        )
        .bind(dias.max(1))
        .fetch_all(&self.pool)
        .await
        .map_err(map_db_err)
        .map(|rows| rows.into_iter().map(IaUsoResumo::from).collect())
    }
}

#[derive(sqlx::FromRow)]
struct IaUsoResumoRow {
    provedor: String,
    geracoes: i64,
    sucesso: i64,
    falhas: i64,
    prompt_tokens: i64,
    completion_tokens: i64,
    custo_estimado_usd: Option<rust_decimal::Decimal>,
    latencia_media_ms: Option<i64>,
}

impl From<IaUsoResumoRow> for IaUsoResumo {
    fn from(r: IaUsoResumoRow) -> Self {
        Self {
            provedor: r.provedor,
            geracoes: r.geracoes,
            sucesso: r.sucesso,
            falhas: r.falhas,
            prompt_tokens: r.prompt_tokens,
            completion_tokens: r.completion_tokens,
            custo_estimado_usd: r.custo_estimado_usd,
            latencia_media_ms: r.latencia_media_ms,
        }
    }
}

pub struct PgIaConversa {
    pool: PgPool,
}

impl PgIaConversa {
    pub fn new(pool: PgPool) -> Self {
        Self { pool }
    }
}

#[async_trait]
impl IaConversaRepository for PgIaConversa {
    async fn criar(
        &self,
        idfuncionario: i64,
        provedor: &str,
        modelo: &str,
        titulo: &str,
    ) -> Result<IaConversa, DomainError> {
        sqlx::query_as::<_, IaConversa>(
            "INSERT INTO ai_conversa (idfuncionario, provedor, modelo, titulo)
             VALUES ($1,$2,$3,$4) RETURNING *",
        )
        .bind(idfuncionario)
        .bind(provedor)
        .bind(modelo)
        .bind(titulo)
        .fetch_one(&self.pool)
        .await
        .map_err(map_db_err)
    }

    async fn do_funcionario(&self, idfuncionario: i64) -> Result<Vec<IaConversa>, DomainError> {
        sqlx::query_as::<_, IaConversa>(
            "SELECT * FROM ai_conversa
              WHERE idfuncionario = $1 AND ativa
              ORDER BY atualizado_em DESC LIMIT 50",
        )
        .bind(idfuncionario)
        .fetch_all(&self.pool)
        .await
        .map_err(map_db_err)
    }

    async fn buscar(&self, id: i64) -> Result<Option<IaConversa>, DomainError> {
        sqlx::query_as::<_, IaConversa>("SELECT * FROM ai_conversa WHERE id = $1")
            .bind(id)
            .fetch_optional(&self.pool)
            .await
            .map_err(map_db_err)
    }

    async fn mensagens(&self, idconversa: i64) -> Result<Vec<IaMensagemRow>, DomainError> {
        sqlx::query_as::<_, IaMensagemRow>(
            "SELECT * FROM ai_mensagem WHERE idconversa = $1 ORDER BY criado_em",
        )
        .bind(idconversa)
        .fetch_all(&self.pool)
        .await
        .map_err(map_db_err)
    }

    async fn adicionar_mensagem(
        &self,
        idconversa: i64,
        papel: &str,
        conteudo: &str,
        tokens: Option<i32>,
    ) -> Result<i64, DomainError> {
        let mut tx = self.pool.begin().await.map_err(map_db_err)?;
        let id = sqlx::query_scalar::<_, i64>(
            "INSERT INTO ai_mensagem (idconversa, papel, conteudo, tokens)
             VALUES ($1,$2,$3,$4) RETURNING id",
        )
        .bind(idconversa)
        .bind(papel)
        .bind(conteudo)
        .bind(tokens)
        .fetch_one(&mut *tx)
        .await
        .map_err(map_db_err)?;
        sqlx::query("UPDATE ai_conversa SET atualizado_em = now() WHERE id = $1")
            .bind(idconversa)
            .execute(&mut *tx)
            .await
            .map_err(map_db_err)?;
        tx.commit().await.map_err(map_db_err)?;
        Ok(id)
    }
}
