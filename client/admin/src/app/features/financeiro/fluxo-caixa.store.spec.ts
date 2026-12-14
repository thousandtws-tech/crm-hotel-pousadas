import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { FluxoCaixa } from '@core/models/financeiro.models';
import { RealtimeService } from '@core/services/realtime.service';
import { TourService } from '@core/services/tour.service';
import { environment } from '../../../environments/environment';
import { FinFluxoCaixaStore } from './fluxo-caixa.store';

class StoreTeste extends FinFluxoCaixaStore {}

const resposta = (inicio: string, fim: string, total_entradas = '2100'): FluxoCaixa => ({
  inicio,
  fim,
  saldo_abertura: '0',
  total_entradas,
  total_saidas: '0',
  saldo_final_previsto: total_entradas,
  dias: [],
});

describe('FinFluxoCaixaStore', () => {
  let store: StoreTeste;
  let http: HttpTestingController;
  const mudanca = signal(0);

  beforeEach(() => {
    mudanca.set(0);
    TestBed.configureTestingModule({
      providers: [
        provideHttpClient(),
        provideHttpClientTesting(),
        { provide: RealtimeService, useValue: { mudanca: () => mudanca() } },
        { provide: TourService, useValue: { iniciar: vi.fn() } },
      ],
    });
    store = TestBed.runInInjectionContext(() => new StoreTeste());
    http = TestBed.inject(HttpTestingController);
    TestBed.tick();
  });

  afterEach(() => http.verify());

  const req = () =>
    http.expectOne((p) => p.url === `${environment.apiUrl}/financeiro/fluxo-caixa`);

  function periodo(mes: number): void {
    store.range.setValue({ inicio: new Date(2026, mes, 1), fim: new Date(2026, mes, 7) });
    store.aplicarRange();
  }

  it('esconde os totais anteriores e cancela a consulta do intervalo substituído', () => {
    periodo(0);
    req().flush(resposta('2026-01-01', '2026-01-07'));
    expect(store.fx()?.total_entradas).toBe('2100');

    periodo(1);
    const antiga = req();
    expect(store.fx()).toBeNull();
    expect(store.estado()).toBe('carregando');

    periodo(2);
    const atual = req();
    expect(antiga.cancelled).toBe(true);
    expect(atual.request.params.get('inicio')).toBe('2026-03-01');
    atual.flush(resposta('2026-03-01', '2026-03-07', '500'));

    expect(store.estado()).toBe('pronto');
    expect(store.fx()?.inicio).toBe('2026-03-01');
    expect(store.fx()?.total_entradas).toBe('500');
  });

  it('mantém o mesmo período selecionado após falha e permite tentar novamente', () => {
    periodo(0);
    req().flush(resposta('2026-01-01', '2026-01-07'));
    periodo(1);
    req().flush(null, { status: 503, statusText: 'Indisponível' });
    expect(store.fx()).toBeNull();
    expect(store.estado()).toBe('erro');

    store.carregar();
    const nova = req();
    expect(nova.request.params.get('inicio')).toBe('2026-02-01');
    expect(store.estado()).toBe('carregando');
    nova.flush(resposta('2026-02-01', '2026-02-07', '25'));
    expect(store.fx()?.total_entradas).toBe('25');
    expect(store.estado()).toBe('pronto');
  });

  it('uma atualização em tempo real cancela a leitura pendente sem trocar o período', () => {
    periodo(1);
    const antiga = req();
    mudanca.set(1);
    TestBed.tick();
    const atual = req();

    expect(antiga.cancelled).toBe(true);
    expect(atual.request.params.get('fim')).toBe('2026-02-07');
    atual.flush(resposta('2026-02-01', '2026-02-07', '120'));
    expect(store.fx()?.total_entradas).toBe('120');
  });
});
