//! Casos de uso do estabelecimento (dados da pousada, endereço, logo).

use crate::actor::Ator;
use crate::dto::{EnderecoInput, EstabelecimentoInput};
use crate::error::AppResult;
use chrono::NaiveDate;
use clarituz_domain::entities::{
    AlteracaoLogo, DadosIdentidadeVisual, EnderecoEstabelecimento, Estabelecimento,
    IdentidadeVisual,
};
use clarituz_domain::ports::{DadosEndereco, DadosEstabelecimento, EstabelecimentoRepository};
use clarituz_domain::DomainError;
use std::sync::Arc;

pub struct EstabelecimentoService {
    repo: Arc<dyn EstabelecimentoRepository>,
}

impl EstabelecimentoService {
    pub fn new(repo: Arc<dyn EstabelecimentoRepository>) -> Self {
        Self { repo }
    }

    pub async fn obter(&self) -> AppResult<Option<Estabelecimento>> {
        self.repo.obter().await.map_err(Into::into)
    }

    pub async fn identidade(&self) -> AppResult<IdentidadeVisual> {
        Ok(self.repo.identidade().await?)
    }

    pub async fn salvar_identidade(
        &self,
        ator: &Ator,
        mut dados: DadosIdentidadeVisual,
        logo: AlteracaoLogo,
        icone: AlteracaoLogo,
    ) -> AppResult<IdentidadeVisual> {
        ator.exigir_admin()?;
        dados.nome = dados
            .nome
            .map(|nome| nome.trim().to_owned())
            .filter(|nome| !nome.is_empty());
        if dados
            .nome
            .as_ref()
            .is_some_and(|nome| nome.chars().count() > 80 || nome.chars().any(char::is_control))
        {
            return Err(DomainError::validacao(
                "Informe um nome de exibição de até 80 caracteres.",
            )
            .into());
        }
        for cor in [&dados.primaria, &dados.secundaria, &dados.destaque]
            .into_iter()
            .chain(dados.aparencia.iter().flat_map(|aparencia| {
                [
                    &aparencia.cor_icones,
                    &aparencia.cor_icones_menu,
                    &aparencia.grafico_primaria,
                    &aparencia.grafico_secundaria,
                    &aparencia.grafico_terciaria,
                    &aparencia.fundo_cartoes,
                    &aparencia.borda_cartoes,
                ]
            }))
            .flatten()
        {
            if cor.len() != 7
                || !cor.starts_with('#')
                || !cor.as_bytes()[1..].iter().all(u8::is_ascii_hexdigit)
            {
                return Err(
                    DomainError::validacao("Use cores no formato hexadecimal #RRGGBB.").into(),
                );
            }
        }
        if dados.aparencia.as_ref().is_some_and(|aparencia| {
            aparencia.preenchimento_icones.is_some_and(|v| v > 1)
                || aparencia
                    .peso_icones
                    .is_some_and(|v| !(100..=700).contains(&v))
                || aparencia
                    .grau_icones
                    .is_some_and(|v| !(-50..=200).contains(&v))
                || aparencia
                    .tamanho_optico_icones
                    .is_some_and(|v| !(20..=48).contains(&v))
        }) {
            return Err(
                DomainError::validacao("Ajustes de estilo dos ícones fora do intervalo.").into(),
            );
        }
        if [&dados.primaria, &dados.secundaria]
            .into_iter()
            .flatten()
            .any(|cor| contraste_com_branco(cor) < 4.5)
        {
            return Err(DomainError::validacao(
                "As cores principal e secundária precisam de contraste de 4,5:1 com branco.",
            )
            .into());
        }
        let log = ator.log(
            "edição",
            "Atualizou a identidade visual",
            "identidade_visual",
            0,
            None,
        );
        Ok(self
            .repo
            .salvar_identidade(&dados, logo, icone, log)
            .await?)
    }

    pub async fn obter_endereco(&self) -> AppResult<Option<EnderecoEstabelecimento>> {
        self.repo.obter_endereco().await.map_err(Into::into)
    }

