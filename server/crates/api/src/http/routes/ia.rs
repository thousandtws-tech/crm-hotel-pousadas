//! AI Integration Hub — Model Registry, geração universal, telemetria
//! de consumo e conversas do chat corporativo. Admin-only; `services.ia`
//! é `None` sem `INTEGRACOES_MASTER_KEY` — 503 explícito.

use crate::http::error::ApiError as AppError;
use crate::http::state::AppState;
use axum::extract::{Path, Query, State};
use axum::response::sse::{Event, KeepAlive, Sse};
use axum::Json;
use clarituz_application::actor::Ator;
use clarituz_application::dto::ia::{
    IaAgenteInput, IaAutomacaoInput, IaConversaNova, IaCustoInput, IaDecisaoInput,
    IaDocumentoInput, IaEvento, IaExecucaoView, IaExecutarInput, IaGerarInput,
};
use clarituz_application::services::{IaAgenteService, IaService};
use clarituz_domain::entities::ia::{
    IaAgente, IaAprovacaoView, IaAutomacao, IaConversa, IaDocumento, IaDocumentoHit, IaExecucao,
    IaGeracao, IaMensagemRow, IaModelo, IaUsoResumo,
};
use clarituz_domain::entities::integracao::ProvedorIntegracao;
use clarituz_domain::DomainError;
use serde::Deserialize;
use std::convert::Infallible;
use std::sync::Arc;
use std::time::Duration;
use tokio::sync::mpsc;
use tokio_stream::wrappers::UnboundedReceiverStream;
use tokio_stream::{Stream, StreamExt};

fn svc(s: &AppState) -> Result<&Arc<IaService>, AppError> {
    s.services
        .ia
        .as_ref()
        .ok_or_else(|| DomainError::regra("AI Integration Hub não configurado.").into())
}

fn prov(s: &str) -> Result<ProvedorIntegracao, AppError> {
    ProvedorIntegracao::parse(s)
        .ok_or_else(|| DomainError::nao_encontrado("Provedor desconhecido."))
        .map_err(Into::into)
}

#[derive(Deserialize)]
pub struct ModelosQuery {
    provedor: Option<String>,
}

/// GET /ia/modelos?provedor=openai — registry persistido.
pub async fn listar_modelos(
    State(s): State<AppState>,
    ator: Ator,
    Query(q): Query<ModelosQuery>,
) -> Result<Json<Vec<IaModelo>>, AppError> {
    let p = q.provedor.as_deref().map(prov).transpose()?;
    Ok(Json(svc(&s)?.modelos(&ator, p).await?))
}

/// POST /ia/modelos/{provedor}/sincronizar — GET /models real → registry.
pub async fn sincronizar_modelos(
    State(s): State<AppState>,
    ator: Ator,
    Path(provedor): Path<String>,
) -> Result<Json<serde_json::Value>, AppError> {
    Ok(Json(
        svc(&s)?
            .sincronizar_modelos(&ator, prov(&provedor)?)
            .await?,
    ))
}

/// PATCH /ia/modelos/{id}/custo — precificação editada pelo admin.
pub async fn definir_custo(
    State(s): State<AppState>,
    ator: Ator,
    Path(id): Path<i64>,
    Json(input): Json<IaCustoInput>,
) -> Result<StatusOk, AppError> {
    svc(&s)?
        .definir_custos(
            &ator,
            id,
            input.custo_entrada_usd_1m,
            input.custo_saida_usd_1m,
        )
        .await?;
    Ok(StatusOk)
}

/// Tipo-resent de "ok" serializado — padrão `{ ok: true }` das demais
/// rotas de mutação sem payload.
#[derive(serde::Serialize)]
pub struct StatusOk;

impl axum::response::IntoResponse for StatusOk {
    fn into_response(self) -> axum::response::Response {
        Json(serde_json::json!({"ok": true})).into_response()
    }
}

/// POST /ia/gerar — geração universal com telemetria de uso.
pub async fn gerar(
    State(s): State<AppState>,
    ator: Ator,
    Json(input): Json<IaGerarInput>,
) -> Result<Json<IaGeracao>, AppError> {
    Ok(Json(svc(&s)?.gerar(&ator, input).await?))
}

