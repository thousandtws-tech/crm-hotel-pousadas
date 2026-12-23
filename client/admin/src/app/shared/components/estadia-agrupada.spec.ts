import { describe, it, expect } from 'vitest';
import type { ReservaResumo } from '@core/models/reservas.models';
import { agruparEstadias, consolidar } from './estadia-agrupada';

const quarto = (id: number, dados: Partial<ReservaResumo> = {}) =>
  ({
    id,
    idcliente: 1,
    cliente_nome: 'Titular',
    status: 'p',
    entradaprevista: '2027-01-21',
    saidaprevista: '2027-01-25',
    ...dados,
  }) as ReservaResumo;

describe('Estadias', () => {
  it('agrupa o titular e datas exatas, preservando os números individuais', () => {
    const grupos = agruparEstadias([quarto(6), quarto(5), quarto(4), quarto(4)]);
    expect(grupos.map((g) => g.map((q) => q.id))).toEqual([[6, 5, 4]]);
  });
  it('separa homônimos, cancelamentos e datas diferentes', () => {
    expect(
      agruparEstadias([
        quarto(1),
        quarto(2, { idcliente: 2 }),
        quarto(3, { status: 'c' }),
        quarto(4, { saidaprevista: '2027-01-26' }),
        quarto(5, { status: 'c' }),
      ]),
    ).toHaveLength(5);
  });
  it('soma centavos sem usar o crédito de um quarto para quitar outro', () => {
    expect(
      consolidar([
        { total_reserva: '100.10', total_pago: 110, saldo: 0 },
        { total_reserva: 100.2, total_pago: 50.1, saldo: '50.10' },
      ]),
    ).toEqual({ total: 200.3, pago: 160.1, saldo: 50.1 });
  });
  it('impede saldo parcial em caso de falha', () => {
    expect(() =>
      consolidar([{ total_reserva: '100', total_pago: 'inválido', saldo: 100 }]),
    ).toThrow();
  });
});