    pub async fn salvar_dados(
        &self,
        ator: &Ator,
        input: EstabelecimentoInput,
    ) -> AppResult<Estabelecimento> {
        ator.exigir_admin()?;
        // Campo ausente no payload → preserva o que está gravado (cliente
        // admin desatualizado não apaga as janelas sem querer).
        let temporada_alta = match input.temporada_alta {
            Some(v) => Some(sanitizar_temporada_alta(&v)),
            None => self.repo.obter().await?.and_then(|e| e.temporada_alta),
        };
        // Pix: campo ausente no payload preserva o gravado (cliente antigo
        // não apaga a chave); string vazia limpa o campo de propósito.
        let atual = if input.pix_chave.is_none()
            || input.pix_tipo.is_none()
            || input.pix_beneficiario.is_none()
            || input.pix_banco.is_none()
            || input.pagamento_recepcao_ativo.is_none()
            || input.pagamento_recepcao_msg.is_none()
        {
            self.repo.obter().await?
        } else {
            None
        };
        let pix = |novo: Option<String>, gravado: Option<String>| -> Option<String> {
            match novo {
                Some(s) => {
                    let t = s.trim().to_string();
                    if t.is_empty() {
                        None
                    } else {
                        Some(t)
                    }
                }
                None => gravado,
            }
        };
        let pix_tipo = match input.pix_tipo.as_deref() {
            Some(t) if !t.trim().is_empty() => {
                let t = t.trim().to_lowercase();
                if !matches!(
                    t.as_str(),
                    "cpf" | "cnpj" | "email" | "telefone" | "aleatoria"
                ) {
                    return Err(crate::error::AppError::from(
                        clarituz_domain::error::DomainError::validacao(
                            "Tipo de chave Pix inválido — use cpf, cnpj, email, telefone ou aleatoria.",
                        ),
                    ));
                }
                Some(t)
            }
            Some(_) => None,
            None => atual.as_ref().and_then(|e| e.pix_tipo.clone()),
        };
        let dados = DadosEstabelecimento {
            cnpj: input.cnpj,
            razao_social: input.razao_social,
            site: input.site,
            email: input.email,
            telefone: input.telefone,
            celular: input.celular,
            impressora_ip: input
                .impressora_ip
                .map(|s| s.trim().to_string())
                .filter(|s| !s.is_empty()),
            impressora_porta: input.impressora_porta.unwrap_or(9100),
            impressora_ativa: input.impressora_ativa.unwrap_or(false),
            taxa_early: input.taxa_early.unwrap_or_default(),
            taxa_late: input.taxa_late.unwrap_or_default(),
            wifi_nome: input.wifi_nome,
            wifi_senha: input.wifi_senha,
            horario_checkin: input.horario_checkin,
            horario_checkout: input.horario_checkout,
            horario_cafe: input.horario_cafe,
            info_servicos: input.info_servicos,
            cadastur: input
                .cadastur
                .map(|s| s.trim().to_string())
                .filter(|s| !s.is_empty()),
            politica_cancelamento: input.politica_cancelamento.map(|p| {
                // Sanitiza: só faixas {ate_dias, pct} em 0–100 — nada de
                // campos arbitrários vindos do cliente.
                let faixas: Vec<serde_json::Value> = p["faixas"]
                    .as_array()
                    .into_iter()
                    .flatten()
                    .filter_map(|f| {
                        let dias = f["ate_dias"].as_i64()?;
                        let pct = f["pct"].as_i64()?;
                        (0..=100)
                            .contains(&pct)
                            .then(|| serde_json::json!({"ate_dias": dias.max(0), "pct": pct}))
                    })
                    .collect();
                let mut voucher = serde_json::Map::new();
                for campo in [
                    "saldo",
                    "meios",
                    "base",
                    "devolucao",
                    "ausencia",
                    "canal",
                    "cortesia",
                ] {
                    if let Some(texto) = p["voucher"][campo]
                        .as_str()
                        .map(str::trim)
                        .filter(|s| !s.is_empty())
                    {
                        voucher.insert(
                            campo.to_owned(),
                            serde_json::Value::String(texto.chars().take(500).collect()),
                        );
                    }
                }
                serde_json::json!({"faixas": faixas, "voucher":voucher})
            }),
            retencao_dados_anos: input.retencao_dados_anos.map(|a| a.clamp(1, 30)),
            dpo_email: input
                .dpo_email
                .map(|s| s.trim().to_string())
                .filter(|s| !s.is_empty()),
            google_review_url: input
                .google_review_url
                .map(|s| s.trim().to_string())
                .filter(|s| s.starts_with("https://")),
            fnrh_assinatura: input.fnrh_assinatura.unwrap_or(false),
            pin_fechamento: input
                .pin_fechamento
                .map(|s| s.trim().to_string())
                .filter(|s| s.len() >= 4),
            pix_chave: pix(
                input.pix_chave,
                atual.as_ref().and_then(|e| e.pix_chave.clone()),
            ),
            pix_tipo,
            pix_beneficiario: pix(
                input.pix_beneficiario,
                atual.as_ref().and_then(|e| e.pix_beneficiario.clone()),
            ),
            pix_banco: pix(
                input.pix_banco,
                atual.as_ref().and_then(|e| e.pix_banco.clone()),
            ),
            // checkbox do admin sempre vem; update parcial preserva o gravado
            pagamento_recepcao_ativo: input
                .pagamento_recepcao_ativo
                .or_else(|| atual.as_ref().map(|e| e.pagamento_recepcao_ativo))
                .unwrap_or(true),
            // mesma semântica do pix: vazio limpa (volta ao padrão do site)
            pagamento_recepcao_msg: pix(
                input.pagamento_recepcao_msg,
                atual
                    .as_ref()
                    .and_then(|e| e.pagamento_recepcao_msg.clone()),
            ),
            temporada_alta,
            version: input.version,
        };
        let log = ator.log(
            "edição",
            "Atualizou os dados do estabelecimento",
            "estabelecimento",
            0,
            None,
        );
        Ok(self.repo.salvar_dados(&dados, log).await?)
    }

