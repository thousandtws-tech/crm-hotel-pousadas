//! Port do repositório de orçamentos — persistência da proposta
//! consultiva. Nada aqui conversa com a engine de disponibilidade:
//! a verificação de vagas é leitura feita pelo service via
//! `ReservaRepository::disponibilidade`.

use async_trait::async_trait;
use chrono::NaiveDate;
use rust_decimal::Decimal;

use crate::entities::{NovoLog, Orcamento, OrcamentoItem};
use crate::error::DomainError;
use clarituz_shared::{Page, PageParams};

#[derive(Debug, Clone)]
pub struct NovoOrcamentoItem {
    pub tipo_acomodacao_id: Option<i64>,
    pub categoria: String,
    pub ocupacao: Option<String>,
    pub quantidade: i32,
    pub pessoas: i32,
    pub ordem: i32,
    /// Unidade física vinculada (modo `por_unidade`).
    pub idacomodacao: Option<i64>,
    /// Total da estadia da linha (modo `por_unidade`).
    pub valor: Option<Decimal>,
}

#[derive(Debug, Clone)]
pub struct NovoOrcamento {
    pub numero: i64,
    pub titulo: String,
    pub destinatario: Option<String>,
    pub inicio: NaiveDate,
    pub fim: NaiveDate,
    pub noites: i32,
    pub hospedes_total: i32,
    pub quartos_total: i32,
    pub pavimento: Option<String>,
    pub modo_preco: String,
    pub valor_unitario: Decimal,
    pub total: Decimal,
    pub inclui_cafe: bool,
    pub condicoes: Option<String>,
    pub nota_acomodacoes: Option<String>,
    pub valido_ate: Option<NaiveDate>,
    pub usuario_id: Option<i64>,
    pub itens: Vec<NovoOrcamentoItem>,
}

#[async_trait]
pub trait OrcamentoRepository: Send + Sync {
    /// Próximo número sequencial de orçamento (MAX+1).
    async fn proximo_numero(&self) -> Result<i64, DomainError>;

    /// Insere cabeçalho + itens numa transação, grava o log de auditoria.
    async fn criar(&self, novo: &NovoOrcamento, log: NovoLog) -> Result<Orcamento, DomainError>;

    async fn buscar(&self, id: i64) -> Result<Option<Orcamento>, DomainError>;

    async fn itens(&self, orcamento_id: i64) -> Result<Vec<OrcamentoItem>, DomainError>;

    async fn listar(&self, page: PageParams) -> Result<Page<Orcamento>, DomainError>;

    async fn atualizar_status(
        &self,
        id: i64,
        status: &str,
        log: NovoLog,
    ) -> Result<(), DomainError>;
}
