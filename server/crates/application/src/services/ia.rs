//! AI Integration Hub — serviço de aplicação da Fase 1.
//!
//! O gateway (infra) resolve credenciais no cofre e devolve o adapter do
//! provedor; aqui ficam a orquestração do Model Registry, a telemetria
//! de uso (`ai_uso`) e a persistência das conversas — tudo admin-scoped.

use crate::actor::Ator;
use crate::dto::ia::IaGerarInput;
use crate::error::AppResult;
use clarituz_domain::entities::ia::{
    IaConversa, IaGeracao, IaGeracaoInput, IaMensagemRow, IaModelo, IaUsoNovo, IaUsoResumo,
    PROVEDORES_IA,
};
use clarituz_domain::entities::integracao::ProvedorIntegracao;
use clarituz_domain::ports::{
    IaConversaRepository, IaGateway, IaModeloRepository, IaUsoRepository,
};
use clarituz_domain::DomainError;
use std::sync::Arc;
use tracing::{info, warn};

pub struct IaService {
    gateway: Arc<dyn IaGateway>,
    modelos: Arc<dyn IaModeloRepository>,
    uso: Arc<dyn IaUsoRepository>,
    conversas: Arc<dyn IaConversaRepository>,
}

impl IaService {
    pub fn new(
        gateway: Arc<dyn IaGateway>,
        modelos: Arc<dyn IaModeloRepository>,
        uso: Arc<dyn IaUsoRepository>,
        conversas: Arc<dyn IaConversaRepository>,
    ) -> Self {
        Self {
            gateway,
            modelos,
            uso,
            conversas,
        }
    }

    fn provedor_ia(provedor: &str) -> AppResult<ProvedorIntegracao> {
        let p = ProvedorIntegracao::parse(provedor)
            .filter(|p| PROVEDORES_IA.contains(p))
            .ok_or_else(|| {
                DomainError::validacao(format!("{provedor} não é um provedor de IA do hub."))
            })?;
        Ok(p)
    }

    /// Sincroniza o Model Registry com o `GET /models` real do provedor
    /// — nunca inventa modelo: só entra o que a conta expõe.
    pub async fn sincronizar_modelos(
        &self,
        ator: &Ator,
        provedor: ProvedorIntegracao,
    ) -> AppResult<serde_json::Value> {
        ator.exigir_admin()?;
        let provedor = Self::provedor_ia(provedor.as_str())?;
        let adapter = self
            .gateway
            .provedor(provedor, false)
            .await?
            .ok_or_else(|| DomainError::regra("Credenciais do provedor não configuradas."))?;
        let lista = adapter.listar_modelos().await?;
        let n = self
            .modelos
            .registrar_observados(provedor.as_str(), &lista)
            .await?;
        info!(provedor = provedor.as_str(), modelos = n, ator = %ator.login,
              "ia: model registry sincronizado");
        Ok(serde_json::json!({
            "sincronizados": n,
            "capabilities": adapter.capabilities(),
        }))
    }

    pub async fn modelos(
        &self,
        ator: &Ator,
        provedor: Option<ProvedorIntegracao>,
    ) -> AppResult<Vec<IaModelo>> {
        ator.exigir_admin()?;
        Ok(self.modelos.listar(provedor.map(|p| p.as_str())).await?)
    }

    /// Custo/1M tokens editado pelo admin — alimenta a estimativa de
    /// custo de cada `ai_uso` (sem custo configurado, estima nada).
    pub async fn definir_custos(
        &self,
        ator: &Ator,
        id: i64,
        entrada: Option<rust_decimal::Decimal>,
        saida: Option<rust_decimal::Decimal>,
    ) -> AppResult<()> {
        ator.exigir_admin()?;
        self.modelos.definir_custos(id, entrada, saida).await?;
        Ok(())
    }