#[derive(Deserialize)]
pub struct ResumoQuery {
    dias: Option<i64>,
}

/// GET /ia/uso/resumo?dias=30 — agregado por provedor p/ painel de consumo.
pub async fn resumo_uso(
    State(s): State<AppState>,
    ator: Ator,
    Query(q): Query<ResumoQuery>,
) -> Result<Json<Vec<IaUsoResumo>>, AppError> {
    Ok(Json(
        svc(&s)?.resumo_uso(&ator, q.dias.unwrap_or(30)).await?,
    ))
}

/// GET /ia/conversas — histórico do funcionário logado.
pub async fn minhas_conversas(
    State(s): State<AppState>,
    ator: Ator,
) -> Result<Json<Vec<IaConversa>>, AppError> {
    Ok(Json(svc(&s)?.minhas_conversas(&ator).await?))
}

/// POST /ia/conversas — abre uma conversa do chat corporativo.
pub async fn nova_conversa(
    State(s): State<AppState>,
    ator: Ator,
    Json(input): Json<IaConversaNova>,
) -> Result<Json<IaConversa>, AppError> {
    Ok(Json(
        svc(&s)?
            .nova_conversa(&ator, prov(&input.provedor)?, &input.modelo, &input.titulo)
            .await?,
    ))
}

/// GET /ia/conversas/{id}/mensagens — linha do tempo da conversa.
pub async fn mensagens(
    State(s): State<AppState>,
    ator: Ator,
    Path(id): Path<i64>,
) -> Result<Json<Vec<IaMensagemRow>>, AppError> {
    Ok(Json(svc(&s)?.mensagens(&ator, id).await?))
}

// ---------------------------------------------------------------------------
// Agent Runtime — agentes, ferramentas, execuções e central de aprovações.
// ---------------------------------------------------------------------------

fn agente_svc(s: &AppState) -> Result<&Arc<IaAgenteService>, AppError> {
    s.services
        .ia_agente
        .as_ref()
        .ok_or_else(|| DomainError::regra("Agent Runtime não configurado.").into())
}

/// GET /ia/agentes — catálogo de agentes cadastrados.
pub async fn listar_agentes(
    State(s): State<AppState>,
    ator: Ator,
) -> Result<Json<Vec<IaAgente>>, AppError> {
    Ok(Json(agente_svc(&s)?.agentes(&ator).await?))
}

/// POST /ia/agentes — cria agente (nome, provedor, ferramentas, limites).
pub async fn criar_agente(
    State(s): State<AppState>,
    ator: Ator,
    Json(input): Json<IaAgenteInput>,
) -> Result<Json<serde_json::Value>, AppError> {
    let id = agente_svc(&s)?.criar_agente(&ator, input).await?;
    Ok(Json(serde_json::json!({"id": id})))
}

/// PATCH /ia/agentes/{id} — update completo (bumpa versão das instruções).
pub async fn atualizar_agente(
    State(s): State<AppState>,
    ator: Ator,
    Path(id): Path<i64>,
    Json(input): Json<IaAgenteInput>,
) -> Result<StatusOk, AppError> {
    agente_svc(&s)?.atualizar_agente(&ator, id, input).await?;
    Ok(StatusOk)
}

#[derive(Deserialize)]
pub struct AtivacaoInput {
    ativo: bool,
}

/// PATCH /ia/agentes/{id}/ativacao — kill switch do agente.
pub async fn ativar_agente(
    State(s): State<AppState>,
    ator: Ator,
    Path(id): Path<i64>,
    Json(input): Json<AtivacaoInput>,
) -> Result<StatusOk, AppError> {
    agente_svc(&s)?
        .definir_ativo(&ator, id, input.ativo)
        .await?;
    Ok(StatusOk)
}

/// GET /ia/tools — catálogo do Tool Registry (nome, risco, schema).
pub async fn listar_tools(
    State(s): State<AppState>,
    ator: Ator,
) -> Result<Json<Vec<serde_json::Value>>, AppError> {
    Ok(Json(agente_svc(&s)?.catalogo_tools(&ator).await?))
}

