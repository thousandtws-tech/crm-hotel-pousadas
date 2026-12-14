import type { Accommodation } from '../../core/models/accommodation.model';
import type { SearchAcomodacao } from '../../core/models/search.models';
import { centavos } from '../../core/utils/preco-reserva';
import { diffDays, formatDate, parseDate } from '../../core/services/search-periods';

export type OrdenacaoQuartos = 'preco' | 'categoria' | 'capacidade' | 'comodidades';

export interface FiltrosQuartos {
  categoria: string;
  capacidade: number;
  maximoReais: number | null;
  comodidade: string;
  ordem: OrdenacaoQuartos;
}

export const FILTROS_QUARTOS_INICIAIS: FiltrosQuartos = {
  categoria: '', capacidade: 0, maximoReais: null, comodidade: '', ordem: 'preco',
};

type Opção = { chave: string; nome: string };

interface QuartoResultado {
  acc: Accommodation;
  categoria: Opção;
  comodidades: Opção[];
  total: number | null;
  diaria: { min: number; max: number } | null;
  cotado: boolean;
}

const pt = new Intl.Collator('pt-BR', { sensitivity: 'base', numeric: true });

function chave(nome: string): string {
  return nome.trim().replace(/\s+/g, ' ').normalize('NFD').replace(/\p{M}/gu, '').toLowerCase();
}

function opcoes(items: Opção[]): Opção[] {
  return [...new Map(items.map((i) => [i.chave, i])).values()].sort((a, b) => pt.compare(a.nome, b.nome));
}

// Nightly figures are never reconstructed from the legacy average or advertised
// when a row is missing, duplicated, outside the period, or does not match the stay total.
export function faixaDiarias(cotacao: SearchAcomodacao, inicio: string, fim: string, total: number) {
  const start = parseDate(inicio);
  const end = parseDate(fim);
  const rows = cotacao.diarias;
  if (!start || !end || !rows?.length || rows.length !== diffDays(end, start)) return null;
  const dias = new Set<string>();
  let min = Infinity;
  let max = -Infinity;
  let soma = 0;
  for (const linha of rows) {
    const data = parseDate(linha.data);
    const valor = centavos(linha.valor);
    if (!data || formatDate(data) !== linha.data || linha.data < inicio || linha.data >= fim
        || dias.has(linha.data) || valor === null) return null;
    dias.add(linha.data);
    soma += valor;
    min = Math.min(min, valor);
    max = Math.max(max, valor);
  }
  return soma === total ? { min, max } : null;
}

export function catalogoReserva(quartos: Accommodation[], cotacoes: Record<string, SearchAcomodacao>,
                                inicio: string, fim: string) {
  // Count each physical room only once, even if a repeated CMS record arrives.
  const unidades = [...new Map(quartos.map((acc) => [acc.id, acc])).values()];
  const items: QuartoResultado[] = unidades.flatMap((acc) => {
    // The public catalog serializes actual PMS IDs as decimal strings. Its static
    // outage fallback uses `acc-N` and isn't available inventory or a CMS amenity source.
    if (!/^\d+$/.test(acc.id)) return [];
    const cotacao = cotacoes[acc.slug]?.id.toString() === acc.id ? cotacoes[acc.slug] : undefined;
    const total = centavos(cotacao?.valor_total);
    const nome = (acc.name || 'Outras acomodações').trim();
    return [{
      acc,
      categoria: { chave: chave(nome), nome },
      comodidades: opcoes(acc.amenities.map((a) => ({ chave: chave(a.name), nome: a.name.trim() }))
        .filter((a) => a.chave !== '')),
      total,
      cotado: !!cotacao,
      diaria: cotacao && total !== null ? faixaDiarias(cotacao, inicio, fim, total) : null,
    }];
  });
  return {
    items,
    categorias: opcoes(items.map((item) => item.categoria)),
    comodidades: opcoes(items.flatMap((item) => item.comodidades)),
    capacidades: [...new Set(items.map((item) => item.acc.guests).filter((n) => n > 0))].sort((a, b) => a - b),
  };
}

export function resultadosReserva(items: QuartoResultado[], filtros: FiltrosQuartos) {
  const maximo = centavos(filtros.maximoReais);
  const filtrados = items.filter((item) =>
    (!filtros.categoria || item.categoria.chave === filtros.categoria)
    && (!filtros.capacidade || item.acc.guests >= filtros.capacidade)
    && (!filtros.comodidade || item.comodidades.some((a) => a.chave === filtros.comodidade))
    && (maximo === null || (item.total !== null && item.total <= maximo)));
  const menorTotal = (item: QuartoResultado) => item.total ?? Number.MAX_SAFE_INTEGER;
  const porUnidade = (a: QuartoResultado, b: QuartoResultado) =>
    (a.acc.numero ?? Number.MAX_SAFE_INTEGER) - (b.acc.numero ?? Number.MAX_SAFE_INTEGER)
    || pt.compare(a.acc.slug, b.acc.slug);
  const ordenar = (a: QuartoResultado, b: QuartoResultado) => {
    if (filtros.ordem === 'preco') return menorTotal(a) - menorTotal(b) || porUnidade(a, b);
    if (filtros.ordem === 'capacidade') return b.acc.guests - a.acc.guests || menorTotal(a) - menorTotal(b) || porUnidade(a, b);
    if (filtros.ordem === 'comodidades') return b.comodidades.length - a.comodidades.length || menorTotal(a) - menorTotal(b) || porUnidade(a, b);
    return porUnidade(a, b);
  };
  const agrupar = (lista: QuartoResultado[]) => {
    const grupos = new Map<string, { categoria: Opção; itens: QuartoResultado[] }>();
    for (const item of lista) {
      const grupo = grupos.get(item.categoria.chave);
      if (grupo) grupo.itens.push(item);
      else grupos.set(item.categoria.chave, { categoria: item.categoria, itens: [item] });
    }
    return [...grupos.values()].map((grupo) => ({ ...grupo, itens: grupo.itens.sort(ordenar) }))
      .sort((a, b) => (filtros.ordem === 'categoria' ? 0
        : filtros.ordem === 'preco' ? menorTotal(a.itens[0]) - menorTotal(b.itens[0])
        : filtros.ordem === 'capacidade' ? b.itens[0].acc.guests - a.itens[0].acc.guests
        : b.itens[0].comodidades.length - a.itens[0].comodidades.length)
        || pt.compare(a.categoria.nome, b.categoria.nome));
  };
  const disponiveis = filtrados.filter((item) => item.total !== null);
  const indisponiveis = filtrados.filter((item) => item.total === null);
  return { disponiveis: agrupar(disponiveis), indisponiveis: agrupar(indisponiveis), total: disponiveis.length };
}
