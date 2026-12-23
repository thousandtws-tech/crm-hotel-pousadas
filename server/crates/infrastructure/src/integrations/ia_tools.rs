//! Tool Registry do AI Integration Hub — ferramentas internas tipadas
//! que o Agent Runtime oferece aos modelos. Cada tool encapsula um caso
//! de uso real do sistema (reservas, disponibilidade, clientes,
//! governança): o modelo só vê nome + JSON Schema; o backend valida os
//! argumentos, executa via repositório e devolve JSON.
//!
//! Nunca há SQL arbitrário, shell ou acesso irrestrito — cada ferramenta
//! é uma porta estreita e auditável sobre os serviços existentes.

use std::collections::HashMap;
use std::sync::Arc;

use async_trait::async_trait;
use chrono::{Local, NaiveDate};
use serde::Deserialize;
use serde_json::{json, Value as JsonValue};

use clarituz_domain::entities::ia::{IaRisco, IaToolSpec};
use clarituz_domain::enums::{StatusReserva, TipoTarefaGov};
use clarituz_domain::error::DomainError;
use clarituz_domain::ports::{
    ClienteRepository, FiltroCliente, FiltroReserva, GovernancaRepository,
    IaConhecimentoRepository, IaTool, IaToolCtx, IaToolRegistry, NovaTarefa, ReservaRepository,
};
use clarituz_domain::value_objects::PeriodoEstadia;
use clarituz_shared::PageParams;

fn args<T: for<'de> Deserialize<'de>>(v: &JsonValue) -> Result<T, DomainError> {
    serde_json::from_value(v.clone())
        .map_err(|e| DomainError::validacao(format!("Argumentos inválidos: {e}")))
}

fn data(s: &str) -> Result<NaiveDate, DomainError> {
    NaiveDate::parse_from_str(s.trim(), "%Y-%m-%d")
        .map_err(|_| DomainError::validacao(format!("Data '{s}' inválida — use YYYY-MM-DD.")))
}

fn status_reserva(cod: &str) -> Result<StatusReserva, DomainError> {
    serde_json::from_value(json!(cod)).map_err(|_| {
        DomainError::validacao(format!(
            "Status '{cod}' inválido — use p (pendente), i (iniciada/hospedada), \
             c (cancelada) ou f (finalizada)."
        ))
    })
}

fn status_label(s: StatusReserva) -> &'static str {
    match s {
        StatusReserva::Pendente => "pendente",
        StatusReserva::Iniciada => "hospedada",
        StatusReserva::Cancelada => "cancelada",
        StatusReserva::Finalizada => "finalizada",
    }
}

fn err_arg(e: &DomainError) -> JsonValue {
    json!({ "erro": e.to_string() })
}

// ---------------------------------------------------------------------------
// reservas.listar
// ---------------------------------------------------------------------------

pub struct ReservasListar {
    repo: Arc<dyn ReservaRepository>,
}

#[derive(Deserialize)]
struct ReservasListarArgs {
    busca: Option<String>,
    /// `p` pendente | `i` iniciada | `c` cancelada | `f` finalizada.
    status: Option<String>,
    /// Período da estadia (YYYY-MM-DD) — filtra reservas que intersectam.
    entrada: Option<String>,
    saida: Option<String>,
    limite: Option<u32>,
}

