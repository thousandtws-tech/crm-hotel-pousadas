//! Ports do AI Integration Hub — o domínio define os contratos, a
//! infraestrutura implementa os adapters (OpenAI, Anthropic, xAI) e a
//! resolução de credenciais no cofre. Segue o mesmo desenho do
//! `ComunicacaoResolver`: credencial nunca sai do cofre pra fora da borda.

use async_trait::async_trait;
use std::sync::Arc;

use crate::entities::ia::{
    CredenciaisIa, IaAgente, IaAprovacaoView, IaAutomacao, IaConversa, IaExecucao, IaGeracao,
    IaGeracaoInput, IaMensagemRow, IaModelo, IaModeloInfo, IaRisco, IaToolCallRow, IaToolSpec,
    IaUsoNovo, IaUsoResumo,
};
use crate::entities::ia::{IaDocumento, IaDocumentoHit};
use crate::entities::integracao::ProvedorIntegracao;
use crate::error::DomainError;

/// Adapter de um provedor de IA — contrato universal da Fase 1:
/// leitura de modelos (teste de conexão + registry) e geração de texto.
/// Streaming e tool-calling entram na Fase 2 sem quebrar este contrato.
#[async_trait]
pub trait IaProvedor: Send + Sync {
    fn provedor(&self) -> ProvedorIntegracao;

    /// `GET /models` — leitura autenticada sem custo por token; serve de
    /// teste de conexão e alimenta o Model Registry.
    async fn listar_modelos(&self) -> Result<Vec<IaModeloInfo>, DomainError>;

    /// Geração de texto completa (não-streaming).
    async fn gerar(&self, input: &IaGeracaoInput) -> Result<IaGeracao, DomainError>;

    /// Capacidades declaradas do adapter — expostas no card/contratos.
    fn capabilities(&self) -> serde_json::Value;
}

/// Gateway/resolver do hub — abre credenciais no cofre e entrega o
/// adapter pronto. A aplicação nunca toca `api_key` diretamente.
#[async_trait]
pub trait IaGateway: Send + Sync {
    /// Credenciais abertas do provedor (integração persistida).
    /// `exigir_habilitada=false` permite teste antes de habilitar.
    async fn credenciais(
        &self,
        provedor: ProvedorIntegracao,
        exigir_habilitada: bool,
    ) -> Result<Option<CredenciaisIa>, DomainError>;

    /// Adapter pronto para o provedor — `None` sem credencial. Cacheado
    /// por (integração, versão) como os outros emissores.
    /// `exigir_habilitada=false` resolve para setup admin (testar/
    /// sincronizar) antes de habilitar; `true` é o gate de runtime (gerar).
    async fn provedor(
        &self,
        provedor: ProvedorIntegracao,
        exigir_habilitada: bool,
    ) -> Result<Option<Arc<dyn IaProvedor>>, DomainError>;

    /// Teste de conexão por leitura — devolve um resumo amigável
    /// ("42 modelos — inclui gpt-4o") ou `None` sem credencial.
    async fn testar(&self, provedor: ProvedorIntegracao) -> Result<Option<String>, DomainError>;
}

#[async_trait]
pub trait IaModeloRepository: Send + Sync {
    /// Registra/atualiza modelos observados — mantém custo e status já
    /// editados pelo admin (upsert não pisa nesses campos).
    async fn registrar_observados(
        &self,
        provedor: &str,
        modelos: &[IaModeloInfo],
    ) -> Result<usize, DomainError>;
    async fn listar(&self, provedor: Option<&str>) -> Result<Vec<IaModelo>, DomainError>;
    /// Custo/1M tokens editado pelo admin no registry.
    async fn definir_custos(
        &self,
        id: i64,
        entrada: Option<rust_decimal::Decimal>,
        saida: Option<rust_decimal::Decimal>,
    ) -> Result<(), DomainError>;
    /// Par (entrada, saída) do modelo para estimativa de custo — `None`
    /// quando o admin ainda não precificou.
    async fn custos(
        &self,
        provedor: &str,
        modelo: &str,
    ) -> Result<Option<(rust_decimal::Decimal, rust_decimal::Decimal)>, DomainError>;
}

#[async_trait]
pub trait IaUsoRepository: Send + Sync {
    async fn registrar(&self, uso: &IaUsoNovo) -> Result<i64, DomainError>;
    /// Agregado por provedor na janela — painel "Consumo" do hub.
    async fn resumo(&self, dias: i64) -> Result<Vec<IaUsoResumo>, DomainError>;
}

#[async_trait]
pub trait IaConversaRepository: Send + Sync {
    async fn criar(
        &self,
        idfuncionario: i64,
        provedor: &str,
        modelo: &str,
        titulo: &str,
        origem: &str,
    ) -> Result<IaConversa, DomainError>;
    async fn do_funcionario(&self, idfuncionario: i64) -> Result<Vec<IaConversa>, DomainError>;
    async fn buscar(&self, id: i64) -> Result<Option<IaConversa>, DomainError>;
    async fn mensagens(&self, idconversa: i64) -> Result<Vec<IaMensagemRow>, DomainError>;
    async fn adicionar_mensagem(
        &self,
        idconversa: i64,
        papel: &str,
        conteudo: &str,
        tokens: Option<i32>,
        tool_call: Option<&serde_json::Value>,
    ) -> Result<i64, DomainError>;
}

