//! Orçamentos — proposta de hospedagem consultiva da recepção.
//!
//! Regra central: orçamento NUNCA bloqueia inventário — itens são
//! categoria + quantidade, e a verificação de vagas é leitura pura
//! sobre `disponibilidade`. Preço é snapshot informado pela recepção
//! (condição comercial do grupo) — não deriva de tarifa.

use std::collections::HashMap;
use std::sync::Arc;

use chrono::Utc;
use rust_decimal::Decimal;

use crate::actor::Ator;
use crate::dto::{
    CategoriaLivre, DisponibilidadeCategoria, OrcamentoCotacaoQuery, OrcamentoCotacaoResponse,
    OrcamentoInput, OrcamentoStatusInput, UnidadeCotacao,
};
use crate::error::AppResult;
use crate::services::orcamento_pdf;
use clarituz_domain::entities::{Orcamento, OrcamentoItem};
use clarituz_domain::error::DomainError;
use clarituz_domain::ports::{
    AcomodacaoRepository, NovoOrcamento, NovoOrcamentoItem, OrcamentoRepository, ReservaRepository,
    TipoAcomodacaoRepository,
};
use clarituz_domain::value_objects::PeriodoEstadia;
use clarituz_shared::{money, Page, PageParams};

pub struct OrcamentoService {
    repo: Arc<dyn OrcamentoRepository>,
    reservas: Arc<dyn ReservaRepository>,
    tipos: Arc<dyn TipoAcomodacaoRepository>,
    acomodacoes: Arc<dyn AcomodacaoRepository>,
}

const STATUS_VALIDOS: &[&str] = &["rascunho", "enviado", "aceito", "expirado", "cancelado"];
const MODOS: &[&str] = &["pessoa_noite", "quarto_noite", "por_unidade"];

impl OrcamentoService {
    pub fn new(
        repo: Arc<dyn OrcamentoRepository>,
        reservas: Arc<dyn ReservaRepository>,
        tipos: Arc<dyn TipoAcomodacaoRepository>,
        acomodacoes: Arc<dyn AcomodacaoRepository>,
    ) -> Self {
        Self {
            repo,
            reservas,
            tipos,
            acomodacoes,
        }
    }

    /// Vagas por categoria no período — leitura pura (não reserva nada).
    pub async fn cotacao(&self, q: OrcamentoCotacaoQuery) -> AppResult<OrcamentoCotacaoResponse> {
        if q.fim <= q.inicio {
            return Err(DomainError::validacao("A saída precisa ser depois da entrada.").into());
        }
        let periodo = PeriodoEstadia::new(q.inicio, q.fim)?;
        let livres = self
            .reservas
            .disponibilidade(periodo, None, None, None)
            .await?;
        let tipos = self.tipos.listar(true).await?;

        // Conta unidades livres por categoria (pousada completa conta 1
        // unidade no tipo dela — abrange_todas já bloqueia as demais).
        let mut por_tipo: HashMap<i64, i32> = HashMap::new();
        for a in &livres {
            if let Some(t) = a.idtipo_acomodacao {
                *por_tipo.entry(t).or_default() += 1;
            }
        }
        let categorias_livres = tipos
            .iter()
            .map(|t| CategoriaLivre {
                tipo_acomodacao_id: t.id,
                categoria: t.nome.clone(),
                livres: por_tipo.get(&t.id).copied().unwrap_or(0),
            })
            .filter(|c| c.livres > 0)
            .collect();

        let verificacao = q
            .itens
            .iter()
            .map(|it| {
                let livres_t = por_tipo.get(&it.tipo_acomodacao_id).copied().unwrap_or(0);
                DisponibilidadeCategoria {
                    tipo_acomodacao_id: it.tipo_acomodacao_id,
                    categoria: tipos
                        .iter()
                        .find(|t| t.id == it.tipo_acomodacao_id)
                        .map_or_else(|| "—".into(), |t| t.nome.clone()),
                    livres: livres_t,
                    pedidos: it.quantidade,
                    atende: livres_t >= it.quantidade,
                }
            })
            .collect();

        let unidades = self.unidades_cotacao(periodo, &livres, &tipos).await?;

        Ok(OrcamentoCotacaoResponse {
            inicio: q.inicio,
            fim: q.fim,
            noites: (q.fim - q.inicio).num_days() as i32,
            categorias_livres,
            verificacao,
            unidades,
        })
    }

