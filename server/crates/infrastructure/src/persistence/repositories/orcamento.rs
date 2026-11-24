//! Orçamentos — propostas comerciais da recepção (consultivas, sem
//! efeito sobre inventário). Cabeçalho + itens na mesma transação,
//! auditoria pelo helper compartilhado.

use super::audit;
use crate::persistence::db::map_db_err;
use async_trait::async_trait;
use clarituz_domain::entities::{NovoLog, Orcamento, OrcamentoItem};
use clarituz_domain::ports::{NovoOrcamento, OrcamentoRepository};
use clarituz_domain::DomainError;
use clarituz_shared::{Page, PageParams};
use sqlx::PgPool;

#[derive(Clone)]
pub struct PgOrcamentoRepository {
    pool: PgPool,
}
impl PgOrcamentoRepository {
    pub fn new(pool: PgPool) -> Self {
        Self { pool }
    }
}

const COLS: &str = "id, numero, titulo, destinatario, inicio, fim, noites,
                    hospedes_total, quartos_total, pavimento, modo_preco,
                    valor_unitario, total, inclui_cafe, condicoes,
                    nota_acomodacoes, valido_ate, status, usuario_id,
                    criado_em, atualizado_em, version";
const ITEM_COLS: &str = "id, orcamento_id, tipo_acomodacao_id, categoria,
                         ocupacao, quantidade, pessoas, ordem, idacomodacao,
                         valor";

#[async_trait]
impl OrcamentoRepository for PgOrcamentoRepository {
    async fn proximo_numero(&self) -> Result<i64, DomainError> {
        let n: i64 = sqlx::query_scalar("SELECT COALESCE(MAX(numero), 0) + 1 FROM orcamento")
            .fetch_one(&self.pool)
            .await
            .map_err(map_db_err)?;
        Ok(n)
    }

    async fn criar(&self, n: &NovoOrcamento, log: NovoLog) -> Result<Orcamento, DomainError> {
        let mut tx = self.pool.begin().await.map_err(map_db_err)?;
        let orc = sqlx::query_as::<_, Orcamento>(&format!(
            "INSERT INTO orcamento
                (numero, titulo, destinatario, inicio, fim, noites,
                 hospedes_total, quartos_total, pavimento, modo_preco,
                 valor_unitario, total, inclui_cafe, condicoes,
                 nota_acomodacoes, valido_ate, usuario_id)
             VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17)
             RETURNING {COLS}"
        ))
        .bind(n.numero)
        .bind(&n.titulo)
        .bind(&n.destinatario)
        .bind(n.inicio)
        .bind(n.fim)
        .bind(n.noites)
        .bind(n.hospedes_total)
        .bind(n.quartos_total)
        .bind(&n.pavimento)
        .bind(&n.modo_preco)
        .bind(n.valor_unitario)
        .bind(n.total)
        .bind(n.inclui_cafe)
        .bind(&n.condicoes)
        .bind(&n.nota_acomodacoes)
        .bind(n.valido_ate)
        .bind(n.usuario_id)
        .fetch_one(&mut *tx)
        .await
        .map_err(map_db_err)?;

        for it in &n.itens {
            sqlx::query(
                "INSERT INTO orcamento_item
                    (orcamento_id, tipo_acomodacao_id, categoria, ocupacao,
                     quantidade, pessoas, ordem, idacomodacao, valor)
                 VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9)",
            )
            .bind(orc.id)
            .bind(it.tipo_acomodacao_id)
            .bind(&it.categoria)
            .bind(&it.ocupacao)
            .bind(it.quantidade)
            .bind(it.pessoas)
            .bind(it.ordem)
            .bind(it.idacomodacao)
            .bind(it.valor)
            .execute(&mut *tx)
            .await
            .map_err(map_db_err)?;
        }
        audit::gravar(&mut *tx, &log).await?;
        tx.commit().await.map_err(map_db_err)?;
        Ok(orc)
    }

    async fn buscar(&self, id: i64) -> Result<Option<Orcamento>, DomainError> {
        sqlx::query_as::<_, Orcamento>(&format!("SELECT {COLS} FROM orcamento WHERE id = $1"))
            .bind(id)
            .fetch_optional(&self.pool)
            .await
            .map_err(map_db_err)
    }

    async fn itens(&self, orcamento_id: i64) -> Result<Vec<OrcamentoItem>, DomainError> {
        sqlx::query_as::<_, OrcamentoItem>(&format!(
            "SELECT {ITEM_COLS} FROM orcamento_item WHERE orcamento_id = $1 ORDER BY ordem, id"
        ))
        .bind(orcamento_id)
        .fetch_all(&self.pool)
        .await
        .map_err(map_db_err)
    }

    async fn listar(&self, page: PageParams) -> Result<Page<Orcamento>, DomainError> {
        let p = page.sanitized();
        let total: i64 = sqlx::query_scalar("SELECT COUNT(*) FROM orcamento")
            .fetch_one(&self.pool)
            .await
            .map_err(map_db_err)?;
        let items = sqlx::query_as::<_, Orcamento>(&format!(
            "SELECT {COLS} FROM orcamento ORDER BY criado_em DESC LIMIT $1 OFFSET $2"
        ))
        .bind(p.limit())
        .bind(p.offset())
        .fetch_all(&self.pool)
        .await
        .map_err(map_db_err)?;
        Ok(Page::new(items, p, total))
    }

    async fn atualizar_status(
        &self,
        id: i64,
        status: &str,
        log: NovoLog,
    ) -> Result<(), DomainError> {
        let mut tx = self.pool.begin().await.map_err(map_db_err)?;
        sqlx::query(
            "UPDATE orcamento SET status = $2, atualizado_em = now(), version = version + 1
             WHERE id = $1",
        )
        .bind(id)
        .bind(status)
        .execute(&mut *tx)
        .await
        .map_err(map_db_err)?;
        audit::gravar(&mut *tx, &log).await?;
        tx.commit().await.map_err(map_db_err)?;
        Ok(())
    }
}