// ---------------------------------------------------------------------------
// Agent Runtime — fase 2. O modelo propõe; o backend valida, autoriza e
// executa. Ferramentas são operações tipadas — nunca SQL/shell arbitrário.
// ---------------------------------------------------------------------------

/// Contexto de execução de uma ferramenta — o backend decide quem pode
/// chamar; a ferramenta recebe a identidade pronta, não do modelo.
#[derive(Debug, Clone)]
pub struct IaToolCtx {
    pub idfuncionario: i64,
    pub admin: bool,
    pub idexecucao: i64,
}

/// Ferramenta interna executável pelo runtime — contrato tipado com
/// JSON Schema de entrada, risco e execução validada no backend.
#[async_trait]
pub trait IaTool: Send + Sync {
    /// Nome canônico (`reservas.listar`) — identificador do registry.
    fn nome(&self) -> &'static str;
    fn descricao(&self) -> &'static str;
    /// JSON Schema dos argumentos aceitos.
    fn schema(&self) -> serde_json::Value;
    fn risco(&self) -> IaRisco;
    /// Executa com args já validados pelo schema — erros de validação de
    /// entrada voltam como `DomainError::validacao` para o modelo corrigir.
    async fn executar(
        &self,
        args: &serde_json::Value,
        ctx: &IaToolCtx,
    ) -> Result<serde_json::Value, DomainError>;
}

/// Catálogo de ferramentas — registra as implementações disponíveis e
/// resolve por nome dentro da allowlist do agente.
pub trait IaToolRegistry: Send + Sync {
    fn tool(&self, nome: &str) -> Option<Arc<dyn IaTool>>;
    /// Specs (nome+descrição+schema) das ferramentas permitidas — o que
    /// vai no payload `tools` do provedor.
    fn specs(&self, allowlist: &[String]) -> Vec<IaToolSpec>;
    /// Catálogo completo pro admin — `{nome, descricao, risco, schema}`.
    fn catalogo(&self) -> Vec<serde_json::Value>;
}

/// Novo/atualização de agente — admin define, nunca o próprio modelo.
#[derive(Debug, Clone)]
pub struct NovoIaAgente {
    pub nome: String,
    pub descricao: String,
    pub objetivo: String,
    pub provedor: String,
    pub modelo: String,
    pub instrucoes: String,
    pub ferramentas: Vec<String>,
    pub limites: serde_json::Value,
    pub politica_aprovacao: String,
    pub ativo: bool,
    pub criado_por: Option<i64>,
}

#[async_trait]
pub trait IaAgenteRepository: Send + Sync {
    async fn criar(&self, a: &NovoIaAgente) -> Result<i64, DomainError>;
    /// Update completo — bumpa `versao` (instruções versionadas).
    async fn atualizar(&self, id: i64, a: &NovoIaAgente) -> Result<(), DomainError>;
    async fn listar(&self) -> Result<Vec<IaAgente>, DomainError>;
    async fn buscar(&self, id: i64) -> Result<Option<IaAgente>, DomainError>;
    async fn definir_ativo(&self, id: i64, ativo: bool) -> Result<(), DomainError>;
}

#[async_trait]
pub trait IaExecucaoRepository: Send + Sync {
    /// Abre a execução (`em_andamento`) — retorna o id.
    /// `idautomacao` marca execuções disparadas pelo Automation Engine.
    async fn abrir(
        &self,
        idagente: i64,
        idconversa: Option<i64>,
        disparado_por: Option<i64>,
        entrada: &str,
        idautomacao: Option<i64>,
    ) -> Result<i64, DomainError>;
    async fn buscar(&self, id: i64) -> Result<Option<IaExecucao>, DomainError>;
    async fn listar(
        &self,
        idagente: Option<i64>,
        idautomacao: Option<i64>,
        limite: i64,
    ) -> Result<Vec<IaExecucao>, DomainError>;
    /// Acumula um passo: tokens do modelo + custo estimado da geração.
    async fn registrar_passo(
        &self,
        id: i64,
        prompt_tokens: i32,
        completion_tokens: i32,
        custo: rust_decimal::Decimal,
    ) -> Result<(), DomainError>;
    async fn mudar_status(&self, id: i64, status: &str) -> Result<(), DomainError>;
    /// Fecha a execução — `concluido_em` + status final.
    async fn fechar(
        &self,
        id: i64,
        status: &str,
        saida: Option<&str>,
        erro: Option<&str>,
    ) -> Result<(), DomainError>;