/// POST /ia/agentes/{id}/executar — mensagem → loop do runtime.
pub async fn executar_agente(
    State(s): State<AppState>,
    ator: Ator,
    Path(id): Path<i64>,
    Json(input): Json<IaExecutarInput>,
) -> Result<Json<IaExecucaoView>, AppError> {
    Ok(Json(agente_svc(&s)?.executar(&ator, id, input).await?))
}

#[derive(Deserialize)]
pub struct ExecucoesQuery {
    agente: Option<i64>,
    automacao: Option<i64>,
    limite: Option<i64>,
}

/// GET /ia/execucoes?agente=&automacao=&limite= — histórico de execuções.
/// POST /ia/agentes/{id}/executar_stream — mesma execução do chat, mas
/// responde `text/event-stream` com um evento JSON por etapa do loop:
/// `gerando`, `tool_inicio`, `tool_fim`, `final` (view) ou `erro`.
pub async fn executar_agente_stream(
    State(s): State<AppState>,
    ator: Ator,
    Path(id): Path<i64>,
    Json(input): Json<IaExecutarInput>,
) -> Result<Sse<impl Stream<Item = Result<Event, Infallible>>>, AppError> {
    let svc = agente_svc(&s)?.clone();
    let (tx, rx) = mpsc::unbounded_channel::<IaEvento>();
    tokio::spawn(async move {
        let _ = svc.executar_stream(&ator, id, input, tx).await;
    });
    let stream = UnboundedReceiverStream::new(rx).map(|ev: IaEvento| {
        let r = Event::default()
            .json_data(&ev)
            .unwrap_or_else(|_| Event::default().data("{}"));
        Ok::<Event, Infallible>(r)
    });
    Ok(Sse::new(stream).keep_alive(
        KeepAlive::new()
            .interval(Duration::from_secs(15))
            .text("ping"),
    ))
}

pub async fn listar_execucoes(
    State(s): State<AppState>,
    ator: Ator,
    Query(q): Query<ExecucoesQuery>,
) -> Result<Json<Vec<IaExecucao>>, AppError> {
    Ok(Json(
        agente_svc(&s)?
            .execucoes(&ator, q.agente, q.automacao, q.limite)
            .await?,
    ))
}

/// GET /ia/execucoes/{id} — execução + tool calls + aprovação pendente.
pub async fn detalhe_execucao(
    State(s): State<AppState>,
    ator: Ator,
    Path(id): Path<i64>,
) -> Result<Json<IaExecucaoView>, AppError> {
    Ok(Json(agente_svc(&s)?.execucao(&ator, id).await?))
}

/// GET /ia/aprovacoes — fila pendente da central de aprovações.
pub async fn aprovacoes_pendentes(
    State(s): State<AppState>,
    ator: Ator,
) -> Result<Json<Vec<IaAprovacaoView>>, AppError> {
    Ok(Json(agente_svc(&s)?.aprovacoes(&ator).await?))
}

/// POST /ia/aprovacoes/{id}/decidir — aprova/recusa e retoma o runtime.
pub async fn decidir_aprovacao(
    State(s): State<AppState>,
    ator: Ator,
    Path(id): Path<i64>,
    Json(input): Json<IaDecisaoInput>,
) -> Result<Json<IaExecucaoView>, AppError> {
    Ok(Json(
        agente_svc(&s)?
            .decidir(&ator, id, input.aprovar, input.motivo)
            .await?,
    ))
}

// ---------------------------------------------------------------------------
// Automation Engine — CRUD, kill switch, disparo manual. O tick periódico
// mora no worker `ia` (`workers/ia.rs`), não em rota.
// ---------------------------------------------------------------------------

/// GET /ia/automacoes — automações cadastradas (ativas e inativas).
pub async fn listar_automacoes(
    State(s): State<AppState>,
    ator: Ator,
) -> Result<Json<Vec<IaAutomacao>>, AppError> {
    Ok(Json(agente_svc(&s)?.automacoes(&ator).await?))
}

