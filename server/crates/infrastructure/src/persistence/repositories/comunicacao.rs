//! Repositórios do módulo de comunicação — fila de envio, matriz,
//! supressão de e-mail, push, avaliações e fidelidade.

use async_trait::async_trait;
use chrono::{DateTime, Utc};
use clarituz_domain::entities::*;
use clarituz_domain::enums::{CanalEnvio, StatusAvaliacao};
use clarituz_domain::error::DomainError;
use clarituz_domain::ports::*;
use sqlx::PgPool;

use crate::persistence::db::map_db_err;

pub struct PgFilaEnvio {
    pool: PgPool,
}

impl PgFilaEnvio {
    pub fn new(pool: PgPool) -> Self {
        Self { pool }
    }
}

#[async_trait]
impl FilaEnvioRepository for PgFilaEnvio {
    async fn enfileirar(&self, n: NovoEnvio) -> Result<i64, DomainError> {
        sqlx::query_scalar(
            "INSERT INTO fila_envio
                (canal, destino, template, payload, idreserva, idcliente,
                 idfuncionario, agendado_para)
             VALUES ($1,$2,$3,$4,$5,$6,$7,$8) RETURNING id",
        )
        .bind(n.canal)
        .bind(&n.destino)
        .bind(&n.template)
        .bind(&n.payload)
        .bind(n.idreserva)
        .bind(n.idcliente)
        .bind(n.idfuncionario)
        .bind(n.agendado_para)
        .fetch_one(&self.pool)
        .await
        .map_err(map_db_err)
    }

    async fn proximos(
        &self,
        agora: DateTime<Utc>,
        limite: i64,
    ) -> Result<Vec<ItemFila>, DomainError> {
        // Claim atômico: réplicas concorrentes não pegam o mesmo item —
        // FOR UPDATE SKIP LOCKED marca como 'enviando' na mesma query.
        sqlx::query_as::<_, ItemFila>(
            "UPDATE fila_envio SET status='enviando'
             WHERE id IN (
                 SELECT id FROM fila_envio
                 WHERE status='pendente' AND agendado_para <= $1
                 ORDER BY agendado_para
                 LIMIT $2
                 FOR UPDATE SKIP LOCKED
             )
             RETURNING *",
        )
        .bind(agora)
        .bind(limite)
        .fetch_all(&self.pool)
        .await
        .map_err(map_db_err)
    }

    async fn marcar_enviado(
        &self,
        id: i64,
        provider_msg_id: Option<String>,
    ) -> Result<(), DomainError> {
        sqlx::query(
            "UPDATE fila_envio SET status='enviado', enviado_em=now(),
             provider_msg_id=$2, ultimo_erro=NULL WHERE id=$1",
        )
        .bind(id)
        .bind(provider_msg_id)
        .execute(&self.pool)
        .await
        .map_err(map_db_err)?;
        Ok(())
    }

    async fn marcar_falha(
        &self,
        id: i64,
        erro: &str,
        backoff_segundos: i64,
    ) -> Result<(), DomainError> {
        // Esq. exponencial na agenda; após 8 tentativas desiste de vez.
        sqlx::query(
            "UPDATE fila_envio SET
                tentativas = tentativas + 1,
                ultimo_erro = $2,
                agendado_para = now() + make_interval(secs => $3),
                status = CASE WHEN tentativas + 1 >= 8
                              THEN 'falhou'::status_envio
                              ELSE 'pendente'::status_envio END
             WHERE id=$1",
        )
        .bind(id)
        .bind(erro)
        .bind(backoff_segundos.max(30) as i32)
        .execute(&self.pool)
        .await
        .map_err(map_db_err)?;
        Ok(())
    }

    async fn cancelar(&self, id: i64) -> Result<(), DomainError> {
        sqlx::query("UPDATE fila_envio SET status='cancelado' WHERE id=$1")
            .bind(id)
            .execute(&self.pool)
            .await
            .map_err(map_db_err)?;
        Ok(())
    }

    async fn vincular_provedor(
        &self,
        id: i64,
        provedor: &str,
        idintegracao: Option<i64>,
    ) -> Result<(), DomainError> {
        sqlx::query("UPDATE fila_envio SET provedor=$2, idintegracao=$3 WHERE id=$1")
            .bind(id)
            .bind(provedor)
            .bind(idintegracao)
            .execute(&self.pool)
            .await
            .map_err(map_db_err)?;
        Ok(())
    }

    /// O `provider_msg_id` pode compor `id|messageId` (Z-API) — casa
    /// qualquer dos dois segmentos; o marco só avança (COALESCE).
    async fn marcar_entrega(
        &self,
        provedor: &str,
        provider_msg_id: &str,
    ) -> Result<u64, DomainError> {
        let r = sqlx::query(
            "UPDATE fila_envio SET entregue_em = COALESCE(entregue_em, now())
             WHERE provedor = $1 AND (
                 provider_msg_id = $2
                 OR provider_msg_id LIKE $2 || '|%'
                 OR provider_msg_id LIKE '%|' || $2
             )",
        )
        .bind(provedor)
        .bind(provider_msg_id)
        .execute(&self.pool)
        .await
        .map_err(map_db_err)?;
        Ok(r.rows_affected())
    }

    async fn marcar_lido(&self, provedor: &str, provider_msg_id: &str) -> Result<u64, DomainError> {
        let r = sqlx::query(
            "UPDATE fila_envio SET lido_em = COALESCE(lido_em, now()),
                entregue_em = COALESCE(entregue_em, now())
             WHERE provedor = $1 AND (
                 provider_msg_id = $2
                 OR provider_msg_id LIKE $2 || '|%'
                 OR provider_msg_id LIKE '%|' || $2
             )",
        )
        .bind(provedor)
        .bind(provider_msg_id)
        .execute(&self.pool)
        .await
        .map_err(map_db_err)?;
        Ok(r.rows_affected())
    }

    /// DLR terminal do provedor — encerra sem retry; 'desconhecido'
    /// vira 'falhou' (a resposta tardia fecha a ambiguidade), estados
    /// já terminais ficam intactos.
    async fn marcar_falha_remota(
        &self,
        provedor: &str,
        provider_msg_id: &str,
        erro: &str,
    ) -> Result<u64, DomainError> {
        let r = sqlx::query(
            "UPDATE fila_envio SET status='falhou', ultimo_erro=$3
             WHERE provedor = $1
               AND status IN ('pendente','enviando','enviado','desconhecido')
               AND (
                   provider_msg_id = $2
                   OR provider_msg_id LIKE $2 || '|%'
                   OR provider_msg_id LIKE '%|' || $2
               )",
        )
        .bind(provedor)
        .bind(provider_msg_id)
        .bind(erro)
        .execute(&self.pool)
        .await
        .map_err(map_db_err)?;
        Ok(r.rows_affected())
    }

    async fn listar(&self, limite: i64) -> Result<Vec<ItemFila>, DomainError> {
        sqlx::query_as::<_, ItemFila>("SELECT * FROM fila_envio ORDER BY id DESC LIMIT $1")
            .bind(limite)
            .fetch_all(&self.pool)
            .await
            .map_err(map_db_err)
    }

