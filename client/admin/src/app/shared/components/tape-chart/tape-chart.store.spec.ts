import { Component, output, signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { of } from 'rxjs';
import { AcomodacoesApi } from '@core/api/acomodacoes.api';
import { ReservasApi } from '@core/api/reservas.api';
import { RealtimeService } from '@core/services/realtime.service';
import { ConfirmService } from '@core/services/confirm.service';
import { NotifyService } from '@core/services/notify.service';
import { Router } from '@angular/router';
import { TapeChartStore } from './tape-chart.store';

@Component({ template: '' })
class TestTape extends TapeChartStore {
  readonly novaReserva = output<{ idacomodacao: number; entrada: string; saida: string }>();
  readonly bloqueiosAtuais = this.bloqueios;
  readonly eventosAtuais = this.eventos;
}

describe('TapeChartStore', () => {
  const api = {
    eventosReserva: vi.fn(() => of([] as import('@core/models/reservas.models').ReservaResumo[])),
    bloqueios: vi.fn(() => of([])),
    precosGrade: vi.fn(() => of([])),
  };
  const acomodacoes = { listarAcomodacoes: vi.fn(() => of({ items: [] })) };
  const deltas = signal<Record<string, number>>({});
  const mudanca = (...ts: string[]) => ts.reduce((v, t) => v + (deltas()[t] ?? 0), deltas()['resync'] ?? 0);

  beforeEach(() => {
    vi.useFakeTimers();
    vi.clearAllMocks();
    deltas.set({});
    TestBed.configureTestingModule({ providers: [
      { provide: ReservasApi, useValue: api },
      { provide: AcomodacoesApi, useValue: acomodacoes },
      { provide: RealtimeService, useValue: { mudanca } },
      { provide: Router, useValue: {} },
      { provide: ConfirmService, useValue: {} },
      { provide: NotifyService, useValue: { erro: vi.fn() } },
    ] });
  });
  afterEach(() => vi.useRealTimers());

  function abrir(compartilhar: boolean) {
    const fixture = TestBed.createComponent(TestTape);
    if (compartilhar) fixture.componentRef.setInput('bloqueiosCompartilhados', []);
    fixture.detectChanges();
    TestBed.tick();
    return fixture;
  }
  function delta(tabela: string) {
    deltas.update(d => ({ ...d, [tabela]: (d[tabela] ?? 0) + 1 }));
    TestBed.tick();
    vi.advanceTimersByTime(401);
  }

  it('reusa os bloqueios do Turno e lê apenas eventos ao mudar uma reserva', () => {
    const fixture = abrir(true);
    const b = [{ id: 1, idacomodacao: 2, inicio: '2026-12-08', fim: '2026-12-09', motivo: 'Teste' }];
    fixture.componentRef.setInput('bloqueiosCompartilhados', b);
    fixture.detectChanges();
    expect(fixture.componentInstance.bloqueiosAtuais()).toEqual(b);
    expect(api.bloqueios).not.toHaveBeenCalled();
    delta('reserva');
    expect(api.eventosReserva).toHaveBeenCalledTimes(2);
    expect(api.precosGrade).toHaveBeenCalledTimes(1);
    delta('bloqueio');
    expect(api.eventosReserva).toHaveBeenCalledTimes(2);
    expect(api.bloqueios).not.toHaveBeenCalled();
    delta('tarifa_periodo');
    expect(api.precosGrade).toHaveBeenCalledTimes(2);
    expect(api.eventosReserva).toHaveBeenCalledTimes(2);
  });

  it('prefere o status Hospedado do Turno ao evento pendente da mesma reserva', () => {
    const r = { id: 42, status: 'p', idacomodacao: 1 } as import('@core/models/reservas.models').ReservaResumo;
    api.eventosReserva.mockReturnValueOnce(of([r]));
    const fixture = abrir(true);
    expect(fixture.componentInstance.eventosAtuais()[0].status).toBe('p');
    fixture.componentRef.setInput('hospedados', [{ ...r, status: 'i' }]);
    fixture.detectChanges();
    expect(fixture.componentInstance.eventosAtuais()[0].status).toBe('i');
    expect(api.eventosReserva).toHaveBeenCalledTimes(1);
  });

  it('busca bloqueios quando a grade é usada sozinha e atualiza tudo no resync', () => {
    abrir(false);
    expect(api.bloqueios).toHaveBeenCalledTimes(1);
    delta('resync');
    expect(api.bloqueios).toHaveBeenCalledTimes(2);
    expect(api.eventosReserva).toHaveBeenCalledTimes(2);
    expect(api.precosGrade).toHaveBeenCalledTimes(2);
    expect(acomodacoes.listarAcomodacoes).toHaveBeenCalledTimes(2);
  });
});
