use chrono::{DateTime, NaiveDate, Utc};
use rust_decimal::Decimal;
use serde::{Deserialize, Serialize};
use sqlx::FromRow;

#[derive(Debug, FromRow, Serialize)]
pub struct IdentidadeVisual {
    pub nome: Option<String>,
    pub primaria: Option<String>,
    pub secundaria: Option<String>,
    pub destaque: Option<String>,
    pub version: i64,
    pub logo_versao: Option<i64>,
    pub icone_versao: Option<i64>,
    #[serde(skip)]
    pub icone_caminho: Option<String>,
    #[sqlx(json)]
    pub aparencia: AparenciaInterface,
}

#[derive(Debug, Default, Deserialize, Serialize)]
pub struct AparenciaInterface {
    pub cor_icones: Option<String>,
    pub cor_icones_menu: Option<String>,
    pub preenchimento_icones: Option<u8>,
    pub peso_icones: Option<u16>,
    pub grau_icones: Option<i16>,
    pub tamanho_optico_icones: Option<u8>,
    pub grafico_primaria: Option<String>,
    pub grafico_secundaria: Option<String>,
    pub grafico_terciaria: Option<String>,
    pub fundo_cartoes: Option<String>,
    pub borda_cartoes: Option<String>,
}

#[derive(Debug, Deserialize)]
pub struct DadosIdentidadeVisual {
    pub nome: Option<String>,
    pub primaria: Option<String>,
    pub secundaria: Option<String>,
    pub destaque: Option<String>,
    pub version: i64,
    pub aparencia: Option<AparenciaInterface>,
}

pub enum AlteracaoLogo {
    Manter,
    Restaurar,
    Substituir { nome: String, caminho: String },
}

#[derive(Debug, Clone, FromRow, Serialize)]
pub struct Estabelecimento {
    pub id: i64,
    pub cnpj: Option<String>,
    pub razao_social: Option<String>,
    pub site: Option<String>,
    pub email: Option<String>,
    pub telefone: Option<String>,
    pub celular: Option<String>,
    pub impressora_ip: Option<String>,
    pub impressora_porta: i32,
    pub impressora_ativa: bool,
    pub taxa_early: Decimal,
    pub taxa_late: Decimal,
    pub wifi_nome: Option<String>,
    pub wifi_senha: Option<String>,
    pub horario_checkin: Option<String>,
    pub horario_checkout: Option<String>,
    pub horario_cafe: Option<String>,
    pub info_servicos: Option<String>,
    pub cadastur: Option<String>,
    pub politica_cancelamento: serde_json::Value,
    pub retencao_dados_anos: i32,
    pub dpo_email: Option<String>,
    /// Link de avaliação do Google — convite exibido ao hóspede promotor.
    pub google_review_url: Option<String>,
    pub fnrh_assinatura: bool,
    pub pin_fechamento: Option<String>,
    /// Janelas de alta temporada — bloqueiam early/late check-in.
    pub temporada_alta: Option<serde_json::Value>,
    /// Pix de recebimento direto (sem gateway) — copia-e-cola no link de
    /// pagamento e QR no balcão; confirmação é sempre manual.
    pub pix_chave: Option<String>,
    pub pix_tipo: Option<String>,
    pub pix_beneficiario: Option<String>,
    pub pix_banco: Option<String>,
    /// Exibe o aviso de pagamento na recepção no link público quando o
    /// checkout online está indisponível.
    pub pagamento_recepcao_ativo: bool,
    /// Texto personalizado do aviso — None usa o padrão do site.
    pub pagamento_recepcao_msg: Option<String>,
    pub version: i64,
    pub criado_em: DateTime<Utc>,
    pub atualizado_em: DateTime<Utc>,
}

/// Janela `[inicio, fim)` de alta temporada — mesma convenção de `tarifa_periodo`.
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct JanelaTemporada {
    pub inicio: NaiveDate,
    pub fim: NaiveDate,
    #[serde(default)]
    pub rotulo: Option<String>,
}

impl Estabelecimento {
    /// Janelas válidas (fim > inicio); lixo no JSON vira lista vazia.
    pub fn janelas_alta_temporada(&self) -> Vec<JanelaTemporada> {
        self.temporada_alta
            .clone()
            .and_then(|v| serde_json::from_value::<Vec<JanelaTemporada>>(v).ok())
            .unwrap_or_default()
            .into_iter()
            .filter(|j| j.fim > j.inicio)
            .collect()
    }

    /// A estadia `[entrada, saida)` encosta em alguma janela de alta temporada?
    pub fn em_alta_temporada(&self, entrada: NaiveDate, saida: NaiveDate) -> bool {
        self.janelas_alta_temporada()
            .iter()
            .any(|j| entrada < j.fim && saida > j.inicio)
    }
}

#[derive(Debug, Clone, FromRow, Serialize)]
pub struct EnderecoEstabelecimento {
    pub id: i64,
    pub idestabelecimento: i64,
    pub logradouro: Option<String>,
    pub numero: Option<String>,
    pub complemento: Option<String>,
    pub bairro: Option<String>,
    pub cidade: Option<String>,
    pub cep: Option<String>,
    pub version: i64,
    pub criado_em: DateTime<Utc>,
}

#[derive(Debug, Clone, FromRow, Serialize)]
pub struct LogoEstabelecimento {
    pub id: i64,
    pub idestabelecimento: Option<i64>,
    pub nome: String,
    pub caminho: String,
    pub criado_em: DateTime<Utc>,
}