    /// `ON CONFLICT DO NOTHING` no índice único parcial de `dedup_key` —
    /// a dedup mora no banco, não em memória: refresh, double-click,
    /// eventos repetidos e workers concorrentes não duplicam a intenção.
    async fn enfileirar_dedup(
        &self,
        n: &NovoEnvio,
        dedup_key: &str,
        template_versao: i32,
    ) -> Result<Option<i64>, DomainError> {
        sqlx::query_scalar::<_, i64>(
            "INSERT INTO fila_envio
                (canal, destino, template, payload, idreserva, idcliente,
                 idfuncionario, agendado_para, dedup_key, template_versao)
             VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10)
             ON CONFLICT (dedup_key) WHERE dedup_key IS NOT NULL
             DO NOTHING
             RETURNING id",
        )
        .bind(n.canal)
        .bind(&n.destino)
        .bind(&n.template)
        .bind(&n.payload)
        .bind(n.idreserva)
        .bind(n.idcliente)
        .bind(n.idfuncionario)
        .bind(n.agendado_para)
        .bind(dedup_key)
        .bind(template_versao)
        .fetch_optional(&self.pool)
        .await
        .map_err(map_db_err)
    }

    async fn por_reserva(&self, idreserva: i64) -> Result<Vec<ItemFila>, DomainError> {
        sqlx::query_as::<_, ItemFila>("SELECT * FROM fila_envio WHERE idreserva = $1 ORDER BY id")
            .bind(idreserva)
            .fetch_all(&self.pool)
            .await
            .map_err(map_db_err)
    }

    async fn buscar(&self, id: i64) -> Result<Option<ItemFila>, DomainError> {
        sqlx::query_as::<_, ItemFila>("SELECT * FROM fila_envio WHERE id = $1")
            .bind(id)
            .fetch_optional(&self.pool)
            .await
            .map_err(map_db_err)
    }

    async fn suprimir_pendentes(
        &self,
        idreserva: i64,
        templates: &[&str],
        motivo: &str,
    ) -> Result<u64, DomainError> {
        let r = sqlx::query(
            "UPDATE fila_envio SET status='suprimido', ultimo_erro=$3
             WHERE idreserva=$1 AND template = ANY($2) AND status='pendente'",
        )
        .bind(idreserva)
        .bind(templates)
        .bind(motivo)
        .execute(&self.pool)
        .await
        .map_err(map_db_err)?;
        Ok(r.rows_affected())
    }

    async fn marcar_suprimido(&self, id: i64, motivo: &str) -> Result<(), DomainError> {
        // Só suprime o que ainda não saiu — enviado/entregue fica intocado.
        sqlx::query(
            "UPDATE fila_envio SET status='suprimido', ultimo_erro=$2
             WHERE id=$1 AND status IN ('pendente','enviando')",
        )
        .bind(id)
        .bind(motivo)
        .execute(&self.pool)
        .await
        .map_err(map_db_err)?;
        Ok(())
    }

    async fn marcar_desconhecido(&self, id: i64, erro: &str) -> Result<(), DomainError> {
        sqlx::query(
            "UPDATE fila_envio SET status='desconhecido', ultimo_erro=$2,
                tentativas = tentativas + 1
             WHERE id=$1 AND status IN ('pendente','enviando')",
        )
        .bind(id)
        .bind(erro)
        .execute(&self.pool)
        .await
        .map_err(map_db_err)?;
        Ok(())
    }

    async fn reenvios_recentes(&self, idreserva: i64, janela_seg: i64) -> Result<i64, DomainError> {
        sqlx::query_scalar::<_, i64>(
            "SELECT COUNT(*) FROM fila_envio
             WHERE idreserva = $1 AND dedup_key ~ ':re[0-9]+$'
               AND criado_em > now() - make_interval(secs => $2)",
        )
        .bind(idreserva)
        .bind(janela_seg.max(1) as i32)
        .fetch_one(&self.pool)
        .await
        .map_err(map_db_err)
    }

    async fn falhas(
        &self,
        desde: DateTime<Utc>,
        limite: i64,
    ) -> Result<Vec<ItemFila>, DomainError> {
        sqlx::query_as::<_, ItemFila>(
            "SELECT * FROM fila_envio
             WHERE status IN ('falhou','desconhecido') AND agendado_para >= $1
             ORDER BY id LIMIT $2",
        )
        .bind(desde)
        .bind(limite)
        .fetch_all(&self.pool)
        .await
        .map_err(map_db_err)
    }

    async fn email_suprimido(&self, email: &str) -> Result<bool, DomainError> {
        sqlx::query_scalar::<_, bool>(
            "SELECT EXISTS(SELECT 1 FROM email_supressao WHERE email = lower(trim($1)))",
        )
        .bind(email)
        .fetch_one(&self.pool)
        .await
        .map_err(map_db_err)
    }

    async fn suprimir_email(&self, email: &str, motivo: &str) -> Result<(), DomainError> {
        sqlx::query(
            "INSERT INTO email_supressao (email, motivo) VALUES (lower(trim($1)), $2)
             ON CONFLICT (email) DO NOTHING",
        )
        .bind(email)
        .bind(motivo)
        .execute(&self.pool)
        .await
        .map_err(map_db_err)?;
        Ok(())
    }

    async fn regras_do_evento(&self, evento: &str) -> Result<Vec<RegraMatriz>, DomainError> {
        sqlx::query_as::<_, RegraMatriz>(
            "SELECT evento, canal, papel, ativo FROM notificacao_matriz
             WHERE evento=$1 AND ativo",
        )
        .bind(evento)
        .fetch_all(&self.pool)
        .await
        .map_err(map_db_err)
    }

    async fn listar_matriz(&self) -> Result<Vec<RegraMatriz>, DomainError> {
        sqlx::query_as::<_, RegraMatriz>(
            "SELECT evento, canal, papel, ativo FROM notificacao_matriz
             ORDER BY evento, canal, papel",
        )
        .fetch_all(&self.pool)
        .await
        .map_err(map_db_err)
    }

    async fn gravar_regra(&self, r: &RegraMatriz) -> Result<(), DomainError> {
        sqlx::query(
            "INSERT INTO notificacao_matriz (evento, canal, papel, ativo)
             VALUES ($1,$2,$3,$4)
             ON CONFLICT (evento, canal, papel)
             DO UPDATE SET ativo = EXCLUDED.ativo",
        )
        .bind(&r.evento)
        .bind(r.canal)
        .bind(r.papel)
        .bind(r.ativo)
        .execute(&self.pool)
        .await
        .map_err(map_db_err)?;
        Ok(())
    }
}

// ---------------------------------------------------------------------------
// push
// ---------------------------------------------------------------------------

pub struct PgPushRepository {
    pool: PgPool,
}

impl PgPushRepository {
    pub fn new(pool: PgPool) -> Self {
        Self { pool }
    }
}

#[async_trait]
impl PushRepository for PgPushRepository {
    async fn gravar(&self, s: &PushSubscription) -> Result<(), DomainError> {
        sqlx::query(
            "INSERT INTO push_subscription (idfuncionario, endpoint, p256dh, auth, user_agent)
             VALUES ($1,$2,$3,$4,$5)
             ON CONFLICT (endpoint) DO UPDATE SET
                 idfuncionario=EXCLUDED.idfuncionario,
                 p256dh=EXCLUDED.p256dh, auth=EXCLUDED.auth,
                 user_agent=EXCLUDED.user_agent",
        )
        .bind(s.idfuncionario)
        .bind(&s.endpoint)
        .bind(&s.p256dh)
        .bind(&s.auth)
        .bind(&s.user_agent)
        .execute(&self.pool)
        .await
        .map_err(map_db_err)?;
        Ok(())
    }

    async fn remover(&self, endpoint: &str) -> Result<(), DomainError> {
        sqlx::query("DELETE FROM push_subscription WHERE endpoint=$1")
            .bind(endpoint)
            .execute(&self.pool)
            .await
            .map_err(map_db_err)?;
        Ok(())
    }

    async fn por_papel(&self, papel: i16) -> Result<Vec<PushSubscription>, DomainError> {
        sqlx::query_as::<_, PushSubscription>(
            "SELECT p.* FROM push_subscription p
             JOIN funcionario f ON f.id = p.idfuncionario
             WHERE f.nivel <= $1 AND f.ativo",
        )
        .bind(papel)
        .fetch_all(&self.pool)
        .await
        .map_err(map_db_err)
    }
}

// ---------------------------------------------------------------------------
// avaliações
// ---------------------------------------------------------------------------

pub struct PgAvaliacaoRepository {
    pool: PgPool,
}

impl PgAvaliacaoRepository {
    pub fn new(pool: PgPool) -> Self {
        Self { pool }
    }
}

#[async_trait]
impl AvaliacaoRepository for PgAvaliacaoRepository {
    async fn criar(
        &self,
        idreserva: i64,
        idcliente: i64,
        plataforma: &str,
    ) -> Result<Avaliacao, DomainError> {
        sqlx::query_as::<_, Avaliacao>(
            "INSERT INTO avaliacao (idreserva, idcliente, plataforma)
             VALUES ($1,$2,$3) RETURNING *",
        )
        .bind(idreserva)
        .bind(idcliente)
        .bind(plataforma)
        .fetch_one(&self.pool)
        .await
        .map_err(map_db_err)
    }

    async fn por_token(&self, token: uuid::Uuid) -> Result<Avaliacao, DomainError> {
        sqlx::query_as::<_, Avaliacao>("SELECT * FROM avaliacao WHERE token=$1")
            .bind(token)
            .fetch_one(&self.pool)
            .await
            .map_err(map_db_err)
    }

    async fn por_reserva(&self, idreserva: i64) -> Result<Option<Avaliacao>, DomainError> {
        sqlx::query_as::<_, Avaliacao>(
            "SELECT * FROM avaliacao WHERE idreserva=$1 ORDER BY id DESC LIMIT 1",
        )
        .bind(idreserva)
        .fetch_optional(&self.pool)
        .await
        .map_err(map_db_err)
    }

    async fn marcar_enviada(&self, id: i64) -> Result<(), DomainError> {
        sqlx::query("UPDATE avaliacao SET enviado_em=now() WHERE id=$1")
            .bind(id)
            .execute(&self.pool)
            .await
            .map_err(map_db_err)?;
        Ok(())
    }

    async fn marcar_lembrete(&self, id: i64) -> Result<(), DomainError> {
        sqlx::query("UPDATE avaliacao SET lembrete_em=now() WHERE id=$1")
            .bind(id)
            .execute(&self.pool)
            .await
            .map_err(map_db_err)?;
        Ok(())
    }

    async fn gravar_resposta_hospede(
        &self,
        id: i64,
        r: &RespostaAvaliacao,
    ) -> Result<(), DomainError> {
        let n = sqlx::query(
            "UPDATE avaliacao SET
                nota_geral=$2, nota_limpeza=$3, nota_atendimento=$4,
                nota_custo=$5, nota_localizacao=$6, nps=$7, comentario=$8,
                status='respondida'
             WHERE id=$1 AND status='pendente'",
        )
        .bind(id)
        .bind(r.nota_geral)
        .bind(r.nota_limpeza)
        .bind(r.nota_atendimento)
        .bind(r.nota_custo)
        .bind(r.nota_localizacao)
        .bind(r.nps)
        .bind(&r.comentario)
        .execute(&self.pool)
        .await
        .map_err(map_db_err)?
        .rows_affected();
        if n == 0 {
            return Err(DomainError::RegraNegocio(
                "avaliação já respondida ou expirada".into(),
            ));
        }
        Ok(())
    }

    async fn responder(
        &self,
        id: i64,
        resposta: &str,
        idfuncionario: i64,
    ) -> Result<(), DomainError> {
        sqlx::query(
            "UPDATE avaliacao SET resposta=$2, respondida_por=$3, respondida_em=now()
             WHERE id=$1",
        )
        .bind(id)
        .bind(resposta)
        .bind(idfuncionario)
        .execute(&self.pool)
        .await
        .map_err(map_db_err)?;
        Ok(())
    }

    async fn listar(
        &self,
        status: Option<StatusAvaliacao>,
        limite: i64,
    ) -> Result<Vec<Avaliacao>, DomainError> {
        if let Some(st) = status {
            sqlx::query_as::<_, Avaliacao>(
                "SELECT * FROM avaliacao WHERE status=$1 ORDER BY id DESC LIMIT $2",
            )
            .bind(st)
            .bind(limite)
            .fetch_all(&self.pool)
            .await
            .map_err(map_db_err)
        } else {
            sqlx::query_as::<_, Avaliacao>("SELECT * FROM avaliacao ORDER BY id DESC LIMIT $1")
                .bind(limite)
                .fetch_all(&self.pool)
                .await
                .map_err(map_db_err)
        }
    }

    async fn pendentes_lembrete(&self, ate: DateTime<Utc>) -> Result<Vec<Avaliacao>, DomainError> {
        sqlx::query_as::<_, Avaliacao>(
            "SELECT * FROM avaliacao
             WHERE status='pendente' AND enviado_em IS NOT NULL
               AND lembrete_em IS NULL AND enviado_em <= $1",
        )
        .bind(ate)
        .fetch_all(&self.pool)
        .await
        .map_err(map_db_err)
    }