    // -- tool calls -------------------------------------------------------
    async fn tool_call_registrar(
        &self,
        idexecucao: i64,
        ferramenta: &str,
        argumentos: &serde_json::Value,
        risco: &str,
    ) -> Result<i64, DomainError>;
    async fn tool_call_concluir(
        &self,
        id: i64,
        status: &str,
        resultado: Option<&serde_json::Value>,
        erro: Option<&str>,
    ) -> Result<(), DomainError>;
    async fn tool_calls(&self, idexecucao: i64) -> Result<Vec<IaToolCallRow>, DomainError>;
    async fn tool_call(&self, id: i64) -> Result<Option<IaToolCallRow>, DomainError>;

    // -- aprovações -------------------------------------------------------
    async fn aprovacao_criar(&self, id_tool_call: i64) -> Result<i64, DomainError>;
    /// Aprovação pendente por tool_call — `None` se já decidida/expirada.
    async fn aprovacao_pendente(&self, id_tool_call: i64) -> Result<Option<i64>, DomainError>;
    async fn aprovacao_decidir(
        &self,
        id: i64,
        status: &str,
        decidida_por: i64,
        motivo: Option<&str>,
    ) -> Result<(), DomainError>;
    async fn aprovacoes_pendentes(&self) -> Result<Vec<IaAprovacaoView>, DomainError>;
}

/// Nova/atualização de automação — `proxima` já calculada pela aplicação.
#[derive(Debug, Clone)]
pub struct NovaIaAutomacao {
    pub nome: String,
    pub descricao: String,
    pub idagente: i64,
    pub gatilho: String,
    pub config: serde_json::Value,
    pub instrucao: String,
    pub notificar: bool,
    pub ativo: bool,
    pub proxima_execucao_em: Option<chrono::DateTime<chrono::Utc>>,
    pub criado_por: Option<i64>,
}

/// Persistência do Automation Engine — claim atômico das devidas p/
/// N réplicas: `reivindicar` adia `proxima_execucao_em` antes de rodar,
/// então duas instâncias não executam a mesma automação ao mesmo tempo.
#[async_trait]
pub trait IaAutomacaoRepository: Send + Sync {
    async fn criar(&self, a: &NovaIaAutomacao) -> Result<i64, DomainError>;
    async fn atualizar(&self, id: i64, a: &NovaIaAutomacao) -> Result<(), DomainError>;
    async fn listar(&self) -> Result<Vec<IaAutomacao>, DomainError>;
    async fn buscar(&self, id: i64) -> Result<Option<IaAutomacao>, DomainError>;
    /// Liga/desliga — ao ligar, `proxima` já vem calculada.
    async fn definir_ativo(
        &self,
        id: i64,
        ativo: bool,
        proxima: Option<chrono::DateTime<chrono::Utc>>,
    ) -> Result<(), DomainError>;
    /// Automações devidas: ativas com `proxima_execucao_em <= now()`.
    async fn devidas(&self, limite: i64) -> Result<Vec<IaAutomacao>, DomainError>;
    /// Claim: adia a execução ~10 min — quem pegou roda, os outros nós
    /// pulam (a `pos_execucao` recalcula a próxima real ao terminar).
    async fn reivindicar(&self, id: i64) -> Result<bool, DomainError>;
    /// Pós-execução: registra status final + próxima execução real.
    async fn pos_execucao(
        &self,
        id: i64,
        status: &str,
        proxima: Option<chrono::DateTime<chrono::Utc>>,
    ) -> Result<(), DomainError>;
    /// Dono da conversa/transcript quando `criado_por` é NULL (seeds):
    /// primeiro admin do sistema.
    async fn dono_fallback(&self) -> Result<Option<i64>, DomainError>;
}

/// Base de conhecimento — documentos com FTS nativo em português.
/// A tool `conhecimento.buscar` consome `buscar_fts`; o CRUD é admin.
#[async_trait]
pub trait IaConhecimentoRepository: Send + Sync {
    async fn criar(&self, d: &NovoIaDocumento) -> Result<i64, DomainError>;
    async fn atualizar(&self, id: i64, d: &NovoIaDocumento) -> Result<(), DomainError>;
    async fn listar(&self) -> Result<Vec<IaDocumento>, DomainError>;
    async fn buscar(&self, id: i64) -> Result<Option<IaDocumento>, DomainError>;
    async fn definir_ativo(&self, id: i64, ativo: bool) -> Result<(), DomainError>;
    /// FTS rankeado — `websearch_to_tsquery` tolera texto livre ("e",
    /// aspas, OR) sem quebrar; `ts_headline` devolve o trecho relevante.
    async fn buscar_fts(
        &self,
        consulta: &str,
        limite: i64,
    ) -> Result<Vec<IaDocumentoHit>, DomainError>;
}

#[derive(Debug, Clone)]
pub struct NovoIaDocumento {
    pub titulo: String,
    pub origem: String,
    pub conteudo: String,
    pub ativo: bool,
    pub criado_por: Option<i64>,
}
