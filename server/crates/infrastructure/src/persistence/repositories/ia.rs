//! Repositórios do AI Integration Hub — Model Registry, telemetria de
//! uso e conversas (fundação do runtime da fase 2).

use async_trait::async_trait;
use clarituz_domain::entities::ia::{
    IaAgente, IaAprovacaoView, IaConversa, IaExecucao, IaMensagemRow, IaModelo, IaModeloInfo,
    IaToolCallRow, IaUsoNovo, IaUsoResumo,
};
use clarituz_domain::error::DomainError;
use clarituz_domain::ports::{
    IaAgenteRepository, IaConversaRepository, IaExecucaoRepository, IaModeloRepository,
    IaUsoRepository, NovoIaAgente,
};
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
        origem: &str,
    ) -> Result<IaConversa, DomainError> {
        sqlx::query_as::<_, IaConversa>(
            "INSERT INTO ai_conversa (idfuncionario, provedor, modelo, titulo, origem)
             VALUES ($1,$2,$3,$4,$5) RETURNING *",
        )
        .bind(idfuncionario)
        .bind(provedor)
        .bind(modelo)
        .bind(titulo)
        .bind(origem)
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
        tool_call: Option<&serde_json::Value>,
    ) -> Result<i64, DomainError> {
        let mut tx = self.pool.begin().await.map_err(map_db_err)?;
        let id = sqlx::query_scalar::<_, i64>(
            "INSERT INTO ai_mensagem (idconversa, papel, conteudo, tokens, tool_call)
             VALUES ($1,$2,$3,$4,$5) RETURNING id",
        )
        .bind(idconversa)
        .bind(papel)
        .bind(conteudo)
        .bind(tokens)
        .bind(tool_call)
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

// ---------------------------------------------------------------------------
// Agent Runtime — `ai_agente` / `ai_execucao` / `ai_tool_call` / `ai_aprovacao`.
// ---------------------------------------------------------------------------

pub struct PgIaAgente {
    pool: PgPool,
}

impl PgIaAgente {
    pub fn new(pool: PgPool) -> Self {
        Self { pool }
    }
}

#[async_trait]
impl IaAgenteRepository for PgIaAgente {
    async fn criar(&self, a: &NovoIaAgente) -> Result<i64, DomainError> {
        sqlx::query_scalar::<_, i64>(
            "INSERT INTO ai_agente
               (nome, descricao, objetivo, provedor, modelo, instrucoes,
                ferramentas, limites, politica_aprovacao, ativo, criado_por)
             VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11) RETURNING id",
        )
        .bind(&a.nome)
        .bind(&a.descricao)
        .bind(&a.objetivo)
        .bind(&a.provedor)
        .bind(&a.modelo)
        .bind(&a.instrucoes)
        .bind(serde_json::json!(a.ferramentas))
        .bind(&a.limites)
        .bind(&a.politica_aprovacao)
        .bind(a.ativo)
        .bind(a.criado_por)
        .fetch_one(&self.pool)
        .await
        .map_err(map_db_err)
    }

    async fn atualizar(&self, id: i64, a: &NovoIaAgente) -> Result<(), DomainError> {
        let n = sqlx::query(
            "UPDATE ai_agente SET
                nome = $2, descricao = $3, objetivo = $4, provedor = $5,
                modelo = $6, instrucoes = $7, ferramentas = $8, limites = $9,
                politica_aprovacao = $10, ativo = $11,
                versao = versao + 1, atualizado_em = now()
             WHERE id = $1",
        )
        .bind(id)
        .bind(&a.nome)
        .bind(&a.descricao)
        .bind(&a.objetivo)
        .bind(&a.provedor)
        .bind(&a.modelo)
        .bind(&a.instrucoes)
        .bind(serde_json::json!(a.ferramentas))
        .bind(&a.limites)
        .bind(&a.politica_aprovacao)
        .bind(a.ativo)
        .execute(&self.pool)
        .await
        .map_err(map_db_err)?
        .rows_affected();
        if n == 0 {
            return Err(DomainError::nao_encontrado("Agente não encontrado."));
        }
        Ok(())
    }

    async fn listar(&self) -> Result<Vec<IaAgente>, DomainError> {
        sqlx::query_as::<_, IaAgente>("SELECT * FROM ai_agente ORDER BY nome")
            .fetch_all(&self.pool)
            .await
            .map_err(map_db_err)
    }

    async fn buscar(&self, id: i64) -> Result<Option<IaAgente>, DomainError> {
        sqlx::query_as::<_, IaAgente>("SELECT * FROM ai_agente WHERE id = $1")
            .bind(id)
            .fetch_optional(&self.pool)
            .await
            .map_err(map_db_err)
    }

    async fn definir_ativo(&self, id: i64, ativo: bool) -> Result<(), DomainError> {
        let n = sqlx::query("UPDATE ai_agente SET ativo = $2, atualizado_em = now() WHERE id = $1")
            .bind(id)
            .bind(ativo)
            .execute(&self.pool)
            .await
            .map_err(map_db_err)?
            .rows_affected();
        if n == 0 {
            return Err(DomainError::nao_encontrado("Agente não encontrado."));
        }
        Ok(())
    }
}