    async fn pendentes_expirar(&self, ate: DateTime<Utc>) -> Result<Vec<Avaliacao>, DomainError> {
        sqlx::query_as::<_, Avaliacao>(
            "SELECT * FROM avaliacao
             WHERE status='pendente' AND criado_em <= $1",
        )
        .bind(ate)
        .fetch_all(&self.pool)
        .await
        .map_err(map_db_err)
    }

    async fn expirar(&self, id: i64) -> Result<(), DomainError> {
        sqlx::query("UPDATE avaliacao SET status='expirada' WHERE id=$1 AND status='pendente'")
            .bind(id)
            .execute(&self.pool)
            .await
            .map_err(map_db_err)?;
        Ok(())
    }
}

// ---------------------------------------------------------------------------
// fidelidade
// ---------------------------------------------------------------------------

pub struct PgFidelidadeRepository {
    pool: PgPool,
}

impl PgFidelidadeRepository {
    pub fn new(pool: PgPool) -> Self {
        Self { pool }
    }
}

#[async_trait]
impl FidelidadeRepository for PgFidelidadeRepository {
    async fn niveis(&self) -> Result<Vec<NivelFidelidade>, DomainError> {
        sqlx::query_as::<_, NivelFidelidade>("SELECT * FROM fidelidade_nivel ORDER BY ordem")
            .fetch_all(&self.pool)
            .await
            .map_err(map_db_err)
    }

    async fn gravar_nivel(&self, n: &NivelFidelidade) -> Result<i64, DomainError> {
        sqlx::query_scalar(
            "INSERT INTO fidelidade_nivel (nome, min_diarias, desconto_pct, beneficios, ordem, ativo)
             VALUES ($1,$2,$3,$4,$5,$6)
             ON CONFLICT (nome) DO UPDATE SET
                 min_diarias=EXCLUDED.min_diarias,
                 desconto_pct=EXCLUDED.desconto_pct,
                 beneficios=EXCLUDED.beneficios,
                 ordem=EXCLUDED.ordem,
                 ativo=EXCLUDED.ativo
             RETURNING id",
        )
        .bind(&n.nome)
        .bind(n.min_diarias)
        .bind(n.desconto_pct)
        .bind(&n.beneficios)
        .bind(n.ordem)
        .bind(n.ativo)
        .fetch_one(&self.pool)
        .await
        .map_err(map_db_err)
    }

    async fn remover_nivel(&self, id: i64) -> Result<(), DomainError> {
        sqlx::query("UPDATE fidelidade_nivel SET ativo=false WHERE id=$1")
            .bind(id)
            .execute(&self.pool)
            .await
            .map_err(map_db_err)?;
        Ok(())
    }

    async fn do_cliente(&self, idcliente: i64) -> Result<Option<FidelidadeCliente>, DomainError> {
        sqlx::query_as::<_, FidelidadeCliente>(
            "SELECT cf.idcliente, cf.diarias, cf.gasto_total, cf.idnivel, n.nome AS nivel_nome
             FROM cliente_fidelidade cf
             LEFT JOIN fidelidade_nivel n ON n.id = cf.idnivel
             WHERE cf.idcliente=$1",
        )
        .bind(idcliente)
        .fetch_optional(&self.pool)
        .await
        .map_err(map_db_err)
    }

    async fn recomputar(&self, idcliente: i64) -> Result<(), DomainError> {
        // Uma passada: diárias + gasto vêm das reservas/consumo reais;
        // nível = maior min_diarias atingido.
        sqlx::query(
            "INSERT INTO cliente_fidelidade (idcliente, diarias, gasto_total, idnivel)
             SELECT c.id,
                    COALESCE(SUM(r.saidaprevista - r.entradaprevista), 0)::int,
                    COALESCE((
                        SELECT SUM(ci.total_centavos) FROM (
                            SELECT (co.preco * co.qtd * 100)::bigint AS total_centavos
                            FROM consumo co
                            JOIN reserva r2 ON r2.id = co.idreserva
                            WHERE r2.idcliente = c.id AND co.status = 'concluido'
                        ) ci), 0),
                    (SELECT n.id FROM fidelidade_nivel n
                      WHERE n.ativo
                        AND n.min_diarias <= COALESCE(SUM(r.saidaprevista - r.entradaprevista),0)
                      ORDER BY n.min_diarias DESC LIMIT 1)
             FROM cliente c
             LEFT JOIN reserva r ON r.idcliente = c.id
                AND r.status IN ('i','f')
             WHERE c.id = $1
             GROUP BY c.id
             ON CONFLICT (idcliente) DO UPDATE SET
                 diarias = EXCLUDED.diarias,
                 gasto_total = EXCLUDED.gasto_total,
                 idnivel = EXCLUDED.idnivel,
                 atualizado_em = now()",
        )
        .bind(idcliente)
        .execute(&self.pool)
        .await
        .map_err(map_db_err)?;
        Ok(())
    }

    async fn kpis_cliente(&self, idcliente: i64) -> Result<serde_json::Value, DomainError> {
        sqlx::query_scalar::<_, serde_json::Value>(
            "SELECT jsonb_build_object(
                 'estadias', COUNT(*) FILTER (WHERE r.status IN ('i','f')),
                 'diarias',  COALESCE(SUM(r.saidaprevista - r.entradaprevista)
                              FILTER (WHERE r.status IN ('i','f')),0),
                 'ltv_centavos', COALESCE(SUM(r.valordiaria
                              * (r.saidaprevista - r.entradaprevista) * 100)::bigint
                              FILTER (WHERE r.status IN ('i','f')),0),
                 'ticket_medio_centavos', COALESCE(AVG(r.valordiaria
                              * (r.saidaprevista - r.entradaprevista) * 100)::bigint
                              FILTER (WHERE r.status IN ('i','f')),0),
                 'ultima_estadia', MAX(r.saidaprevista)
                              FILTER (WHERE r.status IN ('i','f'))
             ) FROM reserva r WHERE r.idcliente=$1",
        )
        .bind(idcliente)
        .fetch_one(&self.pool)
        .await
        .map_err(map_db_err)
    }
}

// ---------------------------------------------------------------------------
// respostas rápidas — catálogo '/atalho' dos campos de resposta
// ---------------------------------------------------------------------------

pub struct PgRespostaRapidaRepository {
    pool: PgPool,
}

impl PgRespostaRapidaRepository {
    pub fn new(pool: PgPool) -> Self {
        Self { pool }
    }
}

#[async_trait]
impl RespostaRapidaRepository for PgRespostaRapidaRepository {
    async fn listar(&self) -> Result<Vec<RespostaRapida>, DomainError> {
        sqlx::query_as::<_, RespostaRapida>(
            "SELECT id, atalho, titulo, texto, ordem, ativo
             FROM comunicacao_resposta_rapida ORDER BY ordem, atalho",
        )
        .fetch_all(&self.pool)
        .await
        .map_err(map_db_err)
    }

    async fn gravar(&self, r: &RespostaRapida) -> Result<i64, DomainError> {
        sqlx::query_scalar(
            "INSERT INTO comunicacao_resposta_rapida (atalho, titulo, texto, ordem, ativo)
             VALUES ($1,$2,$3,$4,$5)
             ON CONFLICT (atalho) DO UPDATE SET
                 titulo = EXCLUDED.titulo,
                 texto  = EXCLUDED.texto,
                 ordem  = EXCLUDED.ordem,
                 ativo  = EXCLUDED.ativo
             RETURNING id",
        )
        .bind(&r.atalho)
        .bind(&r.titulo)
        .bind(&r.texto)
        .bind(r.ordem)
        .bind(r.ativo)
        .fetch_one(&self.pool)
        .await
        .map_err(map_db_err)
    }

    async fn remover(&self, id: i64) -> Result<(), DomainError> {
        sqlx::query("DELETE FROM comunicacao_resposta_rapida WHERE id=$1")
            .bind(id)
            .execute(&self.pool)
            .await
            .map_err(map_db_err)?;
        Ok(())
    }
}

pub struct PgAutomacaoRepository {
    pool: PgPool,
}

impl PgAutomacaoRepository {
    pub fn new(pool: PgPool) -> Self {
        Self { pool }
    }
}

const AUTO_COLS: &str = "r.id AS idreserva, r.idcliente, c.nome AS cliente_nome,
     c.email AS cliente_email, c.telefone AS cliente_telefone,
     r.entradaprevista, r.saidaprevista,
     a.nome AS acomodacao_nome, r.token_publico, r.fnrh_documento_key,
     coalesce((SELECT fnrh_assinatura FROM estabelecimento ORDER BY id LIMIT 1), false) AS fnrh_assinatura,
     coalesce(c.whatsapp_optin, false) AS whatsapp_optin";

const AUTO_FROM: &str = "FROM reserva r
     JOIN cliente c ON c.id = r.idcliente
     LEFT JOIN acomodacao a ON a.id = r.idacomodacao";

#[async_trait]
impl AutomacaoRepository for PgAutomacaoRepository {
    async fn checkins_sem_fnrh(
        &self,
        data: chrono::NaiveDate,
    ) -> Result<Vec<ReservaAuto>, DomainError> {
        sqlx::query_as::<_, ReservaAuto>(&format!(
            "SELECT {AUTO_COLS} {AUTO_FROM}
             WHERE r.entradaprevista = $1
               AND r.status IN ('p','i')
               AND r.fnrh_preenchida_em IS NULL"
        ))
        .bind(data)
        .fetch_all(&self.pool)
        .await
        .map_err(map_db_err)
    }

    async fn checkouts_do_dia(
        &self,
        data: chrono::NaiveDate,
    ) -> Result<Vec<ReservaAuto>, DomainError> {
        sqlx::query_as::<_, ReservaAuto>(&format!(
            "SELECT {AUTO_COLS} {AUTO_FROM}
             WHERE r.saidaprevista = $1 AND r.status = 'i'"
        ))
        .bind(data)
        .fetch_all(&self.pool)
        .await
        .map_err(map_db_err)
    }

    async fn finalizadas_sem_avaliacao(
        &self,
        desde: DateTime<Utc>,
    ) -> Result<Vec<ReservaAuto>, DomainError> {
        sqlx::query_as::<_, ReservaAuto>(&format!(
            "SELECT {AUTO_COLS} {AUTO_FROM}
             WHERE r.status = 'f' AND r.atualizado_em >= $1
               AND NOT EXISTS (SELECT 1 FROM avaliacao av WHERE av.idreserva = r.id)"
        ))
        .bind(desde)
        .fetch_all(&self.pool)
        .await
        .map_err(map_db_err)
    }

