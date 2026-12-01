//! Pix de recebimento direto (sem gateway): monta o payload BR Code/EMV do
//! copia-e-cola a partir da chave cadastrada em "Dados da Pousada".
//!
//! A confirmação é sempre manual — o hóspede paga no app do banco e a
//! recepção registra o recebimento com comprovante. O payload aqui só
//! remove a fricção de digitar chave e valor.
//!
//! Referência: Manual de Padrões para Iniciação do Pix (BCB) — EMV TLV:
//! `id(2) len(2) valor`, CRC16-CCITT (polinômio 0x1021, seed 0xFFFF) no fim.

use crate::error::{AppError, AppResult};
use clarituz_domain::error::DomainError;
use clarituz_domain::ports::EstabelecimentoRepository;
use std::sync::Arc;

/// Dados necessários ao copia-e-cola — chave + identificação do recebedor.
#[derive(Debug, Clone)]
pub struct DadosPix {
    pub chave: String,
    pub beneficiario: String,
    pub cidade: String,
}

pub struct PixService {
    estabelecimento: Arc<dyn EstabelecimentoRepository>,
}

impl PixService {
    pub fn new(estabelecimento: Arc<dyn EstabelecimentoRepository>) -> Self {
        Self { estabelecimento }
    }

    /// Chave + beneficiário configurados? Sem os dois não há o que exibir.
    pub async fn dados(&self) -> AppResult<Option<DadosPix>> {
        let Some(e) = self.estabelecimento.obter().await? else {
            return Ok(None);
        };
        let Some(chave) = e.pix_chave.filter(|c| !c.trim().is_empty()) else {
            return Ok(None);
        };
        // Beneficiário: campo dedicado → razão social → fallback impossível
        // de deixar vazio (EMV exige); cidade: endereço do estabelecimento.
        let beneficiario = e
            .pix_beneficiario
            .filter(|b| !b.trim().is_empty())
            .or(e.razao_social)
            .unwrap_or_else(|| "Pousada".into());
        let cidade = self
            .estabelecimento
            .obter_endereco()
            .await?
            .and_then(|en| en.cidade)
            .filter(|c| !c.trim().is_empty())
            .unwrap_or_else(|| "Brasil".into());
        Ok(Some(DadosPix {
            chave,
            beneficiario,
            cidade,
        }))
    }

    /// Copia-e-cola com valor opcional em centavos. `txid` identifica a
    /// cobrança no extrato do dono (conciliação manual) — alfanumérico ≤25.
    pub fn copia_cola(
        dados: &DadosPix,
        valor_centavos: Option<i64>,
        txid: &str,
    ) -> AppResult<String> {
        montar_payload(dados, valor_centavos, txid).map_err(AppError::from)
    }
}

// ---------------------------------------------------------------------------
// montagem do payload — funções puras, testáveis sem banco
// ---------------------------------------------------------------------------

fn tlv(id: &str, valor: &str) -> String {
    // length EMV conta BYTES (o parser do banco lê octetos), não chars.
    format!("{}{:02}{}", id, valor.len(), valor)
}

/// ASCII imprimível sem acento — EMV trafega latin-1 e bancos rejeitam
/// ou truncam fora disso; maiúsculas por convenção dos PSPs.
fn saneia(texto: &str, max: usize) -> String {
    let limpo: String = texto
        .chars()
        .map(|c| match c {
            'á' | 'à' | 'â' | 'ã' | 'ä' => 'a',
            'é' | 'è' | 'ê' | 'ë' => 'e',
            'í' | 'ì' | 'î' | 'ï' => 'i',
            'ó' | 'ò' | 'ô' | 'õ' | 'ö' => 'o',
            'ú' | 'ù' | 'û' | 'ü' => 'u',
            'ç' => 'c',
            'ñ' => 'n',
            'Á' | 'À' | 'Â' | 'Ã' | 'Ä' => 'A',
            'É' | 'È' | 'Ê' | 'Ë' => 'E',
            'Í' | 'Ì' | 'Î' | 'Ï' => 'I',
            'Ó' | 'Ò' | 'Ô' | 'Õ' | 'Ö' => 'O',
            'Ú' | 'Ù' | 'Û' | 'Ü' => 'U',
            'Ç' => 'C',
            'Ñ' => 'N',
            c if c.is_ascii_alphanumeric() || " .-/".contains(c) => c,
            _ => ' ',
        })
        .collect();
    limpo
        .split_whitespace()
        .collect::<Vec<_>>()
        .join(" ")
        .to_uppercase()
        .chars()
        .take(max)
        .collect()
}

