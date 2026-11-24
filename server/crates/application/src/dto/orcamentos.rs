//! DTOs do módulo de orçamentos — proposta de hospedagem consultiva.

use chrono::NaiveDate;
use rust_decimal::Decimal;
use serde::{Deserialize, Serialize};

/// Item de acomodação da proposta — categoria + ocupação + quantidade.
#[derive(Debug, Clone, Deserialize, Serialize)]
pub struct OrcamentoItemInput {
    /// Tipo/categoria cadastrada (opcional — snapshot em `categoria`).
    pub tipo_acomodacao_id: Option<i64>,
    /// Rótulo da categoria exibido no PDF (ex.: "Standard").
    pub categoria: String,
    /// Rótulo de ocupação (ex.: "triplo", "quádruplo").
    pub ocupacao: Option<String>,
    pub quantidade: i32,
    pub pessoas: i32,
    /// Unidade física vinculada (modo `por_unidade`) — snapshot, não bloqueio.
    pub idacomodacao: Option<i64>,
    /// Total da estadia da linha (modo `por_unidade`) — valor por unidade.
    pub valor: Option<Decimal>,
}

/// Consulta read-only de vagas por categoria no período.
#[derive(Debug, Clone, Deserialize)]
pub struct OrcamentoCotacaoQuery {
    pub inicio: NaiveDate,
    pub fim: NaiveDate,
    /// Itens desejados — verifica vagas por `tipo_acomodacao_id`.
    #[serde(default)]
    pub itens: Vec<OrcamentoItemCotacao>,
}

#[derive(Debug, Clone, Deserialize)]
pub struct OrcamentoItemCotacao {
    pub tipo_acomodacao_id: i64,
    pub quantidade: i32,
}

#[derive(Debug, Clone, Serialize)]
pub struct DisponibilidadeCategoria {
    pub tipo_acomodacao_id: i64,
    pub categoria: String,
    /// Quartos livres da categoria no período.
    pub livres: i32,
    pub pedidos: i32,
    /// `true` quando `livres >= pedidos`.
    pub atende: bool,
}

#[derive(Debug, Clone, Serialize)]
pub struct OrcamentoCotacaoResponse {
    pub inicio: NaiveDate,
    pub fim: NaiveDate,
    pub noites: i32,
    /// Categorias com unidades livres no período (para o seletor).
    pub categorias_livres: Vec<CategoriaLivre>,
    /// Verificação dos itens pedidos (quando informados).
    pub verificacao: Vec<DisponibilidadeCategoria>,
    /// Todas as unidades ativas da pousada com preço resolvido no
    /// período — pré-vínculo do modo `por_unidade` (soma automática).
    pub unidades: Vec<UnidadeCotacao>,
}

/// Unidade física cotável — `livre` vem da engine de disponibilidade e
/// `valor_estadia` da resolução noite a noite (tarifa_periodo >
/// tarifa_ocupacao > tarifa base) na capacidade máxima da unidade.
#[derive(Debug, Clone, Serialize)]
pub struct UnidadeCotacao {
    pub acomodacao_id: i64,
    pub nome: String,
    pub numero: i32,
    pub andar: i32,
    pub capacidade: i32,
    pub tipo_acomodacao_id: Option<i64>,
    pub categoria: String,
    /// Unidade sem reserva/bloqueio no período consultado.
    pub livre: bool,
    /// Total da estadia pela tarifa vigente (capacidade cheia).
    pub valor_estadia: Decimal,
    /// Diária média = `valor_estadia / noites` (exibição por linha).
    pub diaria: Decimal,
}

#[derive(Debug, Clone, Serialize)]
pub struct CategoriaLivre {
    pub tipo_acomodacao_id: i64,
    pub categoria: String,
    pub livres: i32,
}

#[derive(Debug, Clone, Deserialize)]
pub struct OrcamentoInput {
    pub titulo: String,
    pub destinatario: Option<String>,
    pub inicio: NaiveDate,
    pub fim: NaiveDate,
    /// Texto livre — ex.: "Pavimento superior".
    pub pavimento: Option<String>,
    /// 'pessoa_noite' | 'quarto_noite' — default pessoa_noite.
    pub modo_preco: Option<String>,
    /// R$/pessoa/noite ou R$/quarto/noite.
    pub valor_unitario: Decimal,
    /// Total — quando omitido, calculado pelo modo (pessoas ou quartos
    /// × noites × valor_unitario).
    pub total: Option<Decimal>,
    pub inclui_cafe: Option<bool>,
    pub condicoes: Option<String>,
    /// Nota sob a tabela (ex.: "Camas de casal, solteiro e beliches...").
    pub nota_acomodacoes: Option<String>,
    pub valido_ate: Option<NaiveDate>,
    pub itens: Vec<OrcamentoItemInput>,
}

#[derive(Debug, Clone, Deserialize)]
pub struct OrcamentoStatusInput {
    pub status: String,
}