#[async_trait]
impl IaTool for ReservasListar {
    fn nome(&self) -> &'static str {
        "reservas.listar"
    }
    fn descricao(&self) -> &'static str {
        "Lista reservas do hotel com filtro opcional por texto (nome do hóspede, \
         acomodação ou nº da reserva), status e período. Retorna id, hóspede, \
         acomodação, datas da estadia, status e valores."
    }
    fn schema(&self) -> JsonValue {
        json!({
            "type": "object",
            "properties": {
                "busca":  {"type": "string", "description": "Texto livre — nome/CPF do hóspede, acomodação ou nº da reserva"},
                "status": {"type": "string", "enum": ["p","i","c","f"],
                           "description": "p=pendente, i=hospedada, c=cancelada, f=finalizada"},
                "entrada": {"type": "string", "description": "YYYY-MM-DD — início do período filtrado"},
                "saida":   {"type": "string", "description": "YYYY-MM-DD — fim do período filtrado"},
                "limite":  {"type": "integer", "minimum": 1, "maximum": 25, "default": 10}
            }
        })
    }
    fn risco(&self) -> IaRisco {
        IaRisco::ReadOnly
    }

    async fn executar(
        &self,
        args_v: &JsonValue,
        _ctx: &IaToolCtx,
    ) -> Result<JsonValue, DomainError> {
        let a: ReservasListarArgs = args(args_v)?;
        let periodo = match (&a.entrada, &a.saida) {
            (Some(e), Some(s)) => Some(PeriodoEstadia::new(data(e)?, data(s)?)?),
            _ => None,
        };
        let status = a.status.as_deref().map(status_reserva).transpose()?;
        let limite = a.limite.unwrap_or(10).clamp(1, 25);
        let filtro = FiltroReserva {
            periodo,
            status,
            idacomodacao: None,
            idcliente: None,
            busca: a.busca.filter(|b| !b.trim().is_empty()),
            saida_em: None,
            saida_ate: None,
            agrupar_estadia: false,
        };
        let page = self
            .repo
            .listar(
                &filtro,
                PageParams {
                    page: 1,
                    per_page: limite,
                },
            )
            .await?;
        Ok(json!({
            "total": page.total,
            "itens": page.items.iter().map(|r| json!({
                "idreserva": r.id,
                "hospede": r.cliente_nome,
                "acomodacao": format!("{} {}", r.acomodacao_nome, r.acomodacao_numero),
                "hospedes": r.quantidade_hospedes,
                "entrada": r.entradaprevista,
                "saida": r.saidaprevista,
                "status": status_label(r.status),
                "diaria": r.valordiaria,
                "valor_estadia": r.valor_estadia,
                "fnrh_preenchida": r.fnrh_preenchida_em.is_some(),
            })).collect::<Vec<_>>(),
        }))
    }
}

// ---------------------------------------------------------------------------
// reservas.detalhar
// ---------------------------------------------------------------------------

pub struct ReservasDetalhar {
    repo: Arc<dyn ReservaRepository>,
}

#[derive(Deserialize)]
struct IdArgs {
    idreserva: i64,
}

#[async_trait]
impl IaTool for ReservasDetalhar {
    fn nome(&self) -> &'static str {
        "reservas.detalhar"
    }
    fn descricao(&self) -> &'static str {
        "Detalhe completo de uma reserva: hóspede, contato, acomodação, datas, \
         check-in/check-out realizados, observações e valores."
    }
    fn schema(&self) -> JsonValue {
        json!({
            "type": "object",
            "properties": {
                "idreserva": {"type": "integer", "description": "id da reserva (de reservas.listar)"}
            },
            "required": ["idreserva"]
        })
    }
    fn risco(&self) -> IaRisco {
        IaRisco::ReadOnly
    }

    async fn executar(
        &self,
        args_v: &JsonValue,
        _ctx: &IaToolCtx,
    ) -> Result<JsonValue, DomainError> {
        let a: IdArgs = args(args_v)?;
        let Some(r) = self.repo.buscar_detalhe(a.idreserva).await? else {
            return Ok(err_arg(&DomainError::validacao(format!(
                "Reserva {} não encontrada.",
                a.idreserva
            ))));
        };
        Ok(json!({
            "idreserva": r.id,
            "status": status_label(r.status),
            "hospede": {
                "id": r.idcliente, "nome": r.cliente_nome,
                "email": r.cliente_email, "telefone": r.cliente_telefone,
            },
            "acomodacao": {
                "id": r.idacomodacao, "nome": r.acomodacao_nome,
                "numero": r.acomodacao_numero, "valor_base": r.acomodacao_valor,
                "quarto": r.quarto_numero,
            },
            "hospedes": r.quantidade_hospedes,
            "entrada_prevista": r.entradaprevista,
            "saida_prevista": r.saidaprevista,
            "checkin_em": r.checkin_em,
            "checkout_em": r.checkout_em,
            "diaria": r.valordiaria,
            "observacoes": r.obs,
            "criado_em": r.criado_em,
        }))
    }
}

// ---------------------------------------------------------------------------
// disponibilidade.consultar
// ---------------------------------------------------------------------------

pub struct DisponibilidadeConsultar {
    repo: Arc<dyn ReservaRepository>,
}

#[derive(Deserialize)]
struct DisponibilidadeArgs {
    entrada: String,
    saida: String,
    hospedes: Option<i32>,
}