    async fn existe_envio(
        &self,
        idreserva: i64,
        template: &str,
        canal: CanalEnvio,
    ) -> Result<bool, DomainError> {
        sqlx::query_scalar::<_, bool>(
            "SELECT EXISTS(SELECT 1 FROM fila_envio
             WHERE idreserva=$1 AND template=$2 AND canal=$3
               AND status != 'cancelado')",
        )
        .bind(idreserva)
        .bind(template)
        .bind(canal)
        .fetch_one(&self.pool)
        .await
        .map_err(map_db_err)
    }

    async fn reserva_por_id(&self, idreserva: i64) -> Result<Option<ReservaAuto>, DomainError> {
        sqlx::query_as::<_, ReservaAuto>(&format!("SELECT {AUTO_COLS} {AUTO_FROM} WHERE r.id = $1"))
            .bind(idreserva)
            .fetch_optional(&self.pool)
            .await
            .map_err(map_db_err)
    }

    async fn reserva_pos_reserva(
        &self,
        idreserva: i64,
    ) -> Result<Option<ReservaPosReserva>, DomainError> {
        sqlx::query_as::<_, ReservaPosReserva>(
            "SELECT r.id AS idreserva, r.idcliente,
                    c.nome AS cliente_nome, c.email AS cliente_email,
                    c.telefone AS cliente_telefone,
                    COALESCE(c.whatsapp_optin, false) AS whatsapp_optin,
                    a.nome AS acomodacao_nome, r.quantidade_hospedes,
                    r.entradaprevista, r.saidaprevista, r.status,
                    (r.valordiaria * (r.saidaprevista - r.entradaprevista)) AS valor_total,
                    r.token_publico, r.expira_em,
                    -- online 'pago' + recebimentos manuais (Pix direto etc.) —
                    -- mesma união de centavos_pagos do checkout público
                    (COALESCE(SUM(p.valor_centavos)
                             FILTER (WHERE p.status = 'pago'), 0)
                   + (SELECT COALESCE(SUM(b.valor * 100), 0)::bigint
                      FROM baixa_lancamento b JOIN lancamento l ON l.id = b.idlancamento
                      WHERE l.idreserva = r.id AND l.tipo = 'receber' AND l.status <> 'cancelado'
                        AND (l.documento IS NULL OR l.documento NOT LIKE 'pagamento-%')))::bigint AS pago_centavos,
                    COALESCE(SUM(p.valor_centavos)
                             FILTER (WHERE p.status = 'pendente'), 0)::bigint AS pendente_centavos
             FROM reserva r
             JOIN cliente c ON c.id = r.idcliente
             LEFT JOIN acomodacao a ON a.id = r.idacomodacao
             LEFT JOIN pagamento p ON p.idreserva = r.id
             WHERE r.id = $1
             GROUP BY r.id, c.id, a.nome",
        )
        .bind(idreserva)
        .fetch_optional(&self.pool)
        .await
        .map_err(map_db_err)
    }

    async fn reserva_publica_por_token(
        &self,
        token: uuid::Uuid,
    ) -> Result<Option<ReservaAuto>, DomainError> {
        sqlx::query_as::<_, ReservaAuto>(&format!(
            "SELECT {AUTO_COLS} {AUTO_FROM} WHERE r.token_publico = $1"
        ))
        .bind(token)
        .fetch_optional(&self.pool)
        .await
        .map_err(map_db_err)
    }

    async fn voucher_por_token(
        &self,
        token: uuid::Uuid,
    ) -> Result<Option<VoucherDados>, DomainError> {
        sqlx::query_as::<_, VoucherDados>(
            "SELECT r.id AS idreserva, r.status, r.criado_em,
                    r.entradaprevista, r.saidaprevista, r.quantidade_hospedes,
                    r.valordiaria, r.early_checkin, r.late_checkout, c.nome AS cliente_nome,
                    (SELECT string_agg(
                        partes[1] || CASE WHEN cardinality(partes) > 1
                            THEN ' ' || left(partes[cardinality(partes)], 1) || '.'
                            ELSE '' END, '; ' ORDER BY ac.id)
                     FROM reserva_acompanhante ac
                     CROSS JOIN LATERAL (
                        SELECT regexp_split_to_array(
                            trim(regexp_replace(ac.nome, '[[:space:]]+', ' ', 'g')), ' '
                        ) AS partes
                     ) nomes
                     WHERE ac.idreserva = r.id AND partes[1] <> '') AS acompanhantes,
                    (SELECT string_agg(nome, ', ' ORDER BY nome) FROM forma_pagamento
                     WHERE ativo AND lower(nome) IN ('pix','dinheiro','cartão de crédito','cartão de débito','transferência','boleto')) AS meios,
                    (SELECT min(l.vencimento) FROM lancamento l
                     WHERE l.idreserva = r.id AND l.tipo = 'receber' AND l.status <> 'cancelado'
                       AND l.valor_liquidado < l.valor AND l.vencimento > l.emissao) AS vencimento,
                    a.nome AS acomodacao_nome, a.capacidade AS acomodacao_capacidade,
                    COALESCE(NULLIF(BTRIM(q.numero), ''), a.numero::text) AS quarto_numero,
                    o.nome AS operadora_nome,
                    co.valor_estadia, co.valor_itens, co.valor_adicional,
                    co.total_desconto, co.valor_final,
                    (coalesce((SELECT sum(p.valor_centavos) FROM pagamento p
                              WHERE p.idreserva = r.id AND p.status = 'pago'), 0)
                   + (SELECT COALESCE(SUM(b.valor * 100), 0)::bigint
                      FROM baixa_lancamento b JOIN lancamento l ON l.id = b.idlancamento
                      WHERE l.idreserva = r.id AND l.tipo = 'receber' AND l.status <> 'cancelado'
                        AND (l.documento IS NULL OR l.documento NOT LIKE 'pagamento-%')))::bigint AS pago_centavos,
                    (SELECT p.metodo FROM pagamento p
                     WHERE p.idreserva = r.id AND p.metodo IS NOT NULL AND p.status = 'pago'
                     ORDER BY p.paid_em DESC NULLS LAST, p.id DESC LIMIT 1) AS metodo_pagamento,
                    COALESCE((SELECT forma.nome FROM baixa_lancamento b
                       JOIN lancamento l ON l.id=b.idlancamento
                       JOIN forma_pagamento forma ON forma.id=b.idforma_pagamento
                       WHERE l.idreserva=r.id AND l.tipo='receber' AND l.status <> 'cancelado'
                       ORDER BY b.data DESC,b.id DESC LIMIT 1), fp.nome) AS forma_pagamento_nome,
                    e.razao_social AS est_nome, e.cnpj AS est_cnpj, e.email AS est_email,
                    e.telefone AS est_telefone, e.celular AS est_celular, e.site AS est_site,
                    e.horario_checkin AS est_horario_checkin,
                    e.horario_checkout AS est_horario_checkout,
                    e.horario_cafe AS est_horario_cafe,
                    e.info_servicos AS est_info_servicos,
                    e.politica_cancelamento AS est_politica_cancelamento,
                    en.logradouro AS end_logradouro, en.numero AS end_numero,
                    en.complemento AS end_complemento, en.bairro AS end_bairro,
                    en.cidade AS end_cidade, en.cep AS end_cep
             FROM reserva r
             JOIN cliente c ON c.id = r.idcliente
             LEFT JOIN acomodacao a ON a.id = r.idacomodacao
             LEFT JOIN quarto q ON q.id = r.idquarto
             LEFT JOIN operadora o ON o.id = r.idoperadora
             LEFT JOIN consumo co ON co.idreserva = r.id
             LEFT JOIN forma_pagamento fp ON fp.id = co.idforma_pagamento
             CROSS JOIN estabelecimento e
             LEFT JOIN endereco_estabelecimento en ON en.idestabelecimento = e.id
             WHERE r.token_publico = $1",
        )
        .bind(token)
        .fetch_optional(&self.pool)
        .await
        .map_err(map_db_err)
    }

    async fn gravar_documento_pre_ficha(
        &self,
        idreserva: i64,
        caminho: &str,
    ) -> Result<(), DomainError> {
        sqlx::query("UPDATE reserva SET fnrh_documento_key=$2 WHERE id=$1")
            .bind(idreserva)
            .bind(caminho)
            .execute(&self.pool)
            .await
            .map_err(map_db_err)?;
        Ok(())
    }

    async fn documento_pre_ficha(&self, idreserva: i64) -> Result<Option<String>, DomainError> {
        sqlx::query_scalar("SELECT fnrh_documento_key FROM reserva WHERE id=$1")
            .bind(idreserva)
            .fetch_optional(&self.pool)
            .await
            .map(std::option::Option::flatten)
            .map_err(map_db_err)
    }

    async fn gravar_pre_ficha(
        &self,
        idreserva: i64,
        dados: &serde_json::Value,
    ) -> Result<(), DomainError> {
        let n = sqlx::query(
            "UPDATE reserva SET fnrh_hospede=$2, fnrh_preenchida_em=now()
             WHERE id=$1 AND fnrh_preenchida_em IS NULL",
        )
        .bind(idreserva)
        .bind(dados)
        .execute(&self.pool)
        .await
        .map_err(map_db_err)?
        .rows_affected();
        if n == 0 {
            return Err(DomainError::regra("pré-ficha já preenchida"));
        }
        Ok(())
    }

    async fn reserva_por_telefone(&self, finais: &str) -> Result<Option<ReservaAuto>, DomainError> {
        // Identidade por dígitos completos — sufixo de 8 pode colidir
        // entre pessoas de DDDs diferentes e não deve liberar dados.
        // Cobre cadastro com e sem DDI 55.
        sqlx::query_as::<_, ReservaAuto>(&format!(
            "SELECT {AUTO_COLS} {AUTO_FROM}
             WHERE r.status IN ('p','i')
               AND regexp_replace(coalesce(c.telefone, ''), '\\\\D', '', 'g') IN (
                     $1,
                     CASE WHEN $1 LIKE '55%' AND length($1) IN (12,13)
                          THEN substring($1 from 3) ELSE '' END,
                     CASE WHEN length($1) IN (10,11)
                          THEN '55' || $1 ELSE '' END
                   )
             ORDER BY CASE WHEN r.status = 'i' THEN 0 ELSE 1 END,
                      abs(r.entradaprevista - CURRENT_DATE)
             LIMIT 1"
        ))
        .bind(finais)
        .fetch_optional(&self.pool)
        .await
        .map_err(map_db_err)
    }

    async fn wa_menu_obter(&self, telefone: &str) -> Result<Option<WaMenu>, DomainError> {
        sqlx::query_as::<_, WaMenu>(
            "SELECT telefone, estado, ultimo_wamid FROM wa_menu WHERE telefone = $1",
        )
        .bind(telefone)
        .fetch_optional(&self.pool)
        .await
        .map_err(map_db_err)
    }

    async fn wa_menu_marcar(
        &self,
        telefone: &str,
        estado: &str,
        wamid: Option<&str>,
    ) -> Result<(), DomainError> {
        sqlx::query(
            "INSERT INTO wa_menu (telefone, estado, ultimo_wamid)
             VALUES ($1, $2, $3)
             ON CONFLICT (telefone) DO UPDATE
             SET estado = $2, ultimo_wamid = $3, atualizado_em = now()",
        )
        .bind(telefone)
        .bind(estado)
        .bind(wamid)
        .execute(&self.pool)
        .await
        .map_err(map_db_err)?;
        Ok(())
    }
}

