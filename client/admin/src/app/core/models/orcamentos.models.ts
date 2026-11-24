// Modelos do módulo de orçamentos — proposta de hospedagem consultiva
// da recepção. Snapshot de preço: orçamento nunca bloqueia inventário.

export type OrcamentoModoPreco = 'pessoa_noite' | 'quarto_noite' | 'por_unidade';

export type OrcamentoStatus = 'rascunho' | 'enviado' | 'aceito' | 'expirado' | 'cancelado';

export interface Orcamento {
  id: number;
  /** Número sequencial exibido no PDF ("Nº 12"). */
  numero: number;
  titulo: string;
  destinatario: string | null;
  inicio: string;
  fim: string;
  noites: number;
  hospedes_total: number;
  quartos_total: number;
  pavimento: string | null;
  modo_preco: string;
  /** Decimal serializado como string pela API. */
  valor_unitario: string;
  total: string;
  inclui_cafe: boolean;
  condicoes: string | null;
  nota_acomodacoes: string | null;
  valido_ate: string | null;
  status: OrcamentoStatus;
  usuario_id: number | null;
  criado_em: string;
  atualizado_em: string;
  version: number;
}

export interface OrcamentoItem {
  id: number;
  orcamento_id: number;
  tipo_acomodacao_id: number | null;
  /** Rótulo da categoria (snapshot — ex.: "Standard"). */
  categoria: string;
  /** Rótulo de ocupação — ex.: "triplo". */
  ocupacao: string | null;
  quantidade: number;
  pessoas: number;
  ordem: number;
  /** Unidade física vinculada (modo `por_unidade`). */
  idacomodacao?: number | null;
  /** Total da estadia da linha (modo `por_unidade`). */
  valor?: string | null;
}

export interface OrcamentoItemInput {
  tipo_acomodacao_id?: number | null;
  categoria: string;
  ocupacao?: string | null;
  quantidade: number;
  pessoas: number;
  /** Unidade física vinculada — snapshot, não bloqueio. */
  idacomodacao?: number | null;
  /** Total da estadia da linha (modo `por_unidade`). */
  valor?: number | null;
}

export interface OrcamentoInput {
  titulo: string;
  destinatario?: string | null;
  inicio: string;
  fim: string;
  pavimento?: string | null;
  modo_preco?: OrcamentoModoPreco;
  /** R$/pessoa/noite ou R$/quarto/noite conforme `modo_preco`. */
  valor_unitario: number;
  /** Omitido → API calcula pelo modo (pessoas|quartos × noites × unit). */
  total?: number | null;
  inclui_cafe?: boolean;
  condicoes?: string | null;
  nota_acomodacoes?: string | null;
  valido_ate?: string | null;
  itens: OrcamentoItemInput[];
}

export interface OrcamentoItemCotacao {
  tipo_acomodacao_id: number;
  quantidade: number;
}

export interface OrcamentoCotacaoQuery {
  inicio: string;
  fim: string;
  itens?: OrcamentoItemCotacao[];
}

export interface CategoriaLivre {
  tipo_acomodacao_id: number;
  categoria: string;
  /** Quartos livres da categoria no período. */
  livres: number;
}

export interface DisponibilidadeCategoria {
  tipo_acomodacao_id: number;
  categoria: string;
  livres: number;
  pedidos: number;
  atende: boolean;
}

export interface OrcamentoCotacaoResponse {
  inicio: string;
  fim: string;
  noites: number;
  categorias_livres: CategoriaLivre[];
  verificacao: DisponibilidadeCategoria[];
  /** Todas as unidades ativas com preço resolvido — pré-vínculo
   *  do modo `por_unidade` (soma automática). */
  unidades: UnidadeCotacao[];
}

/** Unidade física cotável — `livre` da disponibilidade, `valor_estadia`
 *  resolvido pela tarifa vigente na capacidade cheia. */
export interface UnidadeCotacao {
  acomodacao_id: number;
  nome: string;
  numero: number;
  andar: number;
  capacidade: number;
  tipo_acomodacao_id: number | null;
  categoria: string;
  livre: boolean;
  /** Decimal serializado como string pela API. */
  valor_estadia: string;
  diaria: string;
}

export interface OrcamentoDetalhe {
  orcamento: Orcamento;
  itens: OrcamentoItem[];
}