pub struct PgIaExecucao {
    pool: PgPool,
}

impl PgIaExecucao {
    pub fn new(pool: PgPool) -> Self {
        Self { pool }
    }
}

const EXEC_COLS: &str = "id, idagente, idconversa, disparado_por, status, entrada,
                         saida, passos, prompt_tokens, completion_tokens,
                         custo_estimado_usd, erro, criado_em, concluido_em";

const TOOL_COLS: &str = "id, idexecucao, ferramenta, argumentos, resultado,
                         status, risco, erro, criado_em, executada_em";

#[async_trait]
impl IaExecucaoRepository for PgIaExecucao {
    async fn abrir(
        &self,
        idagente: i64,
        idconversa: Option<i64>,
        disparado_por: Option<i64>,
        entrada: &str,
    ) -> Result<i64, DomainError> {
        sqlx::query_scalar::<_, i64>(
            "INSERT INTO ai_execucao (idagente, idconversa, disparado_por, entrada)
             VALUES ($1,$2,$3,$4) RETURNING id",
        )
        .bind(idagente)
        .bind(idconversa)
        .bind(disparado_por)
        .bind(entrada)
        .fetch_one(&self.pool)
        .await
        .map_err(map_db_err)
    }

    async fn buscar(&self, id: i64) -> Result<Option<IaExecucao>, DomainError> {
        sqlx::query_as::<_, IaExecucao>(&format!(
            "SELECT {EXEC_COLS} FROM ai_execucao WHERE id = $1"
        ))
        .bind(id)
        .fetch_optional(&self.pool)
        .await
        .map_err(map_db_err)
    }

    async fn listar(
        &self,
        idagente: Option<i64>,
        limite: i64,
    ) -> Result<Vec<IaExecucao>, DomainError> {
        sqlx::query_as::<_, IaExecucao>(&format!(
            "SELECT {EXEC_COLS} FROM ai_execucao
              WHERE ($1::bigint IS NULL OR idagente = $1)
              ORDER BY criado_em DESC LIMIT $2"
        ))
        .bind(idagente)
        .bind(limite.clamp(1, 100))
        .fetch_all(&self.pool)
        .await
        .map_err(map_db_err)
    }

    async fn registrar_passo(
        &self,
        id: i64,
        prompt_tokens: i32,
        completion_tokens: i32,
        custo: rust_decimal::Decimal,
    ) -> Result<(), DomainError> {
        sqlx::query(
            "UPDATE ai_execucao SET
                passos = passos + 1,
                prompt_tokens = prompt_tokens + $2,
                completion_tokens = completion_tokens + $3,
                custo_estimado_usd = custo_estimado_usd + $4
             WHERE id = $1",
        )
        .bind(id)
        .bind(prompt_tokens)
        .bind(completion_tokens)
        .bind(custo)
        .execute(&self.pool)
        .await
        .map_err(map_db_err)?;
        Ok(())
    }

    async fn mudar_status(&self, id: i64, status: &str) -> Result<(), DomainError> {
        sqlx::query("UPDATE ai_execucao SET status = $2 WHERE id = $1")
            .bind(id)
            .bind(status)
            .execute(&self.pool)
            .await
            .map_err(map_db_err)?;
        Ok(())
    }

    async fn fechar(
        &self,
        id: i64,
        status: &str,
        saida: Option<&str>,
        erro: Option<&str>,
    ) -> Result<(), DomainError> {
        sqlx::query(
            "UPDATE ai_execucao SET status = $2, saida = $3, erro = $4,
                concluido_em = now()
             WHERE id = $1",
        )
        .bind(id)
        .bind(status)
        .bind(saida)
        .bind(erro)
        .execute(&self.pool)
        .await
        .map_err(map_db_err)?;
        Ok(())
    }

