import { describe, expect, it } from 'vitest';
import type { Accommodation } from '../../core/models/accommodation.model';
import type { SearchAcomodacao } from '../../core/models/search.models';
import { catalogoReserva, faixaDiarias, FILTROS_QUARTOS_INICIAIS, resultadosReserva } from './booking-catalog';

const inicio = '2026-12-12';
const fim = '2026-12-14';
const room = (id: number, name: string, guests = 2, amenities: string[] = []): Accommodation => ({
  id: String(id), slug: `q-${id}`, numero: id, name, guests,
  amenities: amenities.map((name, i) => ({ name, id: String(i), icon: 'check' })),
  subtitle: '', description: '', shortDescription: '', priceLabel: '', beds: '', view: '', floor: '',
  coverImage: '', images: [], bathrooms: 1, featured: false, order: 0,
});
const quote = (room: Accommodation, preco: string, other = preco): SearchAcomodacao => ({
  id: Number(room.id), slug: room.slug, nome: room.name, numero: room.numero!, capacidade: room.guests,
  valor: '1.00', valor_total: ((Number(preco) * 100 + Number(other) * 100) / 100).toFixed(2),
  diarias: [{ data: inicio, valor: preco }, { data: '2026-12-13', valor: other }],
});

describe('catalogo público da reserva', () => {
  const std = room(2, 'Standard', 2, ['Frigobar', 'Café da manhã']);
  const stdBarato = room(1, 'STANDARD');
  const familia = room(3, 'Família', 4, ['Ar-condicionado']);
  const king = room(4, 'King', 2);
  const fallback = { ...room(99, 'Ilustrativo', 4, ['Promoção fantasma']), id: 'acc-1' };
  const catalog = () => catalogoReserva([king, std, stdBarato, familia, fallback], {
    [std.slug]: quote(std, '450.00', '350.00'),
    [stdBarato.slug]: quote(stdBarato, '360.00'),
    [familia.slug]: quote(familia, '420.00'),
    [king.slug]: { ...quote(king, '200.00'), id: 999 },
  }, inicio, fim);

  it('agrupa pelo nome da categoria sem misturar indisponíveis nem contar fallback', () => {
    const { items, comodidades } = catalog();
    const r = resultadosReserva(items, FILTROS_QUARTOS_INICIAIS);
    expect(r.total).toBe(3);
    expect(r.disponiveis.map((g) => g.categoria.chave)).toEqual(['standard', 'familia']);
    expect(r.disponiveis[0].itens.map((i) => i.acc.id)).toEqual(['1', '2']);
    expect(r.indisponiveis[0].itens.map((i) => i.acc.id)).toEqual(['4']);
    expect(comodidades.map((c) => c.nome)).not.toContain('Promoção fantasma');
  });

  it('conta só a unidade física disponível pelas duas noites e não duplica registro do catálogo', () => {
    // O motor só retorna C no período inteiro: A/B podem estar livres em noites diferentes.
    const a = room(6, 'Standard'), b = room(7, 'Standard'), c = room(8, 'Standard');
    const quartos = [a, b, c, { ...c }];
    const busca = catalogoReserva(quartos, { [c.slug]: quote(c, '350.00') }, inicio, fim);
    const r = resultadosReserva(busca.items, FILTROS_QUARTOS_INICIAIS);
    expect(r.total).toBe(1);
    expect(r.disponiveis[0].itens.map(i => i.acc.id)).toEqual(['8']);
    expect(r.indisponiveis[0].itens.map(i => i.acc.id)).toEqual(['6', '7']);
    const reconsulta = catalogoReserva(quartos, {}, inicio, fim);
    expect(resultadosReserva(reconsulta.items, FILTROS_QUARTOS_INICIAIS).total).toBe(0);
  });

  it('ordena por categoria e capacidade sem trazer indisponíveis para cima', () => {
    const { items } = catalog();
    expect(resultadosReserva(items, { ...FILTROS_QUARTOS_INICIAIS, ordem: 'categoria' }).disponiveis.map(g => g.categoria.chave)).toEqual(['familia', 'standard']);
    expect(resultadosReserva(items, { ...FILTROS_QUARTOS_INICIAIS, ordem: 'capacidade' }).disponiveis[0].categoria.chave).toBe('familia');
    expect(resultadosReserva(items, { ...FILTROS_QUARTOS_INICIAIS, ordem: 'comodidades' }).disponiveis[0].itens[0].acc.id).toBe('2');
  });

  it('combina comodidade real, categoria, capacidade e teto da estadia em centavos', () => {
    const { items } = catalog();
    const filtros = { ...FILTROS_QUARTOS_INICIAIS, comodidade: 'cafe da manha', categoria: 'standard', capacidade: 2, maximoReais: 800 };
    expect(resultadosReserva(items, filtros).disponiveis[0].itens[0].acc.id).toBe('2');
    expect(resultadosReserva(items, { ...filtros, maximoReais: 799.99 }).total).toBe(0);
    expect(resultadosReserva(items, { ...filtros, capacidade: 3 }).total).toBe(0);
    expect(resultadosReserva(items, { ...filtros, categoria: 'familia' }).total).toBe(0);
  });

  it('usa a faixa real e não a média; omite faixa inconsistente, duplicada ou faltante', () => {
    const q = quote(std, '450.00', '350.00');
    expect(faixaDiarias(q, inicio, fim, 80000)).toEqual({ min: 35000, max: 45000 });
    expect(faixaDiarias(q, inicio, fim, 80001)).toBeNull();
    expect(faixaDiarias({ ...q, diarias: [q.diarias![0], q.diarias![0]] }, inicio, fim, 80000)).toBeNull();
    expect(faixaDiarias({ ...q, diarias: undefined }, inicio, fim, 80000)).toBeNull();
    expect(faixaDiarias({ ...q, diarias: [{ data: '2026-12-14', valor: '450.00' }, q.diarias![1]] }, inicio, fim, 80000)).toBeNull();
  });
});
