//! Serviços de aplicação — um por bounded context. Cada método é um caso de
//! uso: valida entrada, aplica regras, orquestra ports e produz auditoria.

pub mod acomodacoes;
pub mod alertas;
pub mod atendimento;
pub mod auditoria;
pub mod auth;
pub mod busca;
pub mod cafe;
pub mod caixa;
pub mod cargos;
pub mod channex;
pub mod clientes;
pub mod cms;
pub mod compras;
pub mod comunicacao;
pub mod concierge;
pub mod contratos;
pub mod dashboard;
pub mod documentos;
pub mod escalas;
pub mod estabelecimento;
pub mod estacionamento;
pub mod estoque;
pub mod financeiro;
pub mod fiscal;
pub mod frigobar;
pub mod funcionarios;
pub mod google;
pub mod governanca;
pub mod ia;
pub mod ia_agente;
pub mod impressoras;
pub mod infobip;
pub mod integracoes;
pub mod lgpd;
pub mod lgpd_pdf;
pub mod manutencao;
pub mod marca_pdf;
pub mod notificacoes;
pub mod operadoras;
pub mod orcamento_pdf;
pub mod orcamentos;
pub mod pagamentos;
pub mod pagamentos_online;
pub mod pdv;
pub mod pix;
pub mod pre_reserva;
pub mod preditivo;
pub mod resend;
pub mod reserva_busca;
pub mod reservas;
pub mod tesouraria;
pub mod verificacao;

pub use acomodacoes::AcomodacaoService;
pub use alertas::AlertaFalhaService;
pub use atendimento::AtendimentoService;
pub use auditoria::AuditoriaService;
pub use auth::AuthService;
pub use busca::BuscaService;
pub use cafe::CafeService;
pub use caixa::CaixaService;
pub use cargos::CargosService;
pub use channex::ChannexService;
pub use clientes::ClienteService;
pub use cms::CmsService;
pub use compras::ComprasService;
pub use comunicacao::{
    AvaliacoesService, ComunicacaoService, FidelidadeService, RespostaRapidaService,
};
pub use concierge::ConciergeService;
pub use contratos::ContratoService;
pub use dashboard::DashboardService;
pub use documentos::DocumentoService;
pub use escalas::EscalasService;
pub use estabelecimento::EstabelecimentoService;
pub use estacionamento::EstacionamentoService;
pub use estoque::EstoqueService;
pub use financeiro::FinanceiroService;
pub use frigobar::FrigobarService;
pub use funcionarios::FuncionarioService;
pub use governanca::GovernancaService;
pub use ia::IaService;
pub use ia_agente::IaAgenteService;
pub use impressoras::ImpressoraService;
pub use infobip::InfobipService;
pub use integracoes::IntegracoesService;
pub use lgpd::LgpdService;
pub use manutencao::ManutencaoService;
pub use notificacoes::NotificacaoService;
pub use operadoras::OperadoraService;
pub use orcamentos::OrcamentoService;
pub use pagamentos::PagamentoService;
pub use pagamentos_online::PagamentosOnlineService;
pub use pdv::PdvService;
pub use pre_reserva::PreReservaService;
pub use preditivo::PreditivoService;
pub use resend::ResendService;
pub use reserva_busca::BuscaReservaService;
pub use reservas::{ReservaDeps, ReservaService};
pub use tesouraria::TesourariaService;
pub use zapi::ZApiService;

use std::sync::Arc;