    async fn tool_call_registrar(
        &self,
        idexecucao: i64,
        ferramenta: &str,
        argumentos: &serde_json::Value,
        risco: &str,
    ) -> Result<i64, DomainError> {
        sqlx::query_scalar::<_, i64>(
            "INSERT INTO ai_tool_call (idexecucao, ferramenta, argumentos, risco)
             VALUES ($1,$2,$3,$4) RETURNING id",
        )
        .bind(idexecucao)
        .bind(ferramenta)
        .bind(argumentos)
        .bind(risco)
        .fetch_one(&self.pool)
        .await
        .map_err(map_db_err)
    }

    async fn tool_call_concluir(
        &self,
        id: i64,
        status: &str,
        resultado: Option<&serde_json::Value>,
        erro: Option<&str>,
    ) -> Result<(), DomainError> {
        sqlx::query(
            "UPDATE ai_tool_call SET status = $2, resultado = $3, erro = $4,
                executada_em = now()
             WHERE id = $1",
        )
        .bind(id)
        .bind(status)
        .bind(resultado)
        .bind(erro)
        .execute(&self.pool)
        .await
        .map_err(map_db_err)?;
        Ok(())
    }

    async fn tool_calls(&self, idexecucao: i64) -> Result<Vec<IaToolCallRow>, DomainError> {
        sqlx::query_as::<_, IaToolCallRow>(&format!(
            "SELECT {TOOL_COLS} FROM ai_tool_call WHERE idexecucao = $1 ORDER BY criado_em"
        ))
        .bind(idexecucao)
        .fetch_all(&self.pool)
        .await
        .map_err(map_db_err)
    }

    async fn tool_call(&self, id: i64) -> Result<Option<IaToolCallRow>, DomainError> {
        sqlx::query_as::<_, IaToolCallRow>(&format!(
            "SELECT {TOOL_COLS} FROM ai_tool_call WHERE id = $1"
        ))
        .bind(id)
        .fetch_optional(&self.pool)
        .await
        .map_err(map_db_err)
    }

    async fn aprovacao_criar(&self, id_tool_call: i64) -> Result<i64, DomainError> {
        sqlx::query_scalar::<_, i64>(
            "INSERT INTO ai_aprovacao (id_tool_call) VALUES ($1) RETURNING id",
        )
        .bind(id_tool_call)
        .fetch_one(&self.pool)
        .await
        .map_err(map_db_err)
    }

    async fn aprovacao_pendente(&self, id_tool_call: i64) -> Result<Option<i64>, DomainError> {
        sqlx::query_scalar::<_, Option<i64>>(
            "SELECT id FROM ai_aprovacao
              WHERE id_tool_call = $1 AND status = 'pendente' AND expira_em > now()
              ORDER BY criado_em DESC LIMIT 1",
        )
        .bind(id_tool_call)
        .fetch_optional(&self.pool)
        .await
        .map(|o| o.flatten())
        .map_err(map_db_err)
    }

    async fn aprovacao_decidir(
        &self,
        id: i64,
        status: &str,
        decidida_por: i64,
        motivo: Option<&str>,
    ) -> Result<(), DomainError> {
        sqlx::query(
            "UPDATE ai_aprovacao SET status = $2, decidida_por = $3, motivo = $4,
                decisao_em = now()
             WHERE id = $1 AND status = 'pendente'",
        )
        .bind(id)
        .bind(status)
        .bind(decidida_por)
        .bind(motivo)
        .execute(&self.pool)
        .await
        .map_err(map_db_err)?;
        Ok(())
    }

    async fn aprovacoes_pendentes(&self) -> Result<Vec<IaAprovacaoView>, DomainError> {
        sqlx::query_as::<_, IaAprovacaoView>(
            "SELECT a.id, a.id_tool_call, a.status, a.decidida_por, a.decisao_em,
                    a.motivo, a.expira_em, a.criado_em,
                    t.ferramenta, t.argumentos, t.risco, t.idexecucao,
                    g.nome AS agente
               FROM ai_aprovacao a
               JOIN ai_tool_call t ON t.id = a.id_tool_call
               JOIN ai_execucao e ON e.id = t.idexecucao
               JOIN ai_agente g ON g.id = e.idagente
              WHERE a.status = 'pendente' AND a.expira_em > now()
              ORDER BY a.criado_em",
        )
        .fetch_all(&self.pool)
        .await
        .map_err(map_db_err)
    }
}
