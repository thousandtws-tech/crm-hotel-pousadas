//! Webhook Resend — eventos do ciclo de vida do e-mail transacional.
//!
//! Autenticidade é verificada na **rota** (api), que confere a
//! assinatura Standard Webhooks (svix) via `webhook_secret` do cofre.
//! Dedup por (provedor, event_id) na inbox durável **antes** de
//! qualquer efeito — `svix-id` é estável entre retries do provedor.
//!
//! Mapeamento `type` → marco na fila (casa por `data.email_id`):
//! - `email.delivered`          → `entregue_em`
//! - `email.opened`/`clicked`   → `lido_em`
//! - `email.bounced`/`complained`/`suppressed` → falha remota + supressão do destino
//! - `email.failed`             → 'falhou' via `marcar_falha_remota`
//! - `email.sent`/`email.delivery_delayed`/`email.scheduled` → trânsito, sem efeito
//! - demais tipos               → persistidos na inbox, sem efeito

use std::sync::Arc;

use clarituz_domain::ports::{ComunicacaoEventoRepository, FilaEnvioRepository};

use crate::error::AppResult;

pub struct ResendService {
    eventos: Arc<dyn ComunicacaoEventoRepository>,
    fila: Arc<dyn FilaEnvioRepository>,
}

impl ResendService {
    pub fn new(
        eventos: Arc<dyn ComunicacaoEventoRepository>,
        fila: Arc<dyn FilaEnvioRepository>,
    ) -> Self {
        Self { eventos, fila }
    }

    /// Inbox + processamento — chamado pela rota após a verificação
    /// de assinatura. `event_id` é o `svix-id`; `None` (sem integração
    /// cadastrada — env legado) registra na inbox sem vínculo.
    pub async fn receber(
        &self,
        event_id: &str,
        evento: &serde_json::Value,
        idintegracao: Option<i64>,
    ) -> AppResult<()> {
        let tipo = evento["type"].as_str().unwrap_or("desconhecido");
        let Some(id) = self
            .eventos
            .inbox("resend", event_id, tipo, evento, idintegracao)
            .await?
        else {
            return Ok(()); // reentrega do provedor — nada a fazer
        };
        match self.processar(evento).await {
            Ok(descartar) => {
                if descartar {
                    self.eventos.descartar(id).await?;
                } else {
                    self.eventos.marcar_processado(id).await?;
                }
            }
            Err(e) => {
                self.eventos.marcar_falha(id, &e.to_string()).await?;
                return Err(e);
            }
        }
        Ok(())
    }

    /// Reprocessa o que ficou pendente — sweeper chamado pelo worker.
    pub async fn reprocessar(&self) -> AppResult<u32> {
        let pendentes = self.eventos.pendentes(50).await?;
        let mut n = 0u32;
        for ev in pendentes {
            if ev.provedor != "resend" {
                continue;
            }
            match self.processar(&ev.payload).await {
                Ok(descartar) => {
                    if descartar {
                        self.eventos.descartar(ev.id).await?;
                    } else {
                        self.eventos.marcar_processado(ev.id).await?;
                    }
                    n += 1;
                }
                Err(e) => {
                    self.eventos.marcar_falha(ev.id, &e.to_string()).await?;
                }
            }
        }
        Ok(n)
    }

    /// Aplica o marco do evento — `Ok(true)` descarta sem efeito
    /// (evento sem `email_id` casado ou tipo fora do ciclo).
    async fn processar(&self, ev: &serde_json::Value) -> AppResult<bool> {
        let email_id = ev["data"]["email_id"].as_str().unwrap_or_default();
        let destinatario = ev["data"]["to"]
            .as_array()
            .and_then(|a| a.first())
            .and_then(|v| v.as_str())
            .or_else(|| ev["data"]["email"].as_str());
        let tipo = ev["type"].as_str().unwrap_or_default();
        let detalhe = || {
            ev["data"]["error"].as_str().map_or_else(
                || format!("resend: {tipo}"),
                |e| format!("resend: {tipo} — {e}"),
            )
        };
        match acao_do_tipo(tipo) {
            AcaoEvento::Entrega => Ok(self.fila.marcar_entrega("resend", email_id).await? == 0),
            AcaoEvento::Leitura => Ok(self.fila.marcar_lido("resend", email_id).await? == 0),
            AcaoEvento::Supressao => {
                if !email_id.is_empty() {
                    let _ = self
                        .fila
                        .marcar_falha_remota("resend", email_id, &detalhe())
                        .await?;
                }
                if let Some(dest) = destinatario {
                    self.fila.suprimir_email(dest, tipo).await?;
                }
                Ok(email_id.is_empty() && destinatario.is_none())
            }
            AcaoEvento::Falha => {
                if email_id.is_empty() {
                    return Ok(true);
                }
                Ok(self
                    .fila
                    .marcar_falha_remota("resend", email_id, &detalhe())
                    .await?
                    == 0)
            }
            // sent/delivery_delayed/scheduled — trânsito: processado
            // sem marco (a fila já sabe que foi aceito pelo provedor).
            AcaoEvento::Transito => Ok(false),
        }
    }
}

/// Classificação do `type` → ação na fila — função pura (testável).
#[derive(Debug, PartialEq, Eq)]
enum AcaoEvento {
    Entrega,
    Leitura,
    Supressao,
    Falha,
    Transito,
}

fn acao_do_tipo(tipo: &str) -> AcaoEvento {
    match tipo {
        "email.delivered" => AcaoEvento::Entrega,
        "email.opened" | "email.clicked" => AcaoEvento::Leitura,
        "email.bounced" | "email.complained" | "email.suppressed" => AcaoEvento::Supressao,
        "email.failed" => AcaoEvento::Falha,
        _ => AcaoEvento::Transito,
    }
}

#[cfg(test)]
mod tests {
    use super::{acao_do_tipo, AcaoEvento};

    #[test]
    fn tipo_mapeia_acao_da_fila() {
        assert_eq!(acao_do_tipo("email.delivered"), AcaoEvento::Entrega);
        assert_eq!(acao_do_tipo("email.opened"), AcaoEvento::Leitura);
        assert_eq!(acao_do_tipo("email.clicked"), AcaoEvento::Leitura);
        assert_eq!(acao_do_tipo("email.bounced"), AcaoEvento::Supressao);
        assert_eq!(acao_do_tipo("email.complained"), AcaoEvento::Supressao);
        assert_eq!(acao_do_tipo("email.suppressed"), AcaoEvento::Supressao);
        assert_eq!(acao_do_tipo("email.failed"), AcaoEvento::Falha);
    }

    #[test]
    fn trânsito_não_tem_acao() {
        for t in [
            "email.sent",
            "email.delivery_delayed",
            "email.scheduled",
            "domain.created",
            "",
        ] {
            assert_eq!(acao_do_tipo(t), AcaoEvento::Transito, "{t}");
        }
    }
}