#[async_trait]
impl IaTool for DisponibilidadeConsultar {
    fn nome(&self) -> &'static str {
        "disponibilidade.consultar"
    }
    fn descricao(&self) -> &'static str {
        "Consulta acomodações livres num período (mesma regra da recepção/site). \
         Retorna unidades disponíveis com capacidade e valor da diária \
         reprecificado pela ocupação informada."
    }
    fn schema(&self) -> JsonValue {
        json!({
            "type": "object",
            "properties": {
                "entrada":  {"type": "string", "description": "YYYY-MM-DD — check-in pretendido"},
                "saida":    {"type": "string", "description": "YYYY-MM-DD — check-out pretendido"},
                "hospedes": {"type": "integer", "minimum": 1, "description": "nº de hóspedes — reprecifica a diária pela ocupação"}
            },
            "required": ["entrada", "saida"]
        })
    }
    fn risco(&self) -> IaRisco {
        IaRisco::ReadOnly
    }

    async fn executar(
        &self,
        args_v: &JsonValue,
        _ctx: &IaToolCtx,
    ) -> Result<JsonValue, DomainError> {
        let a: DisponibilidadeArgs = args(args_v)?;
        let periodo = PeriodoEstadia::new(data(&a.entrada)?, data(&a.saida)?)?;
        let livres = self
            .repo
            .disponibilidade(periodo, a.hospedes, None, None)
            .await?;
        Ok(json!({
            "periodo": { "entrada": periodo.entrada, "saida": periodo.saida },
            "disponiveis": livres.iter().map(|u| json!({
                "idacomodacao": u.id,
                "acomodacao": format!("{} {}", u.nome, u.numero),
                "capacidade": u.capacidade,
                "diaria": u.valor,
                "idtipo_acomodacao": u.idtipo_acomodacao,
            })).collect::<Vec<_>>(),
            "total": livres.len(),
        }))
    }
}

// ---------------------------------------------------------------------------
// clientes.buscar — LGPD: devolve o mínimo necessário (sem CPF/ficha).
// ---------------------------------------------------------------------------

pub struct ClientesBuscar {
    repo: Arc<dyn ClienteRepository>,
}

#[derive(Deserialize)]
struct ClientesBuscarArgs {
    busca: String,
    limite: Option<u32>,
}

#[async_trait]
impl IaTool for ClientesBuscar {
    fn nome(&self) -> &'static str {
        "clientes.buscar"
    }
    fn descricao(&self) -> &'static str {
        "Busca clientes/hóspedes por nome, CPF ou e-mail. Retorna id, nome, \
         cidade e contato cadastrados."
    }
    fn schema(&self) -> JsonValue {
        json!({
            "type": "object",
            "properties": {
                "busca":  {"type": "string", "description": "nome, CPF ou e-mail do hóspede"},
                "limite": {"type": "integer", "minimum": 1, "maximum": 10, "default": 5}
            },
            "required": ["busca"]
        })
    }
    fn risco(&self) -> IaRisco {
        IaRisco::ReadOnly
    }

    async fn executar(
        &self,
        args_v: &JsonValue,
        _ctx: &IaToolCtx,
    ) -> Result<JsonValue, DomainError> {
        let a: ClientesBuscarArgs = args(args_v)?;
        if a.busca.trim().len() < 2 {
            return Ok(err_arg(&DomainError::validacao(
                "Informe ao menos 2 caracteres na busca.",
            )));
        }
        let page = self
            .repo
            .listar(
                &FiltroCliente {
                    busca: Some(a.busca),
                    apenas_ativos: true,
                    apenas_internacionais: false,
                },
                PageParams {
                    page: 1,
                    per_page: a.limite.unwrap_or(5).clamp(1, 10),
                },
            )
            .await?;
        Ok(json!({
            "total": page.total,
            "itens": page.items.iter().map(|c| json!({
                "idcliente": c.id,
                "nome": c.nome,
                "cidade": c.cidade,
                "estado": c.estado,
                "email": c.email,
                "telefone": c.telefone,
            })).collect::<Vec<_>>(),
        }))
    }
}

// ---------------------------------------------------------------------------
// governanca.tarefas_dia — fila de limpeza/operação do dia.
// ---------------------------------------------------------------------------

pub struct GovernancaTarefasDia {
    repo: Arc<dyn GovernancaRepository>,
}

#[derive(Deserialize)]
struct DataArgs {
    data: Option<String>,
}