/// CRC16-CCITT "FALSE" — polinômio 0x1021, seed 0xFFFF, sem reflexão.
fn crc16(payload: &str) -> u16 {
    let mut crc: u16 = 0xFFFF;
    for byte in payload.as_bytes() {
        crc ^= (*byte as u16) << 8;
        for _ in 0..8 {
            crc = if crc & 0x8000 != 0 {
                (crc << 1) ^ 0x1021
            } else {
                crc << 1
            };
        }
    }
    crc
}

fn montar_payload(
    dados: &DadosPix,
    valor_centavos: Option<i64>,
    txid: &str,
) -> Result<String, DomainError> {
    let chave = dados.chave.trim();
    if chave.is_empty() || chave.chars().count() > 77 {
        return Err(DomainError::validacao("Chave Pix ausente ou longa demais."));
    }
    let txid_limpo: String = txid
        .chars()
        .filter(char::is_ascii_alphanumeric)
        .take(25)
        .collect();
    if txid_limpo.is_empty() {
        return Err(DomainError::validacao("txid Pix vazio após saneamento."));
    }

    // merchant account information — GUI br.gov.bcb.pix + chave
    let conta = tlv("00", "br.gov.bcb.pix") + &tlv("01", chave);
    let adicional = tlv("05", &txid_limpo);

    let mut corpo = String::new();
    corpo.push_str(&tlv("00", "01")); // payload format indicator
    corpo.push_str(&tlv("26", &conta)); // pix — reutilizável (sem point of initiation)
    corpo.push_str(&tlv("52", "0000")); // MCC genérico
    corpo.push_str(&tlv("53", "986")); // BRL
    if let Some(v) = valor_centavos {
        if v <= 0 {
            return Err(DomainError::validacao("Valor Pix deve ser positivo."));
        }
        corpo.push_str(&tlv("54", &format!("{}.{:02}", v / 100, v % 100)));
    }
    corpo.push_str(&tlv("58", "BR"));
    corpo.push_str(&tlv("59", &saneia(&dados.beneficiario, 25)));
    corpo.push_str(&tlv("60", &saneia(&dados.cidade, 15)));
    corpo.push_str(&tlv("62", &adicional));
    corpo.push_str("6304"); // CRC16 — calculado sobre tudo até aqui + este id
    let crc = crc16(&corpo);
    Ok(format!("{corpo}{crc:04X}"))
}

#[cfg(test)]
mod tests {
    use super::*;

    fn dados() -> DadosPix {
        DadosPix {
            chave: "pix@pousada.com.br".into(),
            beneficiario: "Pousada Espírito do Mar".into(),
            cidade: "São Sebastião".into(),
        }
    }

    #[test]
    fn payload_respeita_estrutura_emv() {
        let p = montar_payload(&dados(), Some(35000), "RES123").unwrap();
        assert!(p.starts_with("000201"), "format indicator: {p}");
        assert!(p.contains("0014br.gov.bcb.pix"), "gui: {p}");
        assert!(p.contains("5303986"), "moeda BRL: {p}");
        assert!(p.contains("5406350.00"), "valor com ponto decimal: {p}");
        assert!(
            p.contains("5923POUSADA ESPIRITO DO MAR"),
            "nome saneado: {p}"
        );
        assert!(p.contains("6013SAO SEBASTIAO"), "cidade saneada: {p}");
        assert!(p.contains("0506RES123"), "txid: {p}");
        assert!(
            p.ends_with(&format!("{:04X}", crc16(&p[..p.len() - 4]))),
            "crc íntegro"
        );
    }

    #[test]
    fn crc16_confere_vetor_conhecido() {
        // Vetor de referência do manual do BCB — "123456789" → 0x29B1.
        assert_eq!(crc16("123456789"), 0x29B1);
    }

    #[test]
    fn valor_formato_decimal() {
        let p = montar_payload(&dados(), Some(1050), "T1").unwrap();
        assert!(p.contains("540510.50"), "10,50 → 10.50: {p}");
    }

    #[test]
    fn sem_valor_omite_campo_54() {
        let p = montar_payload(&dados(), None, "T1").unwrap();
        assert!(!p.contains("54"), "campo valor ausente: {p}");
    }

    #[test]
    fn txid_limpo_de_simbolos() {
        let p = montar_payload(&dados(), None, "res-42-x").unwrap();
        assert!(
            p.contains("0506res42x"),
            "txid alfanumérico sem símbolos: {p}"
        );
    }

    #[test]
    fn nome_truncado_em_25() {
        let d = DadosPix {
            beneficiario: "Nome de beneficiário absurdamente comprido demais".into(),
            ..dados()
        };
        let p = montar_payload(&d, None, "T1").unwrap();
        assert!(p.contains("5925"), "len=25 no merchant name: {p}");
    }

    #[test]
    fn chave_vazia_rejeita() {
        let d = DadosPix {
            chave: "  ".into(),
            ..dados()
        };
        assert!(montar_payload(&d, None, "T1").is_err());
    }
}
