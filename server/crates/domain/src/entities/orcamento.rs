//! Orçamento de hospedagem — proposta comercial da recepção.
//! Consultivo por natureza: guarda snapshot de preço e configuração,
//! jamais reserva unidades nem afeta disponibilidade.

use chrono::{DateTime, NaiveDate, Utc};
use rust_decimal::Decimal;
use serde::Serialize;
use sqlx::FromRow;

#[derive(Debug, Clone, FromRow, Serialize)]
pub struct Orcamento {
    pub id: i64,
    /// Número sequencial amigável exibido no PDF ("Orçamento Nº 12").
    pub numero: i64,
    /// Título da proposta — ex.: "Réveillon 2026/2027".
    pub titulo: String,
    /// "Para: ..." — agência, empresa ou hóspede.
    pub destinatario: Option<String>,
    pub inicio: NaiveDate,
    pub fim: NaiveDate,
    pub noites: i32,
    pub hospedes_total: i32,
    pub quartos_total: i32,
    /// Texto livre — ex.: "Pavimento superior".
    pub pavimento: Option<String>,
    /// 'pessoa_noite' | 'quarto_noite' — como o total é composto.
    pub modo_preco: String,
    /// R$/pessoa/noite ou R$/quarto/noite conforme `modo_preco`.
    pub valor_unitario: Decimal,
    pub total: Decimal,
    pub inclui_cafe: bool,
    /// Condições da proposta (texto livre com default na camada de app).
    pub condicoes: Option<String>,
    /// Nota sob a tabela de acomodações (ex.: distribuição de camas).
    pub nota_acomodacoes: Option<String>,
    pub valido_ate: Option<NaiveDate>,
    /// rascunho | enviado | aceito | expirado | cancelado
    pub status: String,
    /// Funcionário que emitiu (id da sessão, não FK — rotação segura).
    pub usuario_id: Option<i64>,
    pub criado_em: DateTime<Utc>,
    pub atualizado_em: DateTime<Utc>,
    pub version: i64,
}

#[derive(Debug, Clone, FromRow, Serialize)]
pub struct OrcamentoItem {
    pub id: i64,
    pub orcamento_id: i64,
    pub tipo_acomodacao_id: Option<i64>,
    /// Snapshot do rótulo — "Standard", "Família".
    pub categoria: String,
    /// Rótulo de ocupação — "triplo", "quádruplo".
    pub ocupacao: Option<String>,
    pub quantidade: i32,
    pub pessoas: i32,
    pub ordem: i32,
    /// Vínculo snapshot com a unidade física (modo `por_unidade`) —
    /// referência para a proposta, nunca bloqueio de inventário.
    #[serde(skip_serializing_if = "Option::is_none")]
    #[sqlx(default)]
    pub idacomodacao: Option<i64>,
    /// Total da estadia da linha (modo `por_unidade`) — snapshot.
    #[serde(skip_serializing_if = "Option::is_none")]
    #[sqlx(default)]
    pub valor: Option<Decimal>,
}
