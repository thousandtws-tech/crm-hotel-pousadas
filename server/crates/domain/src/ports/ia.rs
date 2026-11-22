//! Ports do AI Integration Hub — o domínio define os contratos, a
//! infraestrutura implementa os adapters (OpenAI, Anthropic, xAI) e a
//! resolução de credenciais no cofre. Segue o mesmo desenho do
//! `ComunicacaoResolver`: credencial nunca sai do cofre pra fora da borda.

use async_trait::async_trait;
use std::sync::Arc;

use crate::entities::ia::{
    CredenciaisIa, IaConversa, IaGeracao, IaGeracaoInput, IaMensagemRow, IaModelo, IaModeloInfo,
    IaUsoNovo, IaUsoResumo,
};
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
    ) -> Result<i64, DomainError>;
}