    /// Todas as unidades ativas com flag `livre` no período e preço de
    /// estadia resolvido na capacidade cheia — pré-vínculo do formulário
    /// (`por_unidade`). Leitura pura; nada é reservado.
    async fn unidades_cotacao(
        &self,
        periodo: PeriodoEstadia,
        livres: &[clarituz_domain::queries::AcomodacaoDisponivel],
        tipos: &[clarituz_domain::entities::TipoAcomodacao],
    ) -> AppResult<Vec<UnidadeCotacao>> {
        let page = self
            .acomodacoes
            .listar(
                true,
                PageParams {
                    page: 1,
                    per_page: 200,
                },
            )
            .await?;
        let livres_ids: std::collections::HashSet<i64> = livres.iter().map(|a| a.id).collect();
        let noites = (periodo.saida - periodo.entrada).num_days().max(1);

        // precos_estadia resolve UM número de hóspedes por chamada —
        // agrupa unidades por capacidade (poucos valores distintos) e mescla.
        let mut por_capacidade: HashMap<i32, Vec<i64>> = HashMap::new();
        for a in &page.items {
            por_capacidade.entry(a.capacidade).or_default().push(a.id);
        }
        let mut precos: HashMap<i64, Decimal> = HashMap::new();
        for (hospedes, ids) in por_capacidade {
            precos.extend(
                self.reservas
                    .precos_estadia(periodo, hospedes, &ids)
                    .await?,
            );
        }

        let mut unidades: Vec<UnidadeCotacao> = page
            .items
            .iter()
            .map(|a| {
                let valor_estadia = money::round2(
                    precos
                        .get(&a.id)
                        .copied()
                        .unwrap_or_else(|| a.valor * Decimal::from(noites)),
                );
                UnidadeCotacao {
                    acomodacao_id: a.id,
                    nome: a.nome.clone(),
                    numero: a.numero,
                    andar: a.andar,
                    capacidade: a.capacidade,
                    tipo_acomodacao_id: a.idtipo_acomodacao,
                    categoria: a
                        .idtipo_acomodacao
                        .and_then(|t| tipos.iter().find(|x| x.id == t))
                        .map_or_else(|| "—".into(), |t| t.nome.clone()),
                    livre: livres_ids.contains(&a.id),
                    valor_estadia,
                    diaria: money::round2(valor_estadia / Decimal::from(noites)),
                }
            })
            .collect();
        // Livres primeiro, depois por andar/número — a recepção vê o que
        // pode vender em cima.
        unidades.sort_by(|a, b| {
            b.livre
                .cmp(&a.livre)
                .then(a.andar.cmp(&b.andar))
                .then(a.numero.cmp(&b.numero))
        });
        Ok(unidades)
    }

    /// Cria a proposta — snapshot dos valores cotados.
    pub async fn criar(&self, ator: &Ator, input: OrcamentoInput) -> AppResult<Orcamento> {
        if input.fim <= input.inicio {
            return Err(DomainError::validacao("A saída precisa ser depois da entrada.").into());
        }
        if input.titulo.trim().is_empty() {
            return Err(DomainError::validacao("Informe o título da proposta.").into());
        }
        if input.itens.is_empty() {
            return Err(DomainError::validacao("Adicione ao menos uma acomodação.").into());
        }
        let modo = input
            .modo_preco
            .clone()
            .unwrap_or_else(|| "pessoa_noite".into());
        if !MODOS.contains(&modo.as_str()) {
            return Err(DomainError::validacao("Modo de preço inválido.").into());
        }
        let por_unidade = modo == "por_unidade";
        if !por_unidade && input.valor_unitario <= Decimal::ZERO {
            return Err(DomainError::validacao("Informe o valor unitário.").into());
        }
        let noites = (input.fim - input.inicio).num_days() as i32;
        if noites > 365 {
            return Err(DomainError::validacao("Período excede um ano.").into());
        }
        let hospedes_total: i32 = input.itens.iter().map(|i| i.pessoas).sum();
        let quartos_total: i32 = input.itens.iter().map(|i| i.quantidade).sum();
        if hospedes_total <= 0 || quartos_total <= 0 {
            return Err(DomainError::validacao("Informe quartos e pessoas.").into());
        }
        for it in &input.itens {
            if it.categoria.trim().is_empty() {
                return Err(DomainError::validacao("Informe a categoria de cada item.").into());
            }
            if it.quantidade <= 0 || it.pessoas <= 0 {
                return Err(
                    DomainError::validacao("Quantidade e pessoas devem ser positivas.").into(),
                );
            }
            if por_unidade && it.valor.unwrap_or(Decimal::ZERO) <= Decimal::ZERO {
                return Err(DomainError::validacao(
                    "Informe o valor de cada acomodação selecionada.",
                )
                .into());
            }
        }
        // por_unidade: total = soma dos itens; `valor_unitario` grava a
        // soma das diárias por noite (exibida como "diárias/noite").
        let total = input.total.unwrap_or_else(|| match modo.as_str() {
            "por_unidade" => input
                .itens
                .iter()
                .map(|i| i.valor.unwrap_or(Decimal::ZERO))
                .sum(),
            "quarto_noite" => input.valor_unitario * Decimal::from(quartos_total * noites),
            _ => input.valor_unitario * Decimal::from(hospedes_total * noites),
        });
        if total <= Decimal::ZERO {
            return Err(DomainError::validacao("Total inválido.").into());
        }
        let valor_unitario = if por_unidade {
            money::round2(total / Decimal::from(noites))
        } else {
            input.valor_unitario
        };

        let numero = self.repo.proximo_numero().await?;
        let novo = NovoOrcamento {
            numero,
            titulo: input.titulo.trim().to_string(),
            destinatario: input.destinatario,
            inicio: input.inicio,
            fim: input.fim,
            noites,
            hospedes_total,
            quartos_total,
            pavimento: input.pavimento,
            modo_preco: modo,
            valor_unitario,
            total,
            inclui_cafe: input.inclui_cafe.unwrap_or(true),
            condicoes: input.condicoes,
            nota_acomodacoes: input.nota_acomodacoes,
            valido_ate: input.valido_ate,
            usuario_id: Some(ator.id),
            itens: input
                .itens
                .iter()
                .enumerate()
                .map(|(i, it)| NovoOrcamentoItem {
                    tipo_acomodacao_id: it.tipo_acomodacao_id,
                    categoria: it.categoria.trim().to_string(),
                    ocupacao: it.ocupacao.clone(),
                    quantidade: it.quantidade,
                    pessoas: it.pessoas,
                    ordem: i as i32,
                    idacomodacao: it.idacomodacao,
                    valor: it.valor,
                })
                .collect(),
        };
        let log = ator.log(
            "criacao",
            format!(
                "Emitiu orçamento Nº{numero} \"{}\" — {} a {}, {} hóspedes, total R$ {total}",
                novo.titulo, novo.inicio, novo.fim, novo.hospedes_total
            ),
            "orcamento",
            numero,
            None,
        );
        Ok(self.repo.criar(&novo, log).await?)
    }

