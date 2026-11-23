//! Automation Engine — tick de 60s que executa as automações devidas.
//!
//! Idempotente e seguro para N réplicas: `processar_devidas` reivindica
//! cada automação atomicamente (`UPDATE ... WHERE proxima <= now()`),
//! então duas instâncias não rodam a mesma agenda ao mesmo tempo.
//! Falha individual fica no log e na `ultimo_status` — não derruba a
//! varredura nem a agenda seguinte.

use crate::http::state::AppState;

pub fn spawn(state: &AppState) {
    let Some(svc) = state.services.ia_agente.clone() else {
        return;
    };
    tokio::spawn(async move {
        let mut tick = tokio::time::interval(std::time::Duration::from_secs(60));
        tick.tick().await;
        loop {
            tick.tick().await;
            let n = svc.processar_devidas().await;
            if n > 0 {
                tracing::info!(automacoes = n, "ia: automações processadas");
            }
        }
    });
}
