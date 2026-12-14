export interface EstoqueQuarto {
  id: number;
  nome: string;
  numero: number;
  faltando: number;
}

export interface EstoqueQuartoItem {
  id: number;
  nome: string;
  saldo: number | null;
  meta: number | null;
}

export type TipoEstoqueQuarto = 'reposicao' | 'consumo' | 'perda' | 'transferencia' | 'conferencia';

export interface EstoqueQuartoMovimento {
  operacao: string;
  item: string;
  tipo: TipoEstoqueQuarto;
  delta: number;
  quantidade: number;
  outro_quarto: string | null;
  motivo: string;
  responsavel: string;
  criado_em: string;
}

export interface EntradaEstoqueQuarto {
  operacao: string;
  iditem: number;
  iddestino: number | null;
  tipo: TipoEstoqueQuarto;
  quantidade: number;
  motivo: string;
}