    pub async fn listar(&self, page: PageParams) -> AppResult<Page<Orcamento>> {
        Ok(self.repo.listar(page).await?)
    }

    pub async fn buscar(&self, id: i64) -> AppResult<(Orcamento, Vec<OrcamentoItem>)> {
        let o = self
            .repo
            .buscar(id)
            .await?
            .ok_or_else(|| DomainError::nao_encontrado("Orçamento não encontrado."))?;
        let itens = self.repo.itens(id).await?;
        Ok((o, itens))
    }

    /// PDF da proposta — marca como enviado quando rascunho.
    pub async fn pdf(&self, ator: &Ator, id: i64) -> AppResult<(Vec<u8>, i64)> {
        let (o, itens) = self.buscar(id).await?;
        let bytes = orcamento_pdf::orcamento_pdf(&o, &itens)?;
        if o.status == "rascunho" {
            let log = ator.log(
                "envio",
                format!("Gerou PDF do orçamento Nº{}", o.numero),
                "orcamento",
                o.id,
                None,
            );
            let _ = self.repo.atualizar_status(id, "enviado", log).await;
        }
        Ok((bytes, o.numero))
    }

    pub async fn atualizar_status(
        &self,
        ator: &Ator,
        id: i64,
        input: OrcamentoStatusInput,
    ) -> AppResult<()> {
        if !STATUS_VALIDOS.contains(&input.status.as_str()) {
            return Err(DomainError::validacao("Status inválido.").into());
        }
        self.buscar(id).await?;
        let log = ator.log(
            "status",
            format!("Orçamento Nº{id} → {}", input.status),
            "orcamento",
            id,
            None,
        );
        Ok(self.repo.atualizar_status(id, &input.status, log).await?)
    }

    /// Expira propostas vencidas — chamável por job futuro; idempotente.
    pub async fn expirar_vencidos(&self) -> AppResult<u64> {
        let hoje = Utc::now().date_naive();
        // listagem paginada simples — volume de orçamentos é pequeno
        let page = self
            .repo
            .listar(PageParams {
                page: 1,
                per_page: 200,
            })
            .await?;
        let mut n = 0u64;
        for o in page.items {
            if o.status == "rascunho" || o.status == "enviado" {
                if let Some(v) = o.valido_ate {
                    if v < hoje {
                        let log = clarituz_domain::entities::NovoLog {
                            idfuncionario: None,
                            acao: "expiracao".into(),
                            obs: format!("Orçamento Nº{} expirou em {}", o.numero, v),
                            tabela: "orcamento",
                            idtabela: o.id,
                            dados: None,
                        };
                        if self
                            .repo
                            .atualizar_status(o.id, "expirado", log)
                            .await
                            .is_ok()
                        {
                            n += 1;
                        }
                    }
                }
            }
        }
        Ok(n)
    }
}
