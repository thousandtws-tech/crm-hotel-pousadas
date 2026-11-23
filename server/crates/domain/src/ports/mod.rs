//! Ports — contratos de saída do domínio (Hexagonal Architecture).
//!
//! Cada método expressa uma *operação de negócio*, não um CRUD nu: as
//! implementações executam a transação completa (entidade + efeitos
//! colaterais atômicos como `log`, `consumo`, movimentos de estoque).

pub mod alertas;
pub mod auth;
pub mod cafe;
pub mod caixa;
pub mod catalogo;
pub mod cms;
pub mod compras;
pub mod comunicacao;
pub mod contrato;
pub mod distribuicao;
pub mod estoque;
pub mod eventos;
pub mod fiscal;
pub mod google;
pub mod ia;
pub mod impressao;
pub mod integracoes;
pub mod operacao;
pub mod operadora;
pub mod orcamento;
pub mod pagamentos;
pub mod pdv;
pub mod pessoas;
pub mod preditivo;
pub mod reserva;
pub mod storage;
pub mod suporte;
pub mod tesouraria;

pub use alertas::*;
pub use auth::*;
pub use cafe::*;
pub use caixa::*;
pub use catalogo::*;
pub use cms::*;
pub use compras::*;
pub use comunicacao::*;
pub use contrato::*;
pub use distribuicao::*;
pub use estoque::*;
pub use eventos::*;
pub use fiscal::*;
pub use google::*;
pub use ia::*;
pub use impressao::*;
pub use integracoes::*;
pub use operacao::*;
pub use operadora::*;
pub use orcamento::*;
pub use pagamentos::*;
pub use pdv::*;
pub use pessoas::*;
pub use reserva::*;
pub use storage::*;
pub use suporte::*;
pub use tesouraria::*;
pub mod verificacao;
pub use verificacao::*;
