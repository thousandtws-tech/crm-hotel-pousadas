use chrono::{DateTime, NaiveDate, Utc};
use rust_decimal::Decimal;
use serde::Serialize;
use sqlx::FromRow;

#[derive(Debug, Clone, FromRow, Serialize)]
pub struct TipoAcomodacao {
    pub id: i64,
    pub nome: String,
    pub ativo: bool,
    pub version: i64,
    pub criado_em: DateTime<Utc>,
}

#[derive(Debug, Clone, FromRow, Serialize)]
pub struct Acomodacao {
    pub id: i64,
    pub idtipo_acomodacao: Option<i64>,
    pub nome: String,
    pub numero: i32,
    pub andar: i32,
    pub valor: Decimal,
    pub capacidade: i32,
    pub descricao: Option<String>,
    pub cor: String,
    pub ativo: bool,
    /// TRUE = unidade sintética que abrange todas as físicas (pousada inteira):
    /// reservá-la indisponibiliza as demais e qualquer reserva/bloqueio em
    /// unidade física a indisponibiliza — expande o overlap nas consultas.
    pub abrange_todas: bool,
    pub version: i64,
    pub criado_em: DateTime<Utc>,
    pub atualizado_em: DateTime<Utc>,
    /// Diária "a partir de" vigente hoje — tarifa_periodo > menor faixa de
    /// ocupação vigente em dia de semana > `valor` base. Só populada nos
    /// SELECTs (RETURNING não admite subconsulta); `valor` segue a base.
    #[sqlx(default)]
    #[serde(skip_serializing_if = "Option::is_none")]
    pub diaria_vigente: Option<Decimal>,
}

#[derive(Debug, Clone, FromRow, Serialize)]
pub struct Quarto {
    pub id: i64,
    pub idacomodacao: i64,
    pub numero: String,
    pub ativo: bool,
    pub version: i64,
    pub criado_em: DateTime<Utc>,
}

#[derive(Debug, Clone, FromRow, Serialize)]
pub struct TarifaHistorico {
    pub id: i64,
    pub idacomodacao: i64,
    pub valor: Decimal,
    pub vigente_desde: NaiveDate,
    pub vigente_ate: Option<NaiveDate>,
    pub idfuncionario: Option<i64>,
    pub criado_em: DateTime<Utc>,
}

#[derive(Debug, Clone, FromRow, Serialize)]
pub struct TarifaOcupacao {
    pub id: i64,
    pub idtipo_acomodacao: i64,
    pub hospedes: i32,
    pub valor: Decimal,
    /// TRUE = noites de sexta e sábado; FALSE = domingo a quinta.
    pub fim_semana: bool,
    /// Janela de vigência (ambos NULL = regra permanente).
    pub inicio: Option<NaiveDate>,
    pub fim: Option<NaiveDate>,
    pub rotulo: Option<String>,
    pub criado_em: DateTime<Utc>,
    pub atualizado_em: DateTime<Utc>,
}

/// Diária diferenciada para noites de um período — fds, feriados,
/// alta temporada. Sobrepõe a tarifa por ocupação e a tarifa base.
#[derive(Debug, Clone, FromRow, Serialize)]
pub struct TarifaPeriodo {
    pub id: i64,
    pub idacomodacao: i64,
    pub inicio: NaiveDate,
    pub fim: NaiveDate,
    pub valor: Decimal,
    pub rotulo: Option<String>,
    pub prioridade: i16,
    pub idfuncionario: Option<i64>,
    pub criado_em: DateTime<Utc>,
}