// ---------------------------------------------------------------------------
// LGPD — opt-out, consentimento, solicitações do titular e anonimização.
// ---------------------------------------------------------------------------

pub struct PgLgpdRepository {
    pool: PgPool,
}

impl PgLgpdRepository {
    pub fn new(pool: PgPool) -> Self {
        Self { pool }
    }
}

#[async_trait]
impl LgpdRepository for PgLgpdRepository {
    async fn opt_out_telefone(
        &self,
        telefone_digitos: &str,
        canal: &str,
    ) -> Result<u64, DomainError> {
        // Opt-out por dígitos completos (com/sem DDI 55) — sufixo de 8
        // poderia descadastrar a pessoa errada.
        let r = sqlx::query(
            "UPDATE cliente SET lgpd_opt_out = true, lgpd_opt_out_em = now(),
                    lgpd_opt_out_canal = $2, atualizado_em = now()
             WHERE regexp_replace(coalesce(telefone, ''), '\\\\D', '', 'g') IN (
                     $1,
                     CASE WHEN $1 LIKE '55%' AND length($1) IN (12,13)
                          THEN substring($1 from 3) ELSE '' END,
                     CASE WHEN length($1) IN (10,11)
                          THEN '55' || $1 ELSE '' END
                   )",
        )
        .bind(telefone_digitos)
        .bind(canal)
        .execute(&self.pool)
        .await
        .map_err(map_db_err)?;
        Ok(r.rows_affected())
    }

    async fn opt_out_cliente(&self, idcliente: i64, canal: &str) -> Result<(), DomainError> {
        sqlx::query(
            "UPDATE cliente SET lgpd_opt_out = true, lgpd_opt_out_em = now(),
                    lgpd_opt_out_canal = $2, atualizado_em = now()
             WHERE id = $1",
        )
        .bind(idcliente)
        .bind(canal)
        .execute(&self.pool)
        .await
        .map_err(map_db_err)?;
        Ok(())
    }

    async fn cliente_opt_out(&self, idcliente: i64) -> Result<bool, DomainError> {
        sqlx::query_scalar::<_, bool>(
            "SELECT coalesce(lgpd_opt_out, false) FROM cliente WHERE id = $1",
        )
        .bind(idcliente)
        .fetch_one(&self.pool)
        .await
        .map_err(map_db_err)
    }

    async fn registrar_consent(&self, idcliente: i64) -> Result<(), DomainError> {
        sqlx::query(
            "UPDATE cliente SET consent_marketing = true, consent_em = now(),
                    atualizado_em = now()
             WHERE id = $1",
        )
        .bind(idcliente)
        .execute(&self.pool)
        .await
        .map_err(map_db_err)?;
        Ok(())
    }

    async fn marcar_termos(&self, idreserva: i64, ip: &str) -> Result<(), DomainError> {
        sqlx::query(
            "UPDATE reserva SET termos_aceitos_em = coalesce(termos_aceitos_em, now()),
                    termos_aceitos_ip = coalesce(termos_aceitos_ip, $2)
             WHERE id = $1",
        )
        .bind(idreserva)
        .bind(ip)
        .execute(&self.pool)
        .await
        .map_err(map_db_err)?;
        Ok(())
    }

    async fn marcar_autorizacao_menor(&self, idreserva: i64, doc: &str) -> Result<(), DomainError> {
        sqlx::query("UPDATE reserva SET autorizacao_menor = $2 WHERE id = $1")
            .bind(idreserva)
            .bind(doc)
            .execute(&self.pool)
            .await
            .map_err(map_db_err)?;
        Ok(())
    }

    async fn autorizacao_menor(&self, idreserva: i64) -> Result<Option<String>, DomainError> {
        sqlx::query_scalar::<_, Option<String>>(
            "SELECT autorizacao_menor FROM reserva WHERE id = $1",
        )
        .bind(idreserva)
        .fetch_one(&self.pool)
        .await
        .map_err(map_db_err)
    }

    async fn exportar_cliente(&self, idcliente: i64) -> Result<serde_json::Value, DomainError> {
        // Todos os dados pessoais — cliente + reservas + FNRH + avaliações.
        sqlx::query_scalar::<_, serde_json::Value>(
            "SELECT jsonb_build_object(
                'cliente', (SELECT to_jsonb(c) FROM cliente c WHERE c.id = $1),
                'reservas', (SELECT coalesce(jsonb_agg(to_jsonb(r)), '[]')
                             FROM reserva r WHERE r.idcliente = $1),
                'fnrh', (SELECT coalesce(jsonb_agg(to_jsonb(f)), '[]')
                         FROM fnrh f WHERE f.idcliente = $1),
                'avaliacoes', (SELECT coalesce(jsonb_agg(to_jsonb(a)), '[]')
                               FROM avaliacao a WHERE a.idcliente = $1),
                'solicitacoes', (SELECT coalesce(jsonb_agg(to_jsonb(s)), '[]')
                                 FROM lgpd_solicitacao s WHERE s.idcliente = $1),
                'exportado_em', now()
            )",
        )
        .bind(idcliente)
        .fetch_one(&self.pool)
        .await
        .map_err(map_db_err)
    }

    async fn anonimizar_cliente(&self, idcliente: i64) -> Result<(), DomainError> {
        // Art. 16 LGPD — trilha fiscal/FNRH (obrigação legal) é preservada;
        // o que some é a identificação pessoal do titular. cpf/data_nascimento
        // são NOT NULL → placeholders determinísticos.
        sqlx::query(
            "UPDATE cliente SET
                nome = 'Titular anonimizado', email = NULL, telefone = NULL,
                cpf = 'LGPD-' || id, data_nascimento = '1900-01-01',
                nacionalidade = NULL, naturalidade = NULL, profissao = NULL,
                logradouro = NULL, numero = NULL, complemento = NULL,
                bairro = NULL, cidade = NULL, estado = NULL, cep = NULL,
                pais = NULL, foto = NULL, preferencias = '{}',
                observacoes = NULL, anonimizado_em = now(), atualizado_em = now()
             WHERE id = $1 AND anonimizado_em IS NULL",
        )
        .bind(idcliente)
        .execute(&self.pool)
        .await
        .map_err(map_db_err)?;
        sqlx::query("DELETE FROM cliente_documento WHERE idcliente = $1")
            .bind(idcliente)
            .execute(&self.pool)
            .await
            .map_err(map_db_err)?;
        Ok(())
    }

    async fn anonimizar_vencidos(&self, anos: i32) -> Result<u64, DomainError> {
        let ids = sqlx::query_scalar::<_, i64>(
            "SELECT id FROM cliente WHERE anonimizado_em IS NULL
               AND NOT EXISTS (
                   SELECT 1 FROM reserva r
                   WHERE r.idcliente = cliente.id
                     AND r.saidaprevista > CURRENT_DATE - make_interval(years => $1))",
        )
        .bind(anos)
        .fetch_all(&self.pool)
        .await
        .map_err(map_db_err)?;
        for id in &ids {
            self.anonimizar_cliente(*id).await?;
        }
        Ok(ids.len() as u64)
    }

    async fn criar_solicitacao(
        &self,
        idcliente: Option<i64>,
        idreserva: Option<i64>,
        tipo: &str,
        detalhe: Option<&str>,
        canal: &str,
    ) -> Result<i64, DomainError> {
        sqlx::query_scalar::<_, i64>(
            "INSERT INTO lgpd_solicitacao (idcliente, idreserva, tipo, detalhe, canal)
             VALUES ($1, $2, $3, $4, $5) RETURNING id",
        )
        .bind(idcliente)
        .bind(idreserva)
        .bind(tipo)
        .bind(detalhe)
        .bind(canal)
        .fetch_one(&self.pool)
        .await
        .map_err(map_db_err)
    }

    async fn listar_solicitacoes(
        &self,
        status: Option<&str>,
    ) -> Result<Vec<LgpdSolicitacao>, DomainError> {
        sqlx::query_as::<_, LgpdSolicitacao>(
            "SELECT * FROM lgpd_solicitacao
             WHERE ($1::text IS NULL OR status = $1)
             ORDER BY criado_em DESC LIMIT 200",
        )
        .bind(status)
        .fetch_all(&self.pool)
        .await
        .map_err(map_db_err)
    }

    async fn responder_solicitacao(
        &self,
        id: i64,
        resposta: &str,
        idfuncionario: i64,
    ) -> Result<(), DomainError> {
        sqlx::query(
            "UPDATE lgpd_solicitacao SET status = 'respondida', resposta = $2,
                    respondida_em = now(), respondida_por = $3, atualizado_em = now()
             WHERE id = $1",
        )
        .bind(id)
        .bind(resposta)
        .bind(idfuncionario)
        .execute(&self.pool)
        .await
        .map_err(map_db_err)?;
        Ok(())
    }

    async fn solicitacoes_vencidas(&self, dias: i32) -> Result<Vec<LgpdSolicitacao>, DomainError> {
        sqlx::query_as::<_, LgpdSolicitacao>(
            "SELECT * FROM lgpd_solicitacao
             WHERE status = 'aberta' AND criado_em < now() - make_interval(days => $1)
             ORDER BY criado_em",
        )
        .bind(dias)
        .fetch_all(&self.pool)
        .await
        .map_err(map_db_err)
    }

    async fn criar_incidente(
        &self,
        novo: &NovoIncidente,
        criado_por: i64,
    ) -> Result<i64, DomainError> {
        sqlx::query_scalar::<_, i64>(
            "INSERT INTO lgpd_incidente
                 (descricao, tipos_dados, titulares_estimados, risco, medidas, criado_por)
             VALUES ($1, $2, $3, coalesce($4, 'medio'), $5, $6)
             RETURNING id",
        )
        .bind(novo.descricao.trim())
        .bind(novo.tipos_dados.as_deref().map(str::trim))
        .bind(novo.titulares_estimados)
        .bind(novo.risco.as_deref().map(str::trim))
        .bind(novo.medidas.as_deref().map(str::trim))
        .bind(criado_por)
        .fetch_one(&self.pool)
        .await
        .map_err(map_db_err)
    }

    async fn listar_incidentes(&self) -> Result<Vec<LgpdIncidente>, DomainError> {
        sqlx::query_as::<_, LgpdIncidente>(
            "SELECT * FROM lgpd_incidente ORDER BY criado_em DESC LIMIT 200",
        )
        .fetch_all(&self.pool)
        .await
        .map_err(map_db_err)
    }

    async fn marcar_comunicacao_incidente(
        &self,
        id: i64,
        destino: &str,
    ) -> Result<(), DomainError> {
        let col = match destino {
            "anpd" => "comunicado_anpd_em",
            "titulares" => "comunicado_titulares_em",
            _ => return Err(DomainError::validacao("destino inválido: anpd|titulares")),
        };
        sqlx::query(&format!(
            "UPDATE lgpd_incidente SET {col} = now(), atualizado_em = now() WHERE id = $1"
        ))
        .bind(id)
        .execute(&self.pool)
        .await
        .map_err(map_db_err)?;
        Ok(())
    }
}

