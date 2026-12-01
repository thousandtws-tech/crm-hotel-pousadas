import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { environment } from '../../../environments/environment';
import { DashboardResponse, PainelFinanceiro } from '@core/models/relatorios.models';
import { NotifyService } from '@core/services/notify.service';
import { RealtimeService } from '@core/services/realtime.service';
import { TourService } from '@core/services/tour.service';
import { DashboardStore } from './dashboard.store';

const API = environment.apiUrl;

class TestDashboard extends DashboardStore {
  dadosS = () => this.dados();
  resumoS = () => this.resumo();
  ocupacaoS = () => this.ocupacao();
  totalRecebidoS = () => this.totalRecebido();
  carregandoOpsS = () => this.carregandoOps();
  carregandoFinS = () => this.carregandoFin();
  presetS = () => this.preset();
  iniS = () => this.ini();
  fimS = () => this.fim();
}

const iso = (d: Date): string =>
  `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;

const HOJE = new Date();
const diasAtras = (n: number) => {
  const d = new Date();
  d.setDate(d.getDate() - n);
  return d;
};

const DASH: DashboardResponse = {
  cards: {
    total_acomodacoes: 12,
    acomodacoes_disponiveis: 7,
    acomodacoes_ocupadas: 5,
    hospedes_atuais: 9,
    checkins_hoje: 1,
    checkouts_hoje: 0,
    checkins_pendentes_hoje: 2,
    checkouts_pendentes_hoje: 1,
  },
  ultimas_reservas: [],
  checkins_pendentes: [],
  checkouts_pendentes: [],
  acomodacoes_disponiveis: [],
  acomodacoes_ocupadas: [],
};

const PAINEL: PainelFinanceiro = {
  resumo: {
    recebido: '6120.00',
    recebido_contas: '5000.00',
    recebido_estadias: '1000.00',
    recebido_itens: '120.00',
    recebido_adicionais: '0',
    recebido_online: '800.00',
    previsto: '2380.00',
    descontos: '0',
    qtd_contas_fechadas: 3,
  },
  serie_recebido: [
    { rotulo: '01/11', valor: '200', quantidade: 1 },
    { rotulo: '02/11', valor: '300', quantidade: 2 },
  ],
  serie_reservas: [],
  serie_por_pagamento: [],
  serie_por_acomodacao: [],
};

describe('DashboardStore', () => {
  let store: TestDashboard;
  let http: HttpTestingController;
  const notify = { erro: vi.fn(), sucesso: vi.fn() };
  const tour = { iniciar: vi.fn() };
  const tick = signal(0);
  const realtime = { mudanca: () => tick(), delta: () => 0 };

  const flushDash = () => http.expectOne(`${API}/dashboard`).flush(DASH);
  const reqPainel = () =>
    http.expectOne((r) => r.url === `${API}/financeiro/painel`);
  const flushPainel = () => reqPainel().flush(PAINEL);

  beforeEach(() => {
    tick.set(0);
    notify.erro.mockClear();
    TestBed.configureTestingModule({
      providers: [
        provideHttpClient(),
        provideHttpClientTesting(),
        { provide: RealtimeService, useValue: realtime },
        { provide: NotifyService, useValue: notify },
        { provide: TourService, useValue: tour },
      ],
    });
    store = TestBed.runInInjectionContext(() => new TestDashboard());
    http = TestBed.inject(HttpTestingController);
  });

  afterEach(() => http.verify());

  it('ngOnInit aplica o preset 30 dias e dispara as duas leituras', () => {
    store.ngOnInit();

    expect(store.presetS()).toBe('d30');
    expect(iso(store.iniS())).toBe(iso(diasAtras(29)));
    expect(iso(store.fimS())).toBe(iso(HOJE));

    flushDash();
    const painel = reqPainel();
    expect(painel.request.params.get('inicio')).toBe(iso(diasAtras(29)));
    expect(painel.request.params.get('fim')).toBe(iso(HOJE));
    painel.flush(PAINEL);

    expect(store.carregandoOpsS()).toBe(false);
    expect(store.carregandoFinS()).toBe(false);
    expect(store.dadosS()?.cards.hospedes_atuais).toBe(9);
    expect(store.resumoS()?.recebido).toBe('6120.00');
    expect(store.totalRecebidoS()).toBe(500);
  });

  it('ocupacao é a razão ocupadas/total arredondada; zero acomodações → 0', () => {
    store.ngOnInit();
    flushDash();
    flushPainel();
    expect(store.ocupacaoS()).toBe(42); // 5/12

    store.carregarOps();
    http.expectOne(`${API}/dashboard`).flush({
      ...DASH,
      cards: { ...DASH.cards, total_acomodacoes: 0, acomodacoes_ocupadas: 0 },
    });
    expect(store.ocupacaoS()).toBe(0);
  });

  it.each([
    ['d7', 6],
    ['d30', 29],
  ])("preset '%s' pede o painel com fim=hoje e inicio=hoje-%s dias", (p, n) => {
    store.ngOnInit();
    flushDash();
    flushPainel();

    store.aplicar(p as 'd7' | 'd30');
    const req = reqPainel();
    expect(req.request.params.get('inicio')).toBe(iso(diasAtras(n)));
    expect(req.request.params.get('fim')).toBe(iso(HOJE));
    req.flush(PAINEL);
    expect(store.presetS()).toBe(p);
  });

  it("preset 'mes' cobre do dia 1 até hoje; 'mesAnt' cobre o mês anterior inteiro", () => {
    store.ngOnInit();
    flushDash();
    flushPainel();

    store.aplicar('mes');
    let req = reqPainel();
    const primeiro = new Date(HOJE.getFullYear(), HOJE.getMonth(), 1);
    expect(req.request.params.get('inicio')).toBe(iso(primeiro));
    expect(req.request.params.get('fim')).toBe(iso(HOJE));
    req.flush(PAINEL);

    store.aplicar('mesAnt');
    req = reqPainel();
    const iniAnt = new Date(HOJE.getFullYear(), HOJE.getMonth() - 1, 1);
    const fimAnt = new Date(HOJE.getFullYear(), HOJE.getMonth(), 0);
    expect(req.request.params.get('inicio')).toBe(iso(iniAnt));
    expect(req.request.params.get('fim')).toBe(iso(fimAnt));
    req.flush(PAINEL);
    expect(store.presetS()).toBe('mesAnt');
  });

  it('falha do painel notifica e mantém resumo nulo (KPIs financeiros não inventam dado)', () => {
    store.ngOnInit();
    flushDash();
    reqPainel().flush('erro', { status: 500, statusText: 'Erro' });

    expect(store.carregandoFinS()).toBe(false);
    expect(store.resumoS()).toBeNull();
    expect(notify.erro).toHaveBeenCalled();
  });

  it('falha do dashboard notifica e expõe estado de erro (dados nulos)', () => {
    store.ngOnInit();
    http.expectOne(`${API}/dashboard`).flush('erro', { status: 500, statusText: 'Erro' });
    flushPainel();

    expect(store.carregandoOpsS()).toBe(false);
    expect(store.dadosS()).toBeNull();
    expect(notify.erro).toHaveBeenCalled();
  });

  it('delta realtime recarrega as duas leituras', () => {
    store.ngOnInit();
    flushDash();
    flushPainel();
    TestBed.tick(); 

    tick.set(1);
    TestBed.tick();

    flushDash();
    flushPainel();
  });

  it('mapeia rótulos de status e tolera valores desconhecidos', () => {
    expect(store.statusRotulo('p')).toBe('Pendente');
    expect(store.statusRotulo('i')).toBe('Hospedado');
    expect(store.statusRotulo('f')).toBe('Finalizado');
    expect(store.statusRotulo('c')).toBe('Cancelada');
    expect(store.statusRotulo('x')).toBe('x');
    expect(store.statusCor('?')).toBe('#eef2f5');
    expect(store.statusTexto('?')).toBe('#40525d');
  });

  it('num tolera nulos/inválidos e fmt formata em BRL', () => {
    expect(store.num(null)).toBe(0);
    expect(store.num(undefined)).toBe(0);
    expect(store.num('10.5')).toBe(10.5);
    expect(store.num('abc')).toBe(0);
    expect(store.fmt(1234.5)).toContain('R$');
  });
});