/// Contêiner de DI — construído uma vez no bootstrap e compartilhado
/// via `Arc` no estado do axum.
pub struct Services {
    pub auth: Arc<AuthService>,
    pub clientes: Arc<ClienteService>,
    pub documentos: Arc<DocumentoService>,
    pub acomodacoes: Arc<AcomodacaoService>,
    pub cms: Arc<CmsService>,
    pub reservas: Arc<ReservaService>,
    /// Motor de busca público do site (datas+tolerância / flexível).
    pub reserva_busca: Arc<BuscaReservaService>,
    pub estoque: Arc<EstoqueService>,
    pub frigobar: Arc<FrigobarService>,
    pub estacionamento: Arc<EstacionamentoService>,
    pub pagamentos: Arc<PagamentoService>,
    pub pagamentos_online: Arc<PagamentosOnlineService>,
    pub funcionarios: Arc<FuncionarioService>,
    pub cargos: Arc<CargosService>,
    pub estabelecimento: Arc<EstabelecimentoService>,
    /// Pix de recebimento direto — copia-e-cola BR Code a partir da chave
    /// cadastrada; confirmação sempre manual (sem gateway).
    pub pix: Arc<crate::services::pix::PixService>,
    pub impressoras: Arc<ImpressoraService>,
    /// `None` sem `INTEGRACOES_MASTER_KEY` — rotas respondem 503
    /// explícito (nunca cofre improvisado).
    pub integracoes: Option<Arc<IntegracoesService>>,
    /// AI Integration Hub — `None` sem o cofre; rotas `/ia/*` → 503.
    pub ia: Option<Arc<IaService>>,
    /// Agent Runtime — mesma guarda do hub; rotas `/ia/agentes|execucoes|
    /// aprovacoes` → 503 quando ausente.
    pub ia_agente: Option<Arc<IaAgenteService>>,
    /// Google Hub — adapters People/Drive/Sheets/Calendar/Docs sobre o
    /// Identity Core (`google_token_acesso` do IntegracoesService).
    pub google: Option<Arc<crate::services::google::GoogleService>>,
    pub financeiro: Arc<FinanceiroService>,
    pub dashboard: Arc<DashboardService>,
    pub auditoria: Arc<AuditoriaService>,
    pub notificacoes: Arc<NotificacaoService>,
    pub busca: Arc<BuscaService>,
    pub tesouraria: Arc<TesourariaService>,
    pub caixa: Arc<CaixaService>,
    pub pdv: Arc<PdvService>,
    pub cafe: Arc<CafeService>,
    pub compras: Arc<ComprasService>,
    pub comunicacao: Arc<ComunicacaoService>,
    pub operadoras: Arc<OperadoraService>,
    /// Orçamentos consultivos da recepção — nunca bloqueia inventário.
    pub orcamentos: Arc<OrcamentoService>,
    pub contratos: Arc<ContratoService>,
    pub atendimento: Arc<AtendimentoService>,
    pub concierge: Arc<ConciergeService>,
    pub lgpd: Arc<LgpdService>,
    pub avaliacoes: Arc<AvaliacoesService>,
    pub fidelidade: Arc<FidelidadeService>,
    /// Catálogo '/atalho' dos campos de resposta — autocomplete do CRM.
    pub respostas_rapidas: Arc<RespostaRapidaService>,
    pub manutencao: Arc<ManutencaoService>,
    pub governanca: Arc<GovernancaService>,
    pub escalas: Arc<EscalasService>,
    pub preditivo: Arc<PreditivoService>,
    /// Monitor de falhas operacionais — alerta no sino a cada
    /// falha terminal da outbox de envio e do fiscal.
    pub alertas: Arc<AlertaFalhaService>,
    /// Webhook/provedor Z-API — `None` sem o cofre (master key ausente).
    pub zapi: Option<Arc<ZApiService>>,
    /// DLR Infobip (SMS) — `None` sem o cofre; o receptor responde 503.
    pub infobip: Option<Arc<InfobipService>>,
    /// Eventos Resend (e-mail) — `None` sem o cofre; o receptor
    /// verifica a assinatura svix e recusa eventos não autenticados.
    pub resend: Option<Arc<ResendService>>,
    /// Fiscal Spedy — `None` sem o cofre (api_key fica cifrada no vault).
    pub fiscal: Option<Arc<FiscalService>>,
    /// Verificação Didit — `None` sem o cofre (api_key cifrada no vault).
    pub verificacao: Option<Arc<VerificacaoService>>,
    /// Distribuição Channex — `None` sem o cofre (api_key cifrada no vault).
    pub distribuicao: Option<Arc<ChannexService>>,
}
pub use fiscal::FiscalService;
pub use verificacao::VerificacaoService;
pub mod zapi;