// ---------------------------------------------------------------------------
// Inná — histórico de conversa hóspede↔IA (portal + WhatsApp)
// ---------------------------------------------------------------------------

pub struct PgInnaRepository {
    pool: PgPool,
}

impl PgInnaRepository {
    pub fn new(pool: PgPool) -> Self {
        Self { pool }
    }
}

#[async_trait]
impl InnaRepository for PgInnaRepository {
    async fn gravar_mensagem(
        &self,
        idreserva: i64,
        canal: &str,
        origem: &str,
        texto: &str,
        provider_id: Option<&str>,
    ) -> Result<Option<i64>, DomainError> {
        // ON CONFLICT no provider_id → webhook Meta reentrega a mesma
        // mensagem; devolve None e o chamador ignora (dedup inbound).
        sqlx::query_scalar::<_, i64>(
            "INSERT INTO inna_mensagem (idreserva, canal, origem, texto, provider_id)
             VALUES ($1, $2, $3, $4, $5)
             ON CONFLICT (provider_id) WHERE provider_id IS NOT NULL DO NOTHING
             RETURNING id",
        )
        .bind(idreserva)
        .bind(canal)
        .bind(origem)
        .bind(texto)
        .bind(provider_id)
        .fetch_optional(&self.pool)
        .await
        .map_err(map_db_err)
    }

    async fn historico(
        &self,
        idreserva: i64,
        limite: i64,
    ) -> Result<Vec<InnaMensagem>, DomainError> {
        sqlx::query_as::<_, InnaMensagem>(
            "SELECT id, idreserva, canal, origem, texto, criado_em
             FROM (SELECT * FROM inna_mensagem
                   WHERE idreserva = $1
                   ORDER BY criado_em DESC LIMIT $2) t
             ORDER BY t.criado_em",
        )
        .bind(idreserva)
        .bind(limite)
        .fetch_all(&self.pool)
        .await
        .map_err(map_db_err)
    }
}

// ---------------------------------------------------------------------------
// Pré-reserva via WhatsApp — máquina de estados por telefone.
// ---------------------------------------------------------------------------

pub struct PgPreReservaRepository {
    pool: PgPool,
}

impl PgPreReservaRepository {
    pub fn new(pool: PgPool) -> Self {
        Self { pool }
    }
}

#[async_trait]
impl PreReservaRepository for PgPreReservaRepository {
    async fn pre_reserva_obter(&self, telefone: &str) -> Result<Option<PreReserva>, DomainError> {
        sqlx::query_as::<_, PreReserva>(
            "SELECT telefone, etapa, dados, expira_em FROM pre_reserva
             WHERE telefone = $1 AND expira_em > now()",
        )
        .bind(telefone)
        .fetch_optional(&self.pool)
        .await
        .map_err(map_db_err)
    }

    async fn pre_reserva_salvar(
        &self,
        telefone: &str,
        etapa: &str,
        dados: &serde_json::Value,
        expira_em: DateTime<Utc>,
    ) -> Result<(), DomainError> {
        sqlx::query(
            "INSERT INTO pre_reserva (telefone, etapa, dados, expira_em)
             VALUES ($1, $2, $3, $4)
             ON CONFLICT (telefone) DO UPDATE
             SET etapa = $2, dados = $3, expira_em = $4",
        )
        .bind(telefone)
        .bind(etapa)
        .bind(dados)
        .bind(expira_em)
        .execute(&self.pool)
        .await
        .map_err(map_db_err)?;
        Ok(())
    }

    async fn pre_reserva_remover(&self, telefone: &str) -> Result<(), DomainError> {
        sqlx::query("DELETE FROM pre_reserva WHERE telefone = $1")
            .bind(telefone)
            .execute(&self.pool)
            .await
            .map_err(map_db_err)?;
        Ok(())
    }
}

// ---------------------------------------------------------------------------
// Atendimento — protocolos por setor com SLA.
// ---------------------------------------------------------------------------

const ATEND_COLS: &str = "id, protocolo, origem, setor, prioridade, status, telefone,
    idreserva, idcliente, assunto, ultima_msg, motivo, idfuncionario,
    prazo_aceite, criado_em, atribuido_em, escalado_em, resolvido_em, tags";

pub struct PgAtendimentoRepository {
    pool: PgPool,
}

impl PgAtendimentoRepository {
    pub fn new(pool: PgPool) -> Self {
        Self { pool }
    }
}

#[async_trait]
impl AtendimentoRepository for PgAtendimentoRepository {
    async fn wa_receber(
        &self,
        telefone: &str,
        wamid: &str,
        texto: &str,
        em: DateTime<Utc>,
    ) -> Result<bool, DomainError> {
        let mut tx = self.pool.begin().await.map_err(map_db_err)?;
        if sqlx::query_scalar::<_, bool>(
            "SELECT EXISTS(SELECT 1 FROM atendimento_wa_mensagem WHERE wamid=$1)",
        )
        .bind(wamid)
        .fetch_one(&mut *tx)
        .await
        .map_err(map_db_err)?
        {
            return Ok(true);
        }
        let ids = sqlx::query_scalar::<_, i64>(
            "SELECT id FROM atendimento WHERE origem='whatsapp' AND telefone=$1
             AND status IN ('aberto','escalado','em_atendimento')
             ORDER BY id LIMIT 2 FOR UPDATE",
        )
        .bind(telefone)
        .fetch_all(&mut *tx)
        .await
        .map_err(map_db_err)?;
        let [id] = ids.as_slice() else {
            // Se houver conflito, não roteia ao acaso nem deixa o bot responder.
            return Ok(!ids.is_empty());
        };
        let inserida = sqlx::query(
            "INSERT INTO atendimento_wa_mensagem(idatendimento,texto,direcao,wamid,criado_em)
             VALUES($1,$2,'entrada',$3,$4) ON CONFLICT(wamid) DO NOTHING",
        )
        .bind(id)
        .bind(texto)
        .bind(wamid)
        .bind(em)
        .execute(&mut *tx)
        .await
        .map_err(map_db_err)?;
        if inserida.rows_affected() > 0 {
            let previa: String = texto.chars().take(200).collect();
            sqlx::query("UPDATE atendimento SET ultima_msg=$2 WHERE id=$1")
                .bind(id)
                .bind(previa)
                .execute(&mut *tx)
                .await
                .map_err(map_db_err)?;
        }
        tx.commit().await.map_err(map_db_err)?;
        Ok(true)
    }

