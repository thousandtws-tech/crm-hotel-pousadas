//! Casos de uso de funcionários — módulo administrativo (nivel = 1).

use crate::actor::Ator;
use crate::dto::{FuncionarioInput, FuncionarioUpdate, RegistroInput};
use crate::error::AppResult;
use crate::services::CargosService;
use clarituz_domain::entities::Funcionario;
use clarituz_domain::enums::NivelAcesso;
use clarituz_domain::ports::{
    AtualizaFuncionario, FuncionarioRepository, NovoFuncionario, PasswordHasher,
};
use clarituz_domain::value_objects::Cpf;
use clarituz_domain::DomainError;
use clarituz_shared::{Page, PageParams};
use std::sync::Arc;

pub struct FuncionarioService {
    repo: Arc<dyn FuncionarioRepository>,
    hasher: Arc<dyn PasswordHasher>,
    cargos: Arc<CargosService>,
}

impl FuncionarioService {
    pub fn new(
        repo: Arc<dyn FuncionarioRepository>,
        hasher: Arc<dyn PasswordHasher>,
        cargos: Arc<CargosService>,
    ) -> Self {
        Self {
            repo,
            hasher,
            cargos,
        }
    }

    pub async fn buscar(&self, id: i64) -> AppResult<Funcionario> {
        self.repo
            .buscar(id)
            .await?
            .ok_or_else(|| DomainError::nao_encontrado("Funcionário não encontrado.").into())
    }

    pub async fn listar(
        &self,
        apenas_ativos: bool,
        page: PageParams,
    ) -> AppResult<Page<Funcionario>> {
        self.repo
            .listar(page, apenas_ativos, false)
            .await
            .map_err(Into::into)
    }

    pub async fn listar_contas(
        &self,
        ator: &Ator,
        apenas_ativos: bool,
        page: PageParams,
    ) -> AppResult<Page<Funcionario>> {
        ator.exigir_gerencial()?;
        Ok(self
            .repo
            .listar(page, apenas_ativos, ator.is_admin())
            .await?)
    }

    /// Cadastro — restrito a administradores.
    pub async fn criar(&self, ator: &Ator, input: FuncionarioInput) -> AppResult<Funcionario> {
        self.criar_com_perfil(ator, input, false).await
    }

    pub async fn criar_contador(
        &self,
        ator: &Ator,
        input: RegistroInput,
    ) -> AppResult<Funcionario> {
        self.criar_com_perfil(
            ator,
            FuncionarioInput {
                nome: input.nome,
                login: input.login,
                senha: input.senha.trim().to_owned(),
                cpf: None,
                data_nascimento: None,
                nivel: NivelAcesso::Contador.as_i16(),
                cargo_id: None,
            },
            true,
        )
        .await
    }

    async fn criar_com_perfil(
        &self,
        ator: &Ator,
        input: FuncionarioInput,
        contador: bool,
    ) -> AppResult<Funcionario> {
        ator.exigir_admin()?;

        let nome = input.nome.trim();
        let login = input.login.trim().to_lowercase();
        if nome.is_empty() || login.is_empty() {
            return Err(DomainError::validacao("Nome e login são obrigatórios.").into());
        }
        if input.senha.len() < 8 {
            return Err(DomainError::validacao("Senha deve ter ao menos 8 caracteres.").into());
        }
        if input.cargo_id.is_none() && input.nivel < 1 {
            return Err(DomainError::validacao("Nível de acesso inválido.").into());
        }
        let (cargo_id, nivel) = self.cargos.resolver(input.cargo_id, input.nivel).await?;
        if (nivel == NivelAcesso::Contador.as_i16()) != contador {
            return Err(DomainError::validacao("Use o cadastro de acesso contábil.").into());
        }
        let cpf = match input
            .cpf
            .as_deref()
            .map(str::trim)
            .filter(|s| !s.is_empty())
        {
            Some(raw) => Some(Cpf::new(raw)?.digits().to_string()),
            None => None,
        };
        if self.repo.login_em_uso(&login, 0).await? {
            return Err(DomainError::conflito(format!("Login {login} em uso.")).into());
        }

        let novo = NovoFuncionario {
            nome: nome.to_string(),
            login: login.clone(),
            senha_hash: self.hasher.hash(&input.senha)?,
            cpf,
            data_nascimento: input.data_nascimento,
            nivel,
            cargo_id,
            ativo: true,
        };
        let log = ator.log(
            "cadastro",
            format!("Cadastrou o funcionário '{login}' (nível {nivel})"),
            "funcionario",
            0,
            None,
        );
        Ok(self.repo.criar(&novo, log).await?)
    }