#[async_trait]
impl IaTool for GovernancaTarefasDia {
    fn nome(&self) -> &'static str {
        "governanca.tarefas_dia"
    }
    fn descricao(&self) -> &'static str {
        "Lista as tarefas da governança (limpeza, checkouts, stayovers) de um \
         dia — sem data, assume hoje."
    }
    fn schema(&self) -> JsonValue {
        json!({
            "type": "object",
            "properties": {
                "data": {"type": "string", "description": "YYYY-MM-DD — vazio assume hoje"}
            }
        })
    }
    fn risco(&self) -> IaRisco {
        IaRisco::ReadOnly
    }

    async fn executar(
        &self,
        args_v: &JsonValue,
        _ctx: &IaToolCtx,
    ) -> Result<JsonValue, DomainError> {
        let a: DataArgs = args(args_v)?;
        let dia = match &a.data {
            Some(d) => data(d)?,
            None => Local::now().date_naive(),
        };
        let tarefas = self.repo.tarefas_dia(dia).await?;
        Ok(json!({
            "data": dia,
            "total": tarefas.len(),
            "itens": tarefas.iter().map(|t| json!({
                "id": t.id,
                "idquarto": t.idquarto,
                "tipo": t.tipo,
                "status": t.status,
                "estimado_min": t.estimado_min,
                "idfuncionario": t.idfuncionario,
                "observacao": t.observacao,
                "concluida_em": t.concluida_em,
            })).collect::<Vec<_>>(),
        }))
    }
}

// ---------------------------------------------------------------------------
// governanca.tarefas.criar — ÚNICA escrita do set: baixo risco, mas ainda
// passa pela política de aprovação do agente (low_risk_write).
// ---------------------------------------------------------------------------

pub struct GovernancaTarefaCriar {
    repo: Arc<dyn GovernancaRepository>,
}

#[derive(Deserialize)]
struct TarefaCriarArgs {
    /// YYYY-MM-DD.
    data: String,
    /// `checkout` | `stayover` | `semanal` | `area_comum` | `extra`.
    tipo: String,
    observacao: String,
    idquarto: Option<i64>,
    estimado_min: Option<i16>,
}

#[async_trait]
impl IaTool for GovernancaTarefaCriar {
    fn nome(&self) -> &'static str {
        "governanca.tarefas.criar"
    }
    fn descricao(&self) -> &'static str {
        "Cria uma tarefa de governança (limpeza/manutenção) para uma data. \
         Escrita de baixo risco — sujeita a aprovação conforme a política \
         do agente."
    }
    fn schema(&self) -> JsonValue {
        json!({
            "type": "object",
            "properties": {
                "data":         {"type": "string", "description": "YYYY-MM-DD da tarefa"},
                "tipo":         {"type": "string", "enum": ["checkout","stayover","semanal","area_comum","extra"]},
                "observacao":   {"type": "string", "description": "descrição/instrução da tarefa"},
                "idquarto":     {"type": "integer", "description": "quarto alvo, quando aplicável"},
                "estimado_min": {"type": "integer", "minimum": 5, "maximum": 480, "default": 30}
            },
            "required": ["data", "tipo", "observacao"]
        })
    }
    fn risco(&self) -> IaRisco {
        IaRisco::LowRiskWrite
    }

    async fn executar(
        &self,
        args_v: &JsonValue,
        ctx: &IaToolCtx,
    ) -> Result<JsonValue, DomainError> {
        let a: TarefaCriarArgs = args(args_v)?;
        let tipo: TipoTarefaGov = serde_json::from_value(json!(a.tipo)).map_err(|_| {
            DomainError::validacao(
                "Tipo inválido — checkout, stayover, semanal, area_comum ou extra.",
            )
        })?;
        if a.observacao.trim().len() < 3 {
            return Ok(err_arg(&DomainError::validacao(
                "Descreva a tarefa na observação (mín. 3 caracteres).",
            )));
        }
        let t = self
            .repo
            .criar_tarefa(&NovaTarefa {
                idquarto: a.idquarto,
                data: data(&a.data)?,
                tipo,
                estimado_min: a.estimado_min.unwrap_or(30).clamp(5, 480),
                idfuncionario: Some(ctx.idfuncionario),
                origem: "ia_agente".into(),
                observacao: a.observacao,
            })
            .await?;
        Ok(json!({
            "id": t.id, "data": t.data, "tipo": t.tipo, "status": t.status,
            "idquarto": t.idquarto, "criado": true,
        }))
    }
}