    async fn caixa(
        &self,
        ator: i64,
        filtro: &str,
        gerencial: bool,
    ) -> Result<Vec<ItemCaixaAtendimento>, DomainError> {
        sqlx::query_as::<_, ItemCaixaAtendimento>(&format!(
            "SELECT {ATEND_COLS}, CASE WHEN origem='whatsapp' THEN (
                SELECT count(*) FROM atendimento_wa_mensagem m WHERE m.idatendimento=a.id
                 AND m.direcao='entrada' AND m.id > coalesce((
                    SELECT l.ultimo_id FROM atendimento_wa_leitura l
                    WHERE l.idatendimento=a.id AND l.idfuncionario=$1),0))
               ELSE 0 END AS nao_lidas
             FROM atendimento a WHERE
                ($2='aguardando' AND status IN ('aberto','escalado'))
             OR ($2='meus' AND status='em_atendimento' AND idfuncionario=$1)
             OR ($2='outros' AND status='em_atendimento' AND idfuncionario IS DISTINCT FROM $1)
             OR ($2='resolvidos' AND status IN ('resolvido','encerrado')
                 AND ($3 OR idfuncionario=$1 OR origem<>'whatsapp'))
             ORDER BY prioridade DESC, (CASE WHEN $2='aguardando' THEN prazo_aceite END),
                 criado_em DESC, id DESC LIMIT 250"
        ))
        .bind(ator)
        .bind(filtro)
        .bind(gerencial)
        .fetch_all(&self.pool)
        .await
        .map_err(map_db_err)
    }

    async fn wa_historico(&self, id: i64) -> Result<Vec<MensagemAtendimentoWa>, DomainError> {
        sqlx::query_as::<_, MensagemAtendimentoWa>(
            "SELECT * FROM (SELECT m.id,m.texto,m.direcao,m.criado_em, f.status::text AS status
             FROM atendimento_wa_mensagem m LEFT JOIN fila_envio f ON f.id=m.idenvio
             WHERE m.idatendimento=$1 ORDER BY m.id DESC LIMIT 100) rec
             ORDER BY criado_em, id",
        )
        .bind(id)
        .fetch_all(&self.pool)
        .await
        .map_err(map_db_err)
    }

    async fn wa_ler(&self, id: i64, ator: i64, ate: i64) -> Result<(), DomainError> {
        sqlx::query(
            "INSERT INTO atendimento_wa_leitura(idatendimento,idfuncionario,ultimo_id)
             SELECT $1,$2,m.id FROM atendimento_wa_mensagem m WHERE m.idatendimento=$1 AND m.id=$3
             ON CONFLICT(idatendimento,idfuncionario) DO UPDATE SET
                 ultimo_id=greatest(atendimento_wa_leitura.ultimo_id,excluded.ultimo_id)",
        )
        .bind(id)
        .bind(ator)
        .bind(ate)
        .execute(&self.pool)
        .await
        .map_err(map_db_err)?;
        Ok(())
    }

    async fn wa_responder(
        &self,
        id: i64,
        ator: i64,
        texto: &str,
        chave: uuid::Uuid,
        phone_id: &str,
    ) -> Result<(), DomainError> {
        let mut tx = self.pool.begin().await.map_err(map_db_err)?;
        let a = sqlx::query_as::<_, Atendimento>(&format!(
            "SELECT {ATEND_COLS} FROM atendimento WHERE id=$1 FOR UPDATE"
        ))
        .bind(id)
        .fetch_optional(&mut *tx)
        .await
        .map_err(map_db_err)?
        .ok_or_else(|| DomainError::nao_encontrado("Protocolo não encontrado."))?;
        if a.origem != "whatsapp" || a.status != "em_atendimento" || a.idfuncionario != Some(ator) {
            return Err(DomainError::proibido(
                "Assuma este protocolo antes de responder.",
            ));
        }
        let telefone = a
            .telefone
            .filter(|n| (8..=15).contains(&n.len()) && n.bytes().all(|c| c.is_ascii_digit()))
            .ok_or_else(|| DomainError::regra("Protocolo sem número de WhatsApp válido."))?;
        let dedup = format!("atendimento_wa:{id}:{ator}:{chave}");
        if let Some(anterior) = sqlx::query_scalar::<_, String>(
            "SELECT payload->>'texto' FROM fila_envio WHERE dedup_key=$1",
        )
        .bind(&dedup)
        .fetch_optional(&mut *tx)
        .await
        .map_err(map_db_err)?
        {
            return if anterior == texto {
                Ok(())
            } else {
                Err(DomainError::conflito(
                    "A tentativa anterior tem um texto diferente.",
                ))
            };
        }
        let ativa: bool = sqlx::query_scalar(
            "SELECT NOT EXISTS(SELECT 1 FROM atendimento WHERE id<>$1 AND telefone=$2
             AND origem='whatsapp' AND status IN ('aberto','escalado','em_atendimento'))",
        )
        .bind(id)
        .bind(&telefone)
        .fetch_one(&mut *tx)
        .await
        .map_err(map_db_err)?;
        if !ativa {
            return Err(DomainError::conflito(
                "Há mais de um protocolo ativo para este número. Confira qual deve continuar.",
            ));
        }

        let recebido = sqlx::query_scalar::<_, Option<DateTime<Utc>>>(
            "SELECT max(criado_em) FROM atendimento_wa_mensagem WHERE idatendimento=$1 AND direcao='entrada'")
            .bind(id).fetch_one(&mut *tx).await.map_err(map_db_err)?;
        let fim = recebido
            .map(|t| t + chrono::Duration::hours(24))
            .filter(|t| *t > Utc::now())
            .ok_or_else(|| {
                DomainError::regra("Aguarde uma nova mensagem do hóspede para responder por aqui.")
            })?;
        let payload = serde_json::json!({"tipo":"texto","texto":texto,"janela_ate":fim.timestamp(),"phone_id":phone_id});
        let envio = sqlx::query_scalar::<_, i64>(
            "INSERT INTO fila_envio (canal,destino,template,payload,idreserva,idcliente,idfuncionario,provedor,dedup_key,template_versao)
             VALUES ('whatsapp',$1,'atendimento_wa_resposta',$2,$3,$4,$5,'meta',$6,1) RETURNING id")
            .bind(&telefone).bind(payload).bind(a.idreserva).bind(a.idcliente).bind(ator).bind(dedup)
            .fetch_one(&mut *tx).await.map_err(map_db_err)?;
        sqlx::query(
            "INSERT INTO atendimento_wa_mensagem(idatendimento,texto,direcao,idenvio) VALUES($1,$2,'saida',$3)")
            .bind(id).bind(texto).bind(envio).execute(&mut *tx).await.map_err(map_db_err)?;
        tx.commit().await.map_err(map_db_err)?;
        Ok(())
    }

    async fn atendimento_abrir(&self, a: &NovoAtendimento) -> Result<Atendimento, DomainError> {
        // Protocolo falável derivado do id em duas queries na mesma tx:
        // INSERT com placeholder → UPDATE 'A-NNNNNN'. Sem race (id é
        // sequencial único) e sem precisar de sequence extra.
        let mut tx = self.pool.begin().await.map_err(map_db_err)?;
        let id: i64 = sqlx::query_scalar(
            "INSERT INTO atendimento
             (protocolo, origem, setor, prioridade, status, telefone,
              idreserva, idcliente, assunto, ultima_msg, motivo, prazo_aceite)
             VALUES ('-', $1, $2, $3, 'aberto', $4, $5, $6, $7, $8, $9, $10)
             RETURNING id",
        )
        .bind(&a.origem)
        .bind(&a.setor)
        .bind(&a.prioridade)
        .bind(&a.telefone)
        .bind(a.idreserva)
        .bind(a.idcliente)
        .bind(&a.assunto)
        .bind(&a.ultima_msg)
        .bind(&a.motivo)
        .bind(a.prazo_aceite)
        .fetch_one(&mut *tx)
        .await
        .map_err(map_db_err)?;
        sqlx::query(
            "UPDATE atendimento SET protocolo = 'A-' || lpad(id::text, 6, '0') WHERE id = $1",
        )
        .bind(id)
        .execute(&mut *tx)
        .await
        .map_err(map_db_err)?;
        tx.commit().await.map_err(map_db_err)?;
        sqlx::query_as::<_, Atendimento>(&format!(
            "SELECT {ATEND_COLS} FROM atendimento WHERE id = $1"
        ))
        .bind(id)
        .fetch_one(&self.pool)
        .await
        .map_err(map_db_err)
    }

    async fn atendimento_fila(
        &self,
        status: &str,
        setor: Option<&str>,
    ) -> Result<Vec<Atendimento>, DomainError> {
        sqlx::query_as::<_, Atendimento>(&format!(
            "SELECT {ATEND_COLS} FROM atendimento
             WHERE status = $1 AND ($2::text IS NULL OR setor = $2)
             ORDER BY prioridade DESC, criado_em"
        ))
        .bind(status)
        .bind(setor)
        .fetch_all(&self.pool)
        .await
        .map_err(map_db_err)
    }

    async fn atendimento_aceitar(
        &self,
        id: i64,
        idfuncionario: i64,
    ) -> Result<Atendimento, DomainError> {
        sqlx::query_as::<_, Atendimento>(&format!(
            "UPDATE atendimento SET status = 'em_atendimento',
             idfuncionario = $2, atribuido_em = now()
             WHERE id = $1 AND status IN ('aberto','escalado')
             RETURNING {ATEND_COLS}"
        ))
        .bind(id)
        .bind(idfuncionario)
        .fetch_one(&self.pool)
        .await
        .map_err(map_db_err)
    }

    async fn atendimento_resolver(
        &self,
        id: i64,
        idfuncionario: i64,
    ) -> Result<Atendimento, DomainError> {
        sqlx::query_as::<_, Atendimento>(&format!(
            "UPDATE atendimento SET status = 'resolvido',
             idfuncionario = $2, resolvido_em = now()
             WHERE id = $1 AND status <> 'resolvido'
             RETURNING {ATEND_COLS}"
        ))
        .bind(id)
        .bind(idfuncionario)
        .fetch_one(&self.pool)
        .await
        .map_err(map_db_err)
    }

    async fn atendimento_vencidos(&self) -> Result<Vec<Atendimento>, DomainError> {
        sqlx::query_as::<_, Atendimento>(&format!(
            "SELECT {ATEND_COLS} FROM atendimento
             WHERE status = 'aberto' AND prazo_aceite < now()"
        ))
        .fetch_all(&self.pool)
        .await
        .map_err(map_db_err)
    }

    async fn atendimento_escalar(&self, id: i64) -> Result<Atendimento, DomainError> {
        sqlx::query_as::<_, Atendimento>(&format!(
            "UPDATE atendimento SET status = 'escalado', escalado_em = now()
             WHERE id = $1 AND status = 'aberto'
             RETURNING {ATEND_COLS}"
        ))
        .bind(id)
        .fetch_one(&self.pool)
        .await
        .map_err(map_db_err)
    }

    async fn atendimento_buscar(&self, id: i64) -> Result<Option<Atendimento>, DomainError> {
        sqlx::query_as::<_, Atendimento>(&format!(
            "SELECT {ATEND_COLS} FROM atendimento WHERE id = $1"
        ))
        .bind(id)
        .fetch_optional(&self.pool)
        .await
        .map_err(map_db_err)
    }

    /// Transferência volta à fila do novo setor — responsável zerado,
    /// status 'aberto' e SLA de aceite renovado.
    async fn atendimento_transferir(
        &self,
        id: i64,
        setor: &str,
        prazo_aceite: chrono::DateTime<chrono::Utc>,
    ) -> Result<Atendimento, DomainError> {
        sqlx::query_as::<_, Atendimento>(&format!(
            "UPDATE atendimento SET setor = $2, status = 'aberto',
             idfuncionario = NULL, atribuido_em = NULL, prazo_aceite = $3
             WHERE id = $1 AND status <> 'resolvido'
             RETURNING {ATEND_COLS}"
        ))
        .bind(id)
        .bind(setor)
        .bind(prazo_aceite)
        .fetch_one(&self.pool)
        .await
        .map_err(map_db_err)
    }

    async fn atendimento_anotar(
        &self,
        idatendimento: i64,
        idfuncionario: i64,
        texto: &str,
    ) -> Result<AtendimentoNota, DomainError> {
        sqlx::query_as::<_, AtendimentoNota>(
            "INSERT INTO atendimento_nota (idatendimento, idfuncionario, texto)
             VALUES ($1, $2, $3)
             RETURNING id, idatendimento, idfuncionario, texto, criado_em,
                       (SELECT nome FROM funcionario WHERE id = $2) AS funcionario_nome",
        )
        .bind(idatendimento)
        .bind(idfuncionario)
        .bind(texto)
        .fetch_one(&self.pool)
        .await
        .map_err(map_db_err)
    }

    async fn atendimento_notas(
        &self,
        idatendimento: i64,
    ) -> Result<Vec<AtendimentoNota>, DomainError> {
        sqlx::query_as::<_, AtendimentoNota>(
            "SELECT n.id, n.idatendimento, n.idfuncionario, n.texto, n.criado_em,
                    f.nome AS funcionario_nome
             FROM atendimento_nota n
             LEFT JOIN funcionario f ON f.id = n.idfuncionario
             WHERE n.idatendimento = $1
             ORDER BY n.criado_em",
        )
        .bind(idatendimento)
        .fetch_all(&self.pool)
        .await
        .map_err(map_db_err)
    }

    async fn atendimento_tags(&self, id: i64, tags: &[String]) -> Result<Atendimento, DomainError> {
        sqlx::query_as::<_, Atendimento>(&format!(
            "UPDATE atendimento SET tags = $2
             WHERE id = $1
             RETURNING {ATEND_COLS}"
        ))
        .bind(id)
        .bind(tags)
        .fetch_one(&self.pool)
        .await
        .map_err(map_db_err)
    }

    async fn atendimento_relatorio(
        &self,
        inicio: chrono::DateTime<chrono::Utc>,
        fim: chrono::DateTime<chrono::Utc>,
    ) -> Result<AtendimentoRelatorio, DomainError> {
        let (total, atribuidos, dentro_sla, escalados, t_aceite, t_resolucao) =
            sqlx::query_as::<_, (i64, i64, i64, i64, Option<f64>, Option<f64>)>(
                "SELECT count(*),
                    count(*) FILTER (WHERE atribuido_em IS NOT NULL),
                    count(*) FILTER (WHERE atribuido_em IS NOT NULL
                                     AND atribuido_em <= prazo_aceite),
                    count(*) FILTER (WHERE status = 'escalado'),
                    avg(extract(epoch FROM atribuido_em - criado_em) / 60)::float8,
                    avg(extract(epoch FROM resolvido_em - criado_em) / 60)::float8
             FROM atendimento
             WHERE criado_em >= $1 AND criado_em < $2",
            )
            .bind(inicio)
            .bind(fim)
            .fetch_one(&self.pool)
            .await
            .map_err(map_db_err)?;

        let por_setor = Self::volume(&self.pool, "setor", inicio, fim).await?;
        let por_origem = Self::volume(&self.pool, "origem", inicio, fim).await?;
        Ok(AtendimentoRelatorio {
            total,
            atribuidos,
            dentro_sla,
            escalados,
            tempo_aceite_min: t_aceite,
            tempo_resolucao_min: t_resolucao,
            por_setor,
            por_origem,
        })
    }
}