/// POST /ia/automacoes — cria automação (agente + gatilho + instrução).
pub async fn criar_automacao(
    State(s): State<AppState>,
    ator: Ator,
    Json(input): Json<IaAutomacaoInput>,
) -> Result<Json<serde_json::Value>, AppError> {
    let id = agente_svc(&s)?.criar_automacao(&ator, input).await?;
    Ok(Json(serde_json::json!({"id": id})))
}

/// PATCH /ia/automacoes/{id} — update completo (recalcula próxima).
pub async fn atualizar_automacao(
    State(s): State<AppState>,
    ator: Ator,
    Path(id): Path<i64>,
    Json(input): Json<IaAutomacaoInput>,
) -> Result<StatusOk, AppError> {
    agente_svc(&s)?
        .atualizar_automacao(&ator, id, input)
        .await?;
    Ok(StatusOk)
}

/// PATCH /ia/automacoes/{id}/ativacao — kill switch da agenda.
pub async fn ativar_automacao(
    State(s): State<AppState>,
    ator: Ator,
    Path(id): Path<i64>,
    Json(input): Json<AtivacaoInput>,
) -> Result<StatusOk, AppError> {
    agente_svc(&s)?
        .definir_ativo_automacao(&ator, id, input.ativo)
        .await?;
    Ok(StatusOk)
}

/// POST /ia/automacoes/{id}/disparar — roda agora (fora da agenda).
pub async fn disparar_automacao(
    State(s): State<AppState>,
    ator: Ator,
    Path(id): Path<i64>,
) -> Result<Json<IaExecucaoView>, AppError> {
    Ok(Json(agente_svc(&s)?.disparar_automacao(&ator, id).await?))
}

// ---------------------------------------------------------------------------
// Base de conhecimento (fase 4) — documentos indexados por FTS em português;
// a tool `conhecimento.buscar` consulta a mesma fonte no runtime.
// ---------------------------------------------------------------------------

/// GET /ia/conhecimento — documentos da base (ativos e inativos).
pub async fn listar_documentos(
    State(s): State<AppState>,
    ator: Ator,
) -> Result<Json<Vec<IaDocumento>>, AppError> {
    Ok(Json(agente_svc(&s)?.documentos(&ator).await?))
}

/// POST /ia/conhecimento — cria documento (título + conteúdo).
pub async fn criar_documento(
    State(s): State<AppState>,
    ator: Ator,
    Json(input): Json<IaDocumentoInput>,
) -> Result<Json<serde_json::Value>, AppError> {
    let id = agente_svc(&s)?.criar_documento(&ator, input).await?;
    Ok(Json(serde_json::json!({"id": id})))
}

/// PATCH /ia/conhecimento/{id} — edita título/conteúdo (reindexa FTS).
pub async fn atualizar_documento(
    State(s): State<AppState>,
    ator: Ator,
    Path(id): Path<i64>,
    Json(input): Json<IaDocumentoInput>,
) -> Result<StatusOk, AppError> {
    agente_svc(&s)?
        .atualizar_documento(&ator, id, input)
        .await?;
    Ok(StatusOk)
}

/// PATCH /ia/conhecimento/{id}/ativacao — inclui/remove da busca.
pub async fn ativar_documento(
    State(s): State<AppState>,
    ator: Ator,
    Path(id): Path<i64>,
    Json(input): Json<AtivacaoInput>,
) -> Result<StatusOk, AppError> {
    agente_svc(&s)?
        .definir_ativo_documento(&ator, id, input.ativo)
        .await?;
    Ok(StatusOk)
}

#[derive(Deserialize)]
pub struct ConhecimentoQuery {
    q: String,
}

/// GET /ia/conhecimento/buscar?q= — teste do FTS no painel.
pub async fn buscar_conhecimento(
    State(s): State<AppState>,
    ator: Ator,
    Query(q): Query<ConhecimentoQuery>,
) -> Result<Json<Vec<IaDocumentoHit>>, AppError> {
    Ok(Json(
        agente_svc(&s)?.buscar_conhecimento(&ator, &q.q).await?,
    ))
}