    pub async fn atualizar(
        &self,
        ator: &Ator,
        id: i64,
        input: FuncionarioUpdate,
    ) -> AppResult<Funcionario> {
        ator.exigir_admin()?;
        let atual = self.buscar(id).await?;

        let login = input.login.map(|l| l.trim().to_lowercase());
        if let Some(l) = &login {
            if l.is_empty() {
                return Err(DomainError::validacao("Login inválido.").into());
            }
            if self.repo.login_em_uso(l, id).await? {
                return Err(DomainError::conflito(format!("Login {l} em uso.")).into());
            }
        }

        let senha_hash = match input
            .senha
            .as_deref()
            .map(str::trim)
            .filter(|s| !s.is_empty())
        {
            Some(s) if s.len() < 8 => {
                return Err(DomainError::validacao("Senha deve ter ao menos 8 caracteres.").into())
            }
            Some(s) => Some(self.hasher.hash(s)?),
            None => None,
        };

        let cpf = match input
            .cpf
            .as_deref()
            .map(str::trim)
            .filter(|s| !s.is_empty())
        {
            Some(raw) => Some(Cpf::new(raw)?.digits().to_string()),
            None => None,
        };

        // Troca de cargo rebaixa/promove o acesso — o nível derivado do cargo
        // vence um `nivel` solto enviado junto no payload. `nivel` legado sem
        // cargo cai no cargo-base correspondente, mantendo os dois em sincronia.
        let (cargo_id, nivel) = match input.cargo_id {
            Some(cid) => {
                let (cid, n) = self.cargos.resolver(Some(cid), 0).await?;
                (Some(cid), Some(n))
            }
            None => match input.nivel {
                Some(n) => {
                    let (cid, n) = self.cargos.resolver(None, n).await?;
                    (Some(cid), Some(n))
                }
                None => (None, None),
            },
        };
        if let Some(nivel) = nivel {
            let contador = NivelAcesso::Contador.as_i16();
            if (nivel == contador) != (atual.nivel == contador) {
                return Err(DomainError::validacao(
                    "O perfil contábil é separado das contas operacionais.",
                )
                .into());
            }
        }

        let dados = AtualizaFuncionario {
            nome: input
                .nome
                .map(|n| n.trim().to_string())
                .filter(|n| !n.is_empty()),
            login,
            cpf,
            data_nascimento: input.data_nascimento,
            nivel,
            cargo_id,
            senha_hash,
            version: input.version,
        };
        let log = ator.log(
            "edição",
            format!("Editou o funcionário Nº{id}"),
            "funcionario",
            id,
            None,
        );
        Ok(self.repo.atualizar(id, &dados, log).await?)
    }

    pub async fn definir_ativo(&self, ator: &Ator, id: i64, ativo: bool) -> AppResult<Funcionario> {
        ator.exigir_admin()?;
        if id == ator.id && !ativo {
            return Err(DomainError::regra("Não é possível desativar o próprio usuário.").into());
        }
        self.buscar(id).await?;
        let acao = if ativo { "ativação" } else { "desativação" };
        let log = ator.log(
            acao,
            format!("{acao} do funcionário Nº{id}"),
            "funcionario",
            id,
            None,
        );
        Ok(self.repo.definir_ativo(id, ativo, log).await?)
    }

    /// Exclui o funcionário em definitivo — vedado excluir a si mesmo e
    /// vedado quando há histórico de ações/reservas (o repo devolve 409).
    pub async fn remover(&self, ator: &Ator, id: i64) -> AppResult<()> {
        ator.exigir_admin()?;
        if id == ator.id {
            return Err(DomainError::regra("Não é possível excluir o próprio usuário.").into());
        }
        let log = ator.log(
            "remoção",
            format!("Removeu o funcionário Nº{id}"),
            "funcionario",
            id,
            None,
        );
        Ok(self.repo.remover(id, log).await?)
    }
}