impl PgAtendimentoRepository {
    /// `GROUP BY` genérico do relatório — coluna é do próprio schema,
    /// nunca input do usuário.
    async fn volume(
        pool: &PgPool,
        coluna: &str,
        inicio: chrono::DateTime<chrono::Utc>,
        fim: chrono::DateTime<chrono::Utc>,
    ) -> Result<Vec<VolumeRotulo>, DomainError> {
        let rows = sqlx::query_as::<_, (String, i64)>(&format!(
            "SELECT {coluna}, count(*) FROM atendimento
             WHERE criado_em >= $1 AND criado_em < $2
             GROUP BY {coluna} ORDER BY count(*) DESC"
        ))
        .bind(inicio)
        .bind(fim)
        .fetch_all(pool)
        .await
        .map_err(map_db_err)?;
        Ok(rows
            .into_iter()
            .map(|(rotulo, total)| VolumeRotulo { rotulo, total })
            .collect())
    }
}

// ---------------------------------------------------------------------------
// Inbox de eventos de comunicação — webhooks ACK só depois daqui.
// ---------------------------------------------------------------------------

pub struct PgComunicacaoEventos {
    pool: PgPool,
}

impl PgComunicacaoEventos {
    pub fn new(pool: PgPool) -> Self {
        Self { pool }
    }
}

#[async_trait]
impl ComunicacaoEventoRepository for PgComunicacaoEventos {
    async fn inbox(
        &self,
        provedor: &str,
        event_id: &str,
        tipo: &str,
        payload: &serde_json::Value,
        idintegracao: Option<i64>,
    ) -> Result<Option<i64>, DomainError> {
        // ON CONFLICT → reentrega do provedor: devolve None (dedup).
        let id = sqlx::query_scalar::<_, i64>(
            "INSERT INTO comunicacao_evento
                (provedor, event_id, tipo, payload, idintegracao)
             VALUES ($1,$2,$3,$4,$5)
             ON CONFLICT (provedor, event_id) DO NOTHING
             RETURNING id",
        )
        .bind(provedor)
        .bind(event_id)
        .bind(tipo)
        .bind(payload)
        .bind(idintegracao)
        .fetch_optional(&self.pool)
        .await
        .map_err(map_db_err)?;
        Ok(id)
    }

    async fn marcar_processado(&self, id: i64) -> Result<(), DomainError> {
        sqlx::query(
            "UPDATE comunicacao_evento SET status='processado',
             processado_em=now(), ultimo_erro=NULL WHERE id=$1",
        )
        .bind(id)
        .execute(&self.pool)
        .await
        .map_err(map_db_err)?;
        Ok(())
    }

    async fn marcar_falha(&self, id: i64, erro: &str) -> Result<(), DomainError> {
        sqlx::query(
            "UPDATE comunicacao_evento SET status='falhou',
             tentativas=tentativas+1, ultimo_erro=$2 WHERE id=$1",
        )
        .bind(id)
        .bind(erro)
        .execute(&self.pool)
        .await
        .map_err(map_db_err)?;
        Ok(())
    }

    async fn descartar(&self, id: i64) -> Result<(), DomainError> {
        sqlx::query(
            "UPDATE comunicacao_evento SET status='descartado', processado_em=now() WHERE id=$1",
        )
        .bind(id)
        .execute(&self.pool)
        .await
        .map_err(map_db_err)?;
        Ok(())
    }

    async fn pendentes(&self, limite: i64) -> Result<Vec<ComunicacaoEvento>, DomainError> {
        sqlx::query_as::<_, ComunicacaoEvento>(
            "SELECT * FROM comunicacao_evento
             WHERE status IN ('recebido','falhou') AND tentativas < 8
             ORDER BY recebido_em LIMIT $1",
        )
        .bind(limite)
        .fetch_all(&self.pool)
        .await
        .map_err(map_db_err)
    }

    async fn da_integracao(
        &self,
        idintegracao: i64,
        limite: i64,
    ) -> Result<Vec<ComunicacaoEvento>, DomainError> {
        sqlx::query_as::<_, ComunicacaoEvento>(
            "SELECT * FROM comunicacao_evento
             WHERE idintegracao = $1 ORDER BY id DESC LIMIT $2",
        )
        .bind(idintegracao)
        .bind(limite)
        .fetch_all(&self.pool)
        .await
        .map_err(map_db_err)
    }
}

// ---------------------------------------------------------------------------
// Campanhas de marketing — blast WhatsApp para hóspedes com opt-in LGPD.
// ---------------------------------------------------------------------------

pub struct PgCampanhaRepository {
    pool: PgPool,
}

impl PgCampanhaRepository {
    pub fn new(pool: PgPool) -> Self {
        Self { pool }
    }
}

#[async_trait]
impl CampanhaRepository for PgCampanhaRepository {
    async fn criar(&self, nome: &str, texto: &str, criado_por: i64) -> Result<i64, DomainError> {
        sqlx::query_scalar::<_, i64>(
            "INSERT INTO comunicacao_campanha (nome, texto, criado_por)
             VALUES ($1, $2, $3) RETURNING id",
        )
        .bind(nome)
        .bind(texto)
        .bind(criado_por)
        .fetch_one(&self.pool)
        .await
        .map_err(map_db_err)
    }

    async fn marcar_disparada(&self, id: i64) -> Result<(), DomainError> {
        sqlx::query("UPDATE comunicacao_campanha SET disparada_em = now() WHERE id = $1")
            .bind(id)
            .execute(&self.pool)
            .await
            .map_err(map_db_err)?;
        Ok(())
    }

    async fn listar(&self) -> Result<Vec<CampanhaView>, DomainError> {
        sqlx::query_as::<_, CampanhaView>(
            "SELECT c.id, c.nome, c.texto, c.criado_em, c.disparada_em,
                    COUNT(f.id) AS destinatarios,
                    COUNT(f.id) FILTER (WHERE f.status = 'enviado') AS enviados,
                    COUNT(f.id) FILTER (WHERE f.status IN ('falhou','desconhecido','suprimido','cancelado')) AS falhas,
                    COUNT(f.id) FILTER (WHERE f.status IN ('pendente','enviando')) AS pendentes
             FROM comunicacao_campanha c
             LEFT JOIN fila_envio f
                    ON f.dedup_key LIKE 'campanha:' || c.id || ':%'
             GROUP BY c.id
             ORDER BY c.id DESC",
        )
        .fetch_all(&self.pool)
        .await
        .map_err(map_db_err)
    }

    async fn elegiveis_marketing(&self) -> Result<Vec<CampanhaDestinatario>, DomainError> {
        sqlx::query_as::<_, CampanhaDestinatario>(
            "SELECT id AS idcliente, nome, telefone FROM cliente
             WHERE consent_marketing = true
               AND coalesce(lgpd_opt_out, false) = false
               AND telefone IS NOT NULL AND btrim(telefone) <> ''
             ORDER BY id",
        )
        .fetch_all(&self.pool)
        .await
        .map_err(map_db_err)
    }
}