    pub async fn salvar_endereco(
        &self,
        ator: &Ator,
        input: EnderecoInput,
    ) -> AppResult<EnderecoEstabelecimento> {
        ator.exigir_admin()?;
        let dados = DadosEndereco {
            logradouro: input.logradouro,
            numero: input.numero,
            complemento: input.complemento,
            bairro: input.bairro,
            cidade: input.cidade,
            cep: input.cep,
            version: input.version,
        };
        let log = ator.log(
            "edição",
            "Atualizou o endereço do estabelecimento",
            "enderecoestabelecimento",
            0,
            None,
        );
        Ok(self.repo.salvar_endereco(&dados, log).await?)
    }

    pub async fn definir_logo(&self, ator: &Ator, nome: &str, caminho: &str) -> AppResult<()> {
        ator.exigir_admin()?;
        let log = ator.log(
            "edição",
            "Atualizou a logo do estabelecimento",
            "logo",
            0,
            None,
        );
        Ok(self.repo.definir_logo(nome, caminho, log).await?)
    }

    pub async fn logo_atual(&self) -> AppResult<Option<(String, String)>> {
        self.repo.logo_atual().await.map_err(Into::into)
    }
}

fn contraste_com_branco(cor: &str) -> f64 {
    let canal = |inicio| {
        let valor =
            f64::from(u8::from_str_radix(&cor[inicio..inicio + 2], 16).unwrap_or_default()) / 255.0;
        if valor <= 0.04045 {
            valor / 12.92
        } else {
            ((valor + 0.055) / 1.055).powf(2.4)
        }
    };
    let luminancia = canal(1) * 0.2126 + canal(3) * 0.7152 + canal(5) * 0.0722;
    1.05 / (luminancia + 0.05)
}

/// Sanitiza as janelas de alta temporada: só `{inicio,fim,rotulo}` com
/// datas ISO válidas e fim > inicio — nada arbitrário vindo do cliente.
fn sanitizar_temporada_alta(v: &serde_json::Value) -> serde_json::Value {
    let janelas: Vec<serde_json::Value> = v
        .as_array()
        .into_iter()
        .flatten()
        .filter_map(|j| {
            let ini = j["inicio"]
                .as_str()
                .and_then(|s| NaiveDate::parse_from_str(s, "%Y-%m-%d").ok())?;
            let fim = j["fim"]
                .as_str()
                .and_then(|s| NaiveDate::parse_from_str(s, "%Y-%m-%d").ok())?;
            if fim <= ini {
                return None;
            }
            let rotulo = j["rotulo"]
                .as_str()
                .map(|s| s.trim().chars().take(60).collect::<String>())
                .filter(|s| !s.is_empty());
            Some(match rotulo {
                Some(r) => {
                    serde_json::json!({"inicio": ini.to_string(), "fim": fim.to_string(), "rotulo": r})
                }
                None => serde_json::json!({"inicio": ini.to_string(), "fim": fim.to_string()}),
            })
        })
        .collect();
    serde_json::Value::Array(janelas)
}