    /// Geração universal — resolve o adapter, executa e grava telemetria
    /// mesmo na falha (sucesso=false + erro). Quando `idconversa` vem,
    /// persiste o par usuário/assistente na conversa do funcionário.
    pub async fn gerar(&self, ator: &Ator, input: IaGerarInput) -> AppResult<IaGeracao> {
        ator.exigir_admin()?;
        let provedor = Self::provedor_ia(&input.provedor)?;
        let adapter = self
            .gateway
            .provedor(provedor, true)
            .await?
            .ok_or_else(|| DomainError::regra("Provedor de IA não configurado/habilitado."))?;

        if input.mensagens.is_empty() {
            return Err(DomainError::validacao("Envie ao menos uma mensagem.").into());
        }
        if input.mensagens.len() > 100 {
            return Err(DomainError::validacao("Máximo de 100 mensagens por chamada.").into());
        }

        // Modelo: explícito > modelo_padrao do cofre/config.
        let creds = self.gateway.credenciais(provedor, true).await?;
        let modelo = if input.modelo.is_empty() {
            creds
                .as_ref()
                .and_then(|c| c.modelo_padrao.clone())
                .unwrap_or_default()
        } else {
            input.modelo.clone()
        };
        if modelo.is_empty() {
            return Err(DomainError::validacao(
                "Informe o modelo — ou configure modelo_padrao na integração.",
            )
            .into());
        }

        let geracao_input = IaGeracaoInput {
            modelo: modelo.clone(),
            instrucoes: input.instrucoes.clone(),
            mensagens: input.mensagens.clone(),
            ferramentas: vec![],
            max_tokens: input.max_tokens,
            temperatura: input.temperatura,
        };

        // Custo estimado só quando o admin precificou o modelo no registry.
        let custos = self
            .modelos
            .custos(provedor.as_str(), &modelo)
            .await
            .unwrap_or(None);

        let idconversa = self.garantir_conversa(ator, &input).await?;

        let t0 = std::time::Instant::now();
        let resultado = adapter.gerar(&geracao_input).await;
        let latencia_ms = t0.elapsed().as_millis() as i32;

        let (geracao, erro) = match resultado {
            Ok(g) => (Some(g), None),
            Err(e) => (None, Some(e)),
        };

        // Estimativa: (tokens / 1M) × custo/1M — em USD, NUMERIC(12,8).
        let custo_estimado = match (&geracao, custos) {
            (Some(g), Some((ce, cs))) => Some(
                (rust_decimal::Decimal::from(g.prompt_tokens)
                    / rust_decimal::Decimal::from(1_000_000))
                    * ce
                    + (rust_decimal::Decimal::from(g.completion_tokens)
                        / rust_decimal::Decimal::from(1_000_000))
                        * cs,
            ),
            _ => None,
        };

        let uso = IaUsoNovo {
            idfuncionario: Some(ator.id),
            idconversa,
            provedor: provedor.as_str().into(),
            modelo: modelo.clone(),
            id_provedor: geracao.as_ref().and_then(|g| g.id_provedor.clone()),
            prompt_tokens: geracao
                .as_ref()
                .map(|g| g.prompt_tokens as i32)
                .unwrap_or(0),
            completion_tokens: geracao
                .as_ref()
                .map(|g| g.completion_tokens as i32)
                .unwrap_or(0),
            latencia_ms,
            custo_estimado_usd: custo_estimado,
            sucesso: geracao.is_some(),
            erro: erro.as_ref().map(|e| e.to_string()),
        };
        if let Err(e) = self.uso.registrar(&uso).await {
            warn!(erro = %e, "ia: falha ao gravar telemetria de uso");
        }

        // Conversa: persiste user + assistant na linha do tempo.
        if let Some(idconv) = idconversa {
            let ultima = input
                .mensagens
                .iter()
                .rev()
                .find(|m| m.papel == "user")
                .map(|m| m.conteudo.clone())
                .unwrap_or_default();
            let _ = self
                .conversas
                .adicionar_mensagem(idconv, "user", &ultima, None, None)
                .await;
            if let Some(g) = &geracao {
                let _ = self
                    .conversas
                    .adicionar_mensagem(
                        idconv,
                        "assistant",
                        &g.texto,
                        Some((g.prompt_tokens + g.completion_tokens) as i32),
                        None,
                    )
                    .await;
            }
        }

        match geracao {
            Some(g) => {
                info!(
                    provedor = provedor.as_str(),
                    modelo = %g.modelo,
                    tokens_in = g.prompt_tokens,
                    tokens_out = g.completion_tokens,
                    latencia_ms = g.latencia_ms,
                    ator = %ator.login,
                    "ia: geração concluída"
                );
                Ok(g)
            }
            None => Err(erro.unwrap().into()),
        }
    }

    /// Conversa existente do funcionário — `idconversa` Some valida
    /// posse (a conversa é do próprio funcionário e está ativa).
    async fn garantir_conversa(&self, ator: &Ator, input: &IaGerarInput) -> AppResult<Option<i64>> {
        match input.idconversa {
            Some(id) => {
                let c = self
                    .conversas
                    .buscar(id)
                    .await?
                    .filter(|c| c.idfuncionario == ator.id && c.ativa);
                if c.is_none() {
                    return Err(DomainError::nao_encontrado("Conversa não encontrada.").into());
                }
                Ok(Some(id))
            }
            None => Ok(None),
        }
    }

    pub async fn nova_conversa(
        &self,
        ator: &Ator,
        provedor: ProvedorIntegracao,
        modelo: &str,
        titulo: &str,
    ) -> AppResult<IaConversa> {
        ator.exigir_admin()?;
        let provedor = Self::provedor_ia(provedor.as_str())?;
        Ok(self
            .conversas
            .criar(ator.id, provedor.as_str(), modelo, titulo, "chat")
            .await?)
    }

    pub async fn minhas_conversas(&self, ator: &Ator) -> AppResult<Vec<IaConversa>> {
        ator.exigir_admin()?;
        Ok(self.conversas.do_funcionario(ator.id).await?)
    }

    pub async fn mensagens(&self, ator: &Ator, idconversa: i64) -> AppResult<Vec<IaMensagemRow>> {
        ator.exigir_admin()?;
        let c = self
            .conversas
            .buscar(idconversa)
            .await?
            .filter(|c| c.idfuncionario == ator.id)
            .ok_or_else(|| DomainError::nao_encontrado("Conversa não encontrada."))?;
        let _ = c;
        Ok(self.conversas.mensagens(idconversa).await?)
    }

    /// Painel de consumo do hub — agregado por provedor na janela.
    pub async fn resumo_uso(&self, ator: &Ator, dias: i64) -> AppResult<Vec<IaUsoResumo>> {
        ator.exigir_admin()?;
        Ok(self.uso.resumo(dias.clamp(1, 90)).await?)
    }
}