// ---------------------------------------------------------------------------
// conhecimento.buscar — RAG: FTS em português sobre a base de documentos
// internos (políticas, roteiros, procedimentos). Read-only.
// ---------------------------------------------------------------------------

pub struct ConhecimentoBuscar {
    repo: Arc<dyn IaConhecimentoRepository>,
}

#[derive(Deserialize)]
struct ConhecimentoBuscarArgs {
    /// Texto livre — palavras-chave do assunto (aceita "e", aspas, OR).
    consulta: String,
    limite: Option<i64>,
}

#[async_trait]
impl IaTool for ConhecimentoBuscar {
    fn nome(&self) -> &'static str {
        "conhecimento.buscar"
    }
    fn descricao(&self) -> &'static str {
        "Busca na base de conhecimento interna da pousada (políticas, \
         roteiros, FAQ, procedimentos). Retorna trechos rankeados dos \
         documentos — use antes de responder sobre regras da casa."
    }
    fn schema(&self) -> JsonValue {
        json!({
            "type": "object",
            "properties": {
                "consulta": {"type": "string", "description": "assunto a pesquisar na base"},
                "limite":   {"type": "integer", "minimum": 1, "maximum": 10, "default": 3}
            },
            "required": ["consulta"]
        })
    }
    fn risco(&self) -> IaRisco {
        IaRisco::ReadOnly
    }

    async fn executar(
        &self,
        args_v: &JsonValue,
        _ctx: &IaToolCtx,
    ) -> Result<JsonValue, DomainError> {
        let a: ConhecimentoBuscarArgs = args(args_v)?;
        if a.consulta.trim().len() < 2 {
            return Ok(err_arg(&DomainError::validacao(
                "Informe ao menos 2 caracteres na consulta.",
            )));
        }
        let hits = self
            .repo
            .buscar_fts(a.consulta.trim(), a.limite.unwrap_or(3))
            .await?;
        Ok(json!({
            "total": hits.len(),
            "itens": hits.iter().map(|h| json!({
                "id": h.id,
                "titulo": h.titulo,
                "trecho": h.trecho,
                "rank": h.rank,
            })).collect::<Vec<_>>(),
        }))
    }
}

// ---------------------------------------------------------------------------
// Registry — catálogo de ferramentas resolvido por nome.
// ---------------------------------------------------------------------------

pub struct PgIaToolRegistry {
    tools: HashMap<&'static str, Arc<dyn IaTool>>,
}

impl PgIaToolRegistry {
    pub fn new(
        reservas: Arc<dyn ReservaRepository>,
        clientes: Arc<dyn ClienteRepository>,
        governanca: Arc<dyn GovernancaRepository>,
        conhecimento: Arc<dyn IaConhecimentoRepository>,
    ) -> Self {
        let lista: Vec<Arc<dyn IaTool>> = vec![
            Arc::new(ReservasListar {
                repo: reservas.clone(),
            }),
            Arc::new(ReservasDetalhar {
                repo: reservas.clone(),
            }),
            Arc::new(DisponibilidadeConsultar { repo: reservas }),
            Arc::new(ClientesBuscar { repo: clientes }),
            Arc::new(GovernancaTarefasDia {
                repo: governanca.clone(),
            }),
            Arc::new(GovernancaTarefaCriar { repo: governanca }),
            Arc::new(ConhecimentoBuscar { repo: conhecimento }),
        ];
        Self {
            tools: lista.into_iter().map(|t| (t.nome(), t)).collect(),
        }
    }
}

impl IaToolRegistry for PgIaToolRegistry {
    fn tool(&self, nome: &str) -> Option<Arc<dyn IaTool>> {
        self.tools.get(nome).cloned()
    }

    fn specs(&self, allowlist: &[String]) -> Vec<IaToolSpec> {
        allowlist
            .iter()
            .filter_map(|n| {
                self.tool(n).map(|t| IaToolSpec {
                    nome: t.nome().to_string(),
                    descricao: t.descricao().to_string(),
                    schema: t.schema(),
                })
            })
            .collect()
    }

    fn catalogo(&self) -> Vec<JsonValue> {
        let mut v: Vec<JsonValue> = self
            .tools
            .values()
            .map(|t| {
                json!({
                    "nome": t.nome(),
                    "descricao": t.descricao(),
                    "risco": t.risco(),
                    "schema": t.schema(),
                })
            })
            .collect();
        v.sort_by(|a, b| a["nome"].as_str().cmp(&b["nome"].as_str()));
        v
    }
}
