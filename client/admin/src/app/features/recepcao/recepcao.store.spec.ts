import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { ActivatedRoute, Router } from '@angular/router';
import { environment } from '../../../environments/environment';
import { Acomodacao, Grupo, GrupoUnidadeView } from '@core/models/catalogo.models';
import { Operadora } from '@core/models/comercial.models';
import { StatusReserva } from '@core/models/comum.models';
import {
  Bloqueio,
  MapaQuarto,
  PainelRecepcao,
  ReservaResumo,
} from '@core/models/reservas.models';
import { AuthStore } from '@core/services/auth.store';
import { ConfirmService } from '@core/services/confirm.service';
import { NotifyService } from '@core/services/notify.service';
import { RealtimeService } from '@core/services/realtime.service';
import { TourService } from '@core/services/tour.service';
import { RecepcaoStore } from './recepcao.store';

const API = environment.apiUrl;

class TestRecepcao extends RecepcaoStore {
  chegadasS = () => this.chegadas();
  saidasS = () => this.saidas();
  naCasaS = () => this.naCasa();
  resumo = () => this.quartosTurno();
  definirMapa = (quartos: MapaQuarto[]) => this.mapa.set(quartos);
  mapaS = () => this.mapa();
  bloqueiosS = () => this.bloqueios();
  setBloqueios = (b: Bloqueio[]) => this.bloqueios.set(b);
  bloqueioAlvoS = () => this.bloqueioAlvo();
  carregandoS = () => this.carregando();
  atualizandoS = () => this.atualizandoTurno();
  erroTurnoS = () => this.erroTurno();
  aguardandoS = () => this.aguardando();
  itemsS = () => this.items();
  totalS = () => this.total();
  paginaS = () => this.pagina();
  carregandoListaS = () => this.carregandoLista();
  fStatusS = () => this.fStatus();
  hojeIsoS = () => this.hojeIso;
  gruposS = () => this.grupos();
  roomingS = () => this.rooming();
  roomingAbertoS = () => this.roomingAberto();
  operadorasS = () => this.operadoras();
  acomodacoesS = () => this.acomodacoes();
  ocupacaoS = () => this.ocupacao();
  ocupadosS = () => this.ocupados();
  limpezaPendS = () => this.limpezaPend();
  manutAbertaS = () => this.manutAberta();
  emAtencaoS = () => this.emAtencao();
  modalNovaS = () => this.modalNova();
  modalLinkResS = () => this.modalLinkRes();
  cmsQuartosS = () => this.cmsQuartos();
  linkResUrlS = () => this.linkResUrl();
  getFInicio = () => this.fInicio;
  getFFim = () => this.fFim;
  getBInicio = () => this.bInicio;
  getBFim = () => this.bFim;
  setDatasBloq(i: string, f: string, m = '') {
    this.bInicio = i;
    this.bFim = f;
    this.bMot = m;
  }
  setGrupo(nome: string, i: string, f: string) {
    this.gNome = nome;
    this.gInicio = i;
    this.gFim = f;
  }
  buscaSet(v: string, emit = true) {
    this.fBusca.setValue(v, { emitEvent: emit });
  }
  setEmpresaNome(v: string) {
    this.novaEmpresaNome = v;
  }
}

const iso = (d: Date): string =>
  `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;

const HOJE = iso(new Date());
const ONTEM = iso(new Date(Date.now() - 864e5));
const AMANHA = iso(new Date(Date.now() + 864e5));
const DEPOIS = iso(new Date(Date.now() + 3 * 864e5));

const RES = (
  id: number,
  status: StatusReserva,
  entrada: string,
  saida: string,
): ReservaResumo => ({
  id,
  idacomodacao: id,
  acomodacao_nome: 'Suíte',
  acomodacao_numero: id,
  acomodacao_cor: '#1a6f8a',
  idcliente: id,
  cliente_nome: `Hóspede ${id}`,
  quantidade_hospedes: 2,
  entradaprevista: entrada,
  saidaprevista: saida,
  status,
  valordiaria: '350.00',
  idquarto: null,
  quarto_numero: null,
  valor_estadia: null,
  fnrh_preenchida_em: null,
});

const QUARTO = (id: number, status_hoje: string | null, over: Partial<MapaQuarto> = {}): MapaQuarto => ({
  id,
  nome: `Quarto ${id}`,
  numero: id,
  andar: 0,
  cor: '#1a6f8a',
  tipo: 'Casal',
  idreserva_hoje: null,
  status_hoje,
  bloqueado: false,
  limpeza_pendente: 0,
  idtarefa_limpeza: null,
  manut_aberta: 0,
  ...over,
});

const PAINEL: PainelRecepcao = {
  chegadas: [RES(42, 'p', HOJE, DEPOIS), RES(43, 'p', HOJE, AMANHA)],
  na_casa: [RES(90, 'i', HOJE, HOJE), RES(91, 'i', HOJE, DEPOIS)],
  mapa: [
    QUARTO(1, 'l'),
    QUARTO(2, 'i', { limpeza_pendente: 1, idtarefa_limpeza: 7 }),
    QUARTO(3, 'p', { manut_aberta: 1 }),
    QUARTO(4, 'l', { bloqueado: true }),
  ],
};

const BLOQUEIO: Bloqueio = {
  id: 5,
  idacomodacao: 4,
  inicio: HOJE,
  fim: DEPOIS,
  motivo: 'reforma',
  criado_por: 1,
  criado_em: '',
};

const GRUPO: Grupo = {
  id: 3,
  nome: 'Casamento',
  contato: 'Ana',
  idoperadora: null,
  operadora_nome: null,
  obs: null,
  inicio: AMANHA,
  fim: DEPOIS,
  criado_por: 1,
  criado_em: '',
};

const UNIDADE: GrupoUnidadeView = {
  id: 11,
  idacomodacao: 1,
  acomodacao_nome: 'Quarto 1',
  acomodacao_numero: 1,
  idreserva: 90,
  hospede: 'Bruno',
  reserva_status: 'i',
};

const OPERADORA: Operadora = {
  id: 9,
  nome: 'Agência X',
  cnpj: null,
  contato: null,
  email: null,
  telefone: null,
  comissao_pct: '10',
  ativa: true,
  notas: null,
  criado_em: '',
};

const ACOMODACAO: Acomodacao = {
  id: 1,
  idtipo_acomodacao: null,
  nome: 'Quarto 1',
  numero: 1,
  andar: 0,
  valor: '350',
  capacidade: 2,
  descricao: null,
  cor: '#1a6f8a',
  ativo: true,
  abrange_todas: false,
  version: 1,
  criado_em: '',
  atualizado_em: '',
};

describe('RecepcaoStore', () => {
  let store: TestRecepcao;
  let http: HttpTestingController;
  const notify = { erro: vi.fn(), ok: vi.fn(), aviso: vi.fn() };
  const tour = { iniciar: vi.fn() };
  const router = { navigate: vi.fn(async () => true) };
  const confirm = { perguntar: vi.fn(async () => true) };
  const auth = {
    user: () => ({ id: 1, nome: 'Admin' }),
    isAdmin: () => true,
    canFinanceiro: () => true,
  };
  const tela = vi.fn();
  const tick = signal(0);
  const realtime = { mudanca: () => tick(), presentes: () => [], tela };

  const reqPainel = () =>
    http.expectOne((r) => r.url === `${API}/reservas/painel-recepcao`);
  const flushPainel = (p: PainelRecepcao = PAINEL) => reqPainel().flush(p);
  const reqLista = () =>
    http.expectOne((r) => r.url === `${API}/reservas` && r.method === 'GET');
  const flushLista = (body = { items: [] as ReservaResumo[], total: 0 }) =>
    reqLista().flush(body);
  /** `carregar()` dispara /bloqueios + /painel-recepcao — todo reload pós-ação pede os dois. */
  const flushRecarga = (painel: PainelRecepcao = PAINEL) => {
    http.expectOne(`${API}/bloqueios`).flush([]);
    flushPainel(painel);
  };

  /** Alimenta o Turno e as consultas auxiliares para os testes de operação. */
  const boot = (painel: PainelRecepcao = PAINEL) => {
    store.ngOnInit();
    http.expectOne(`${API}/bloqueios`).flush([BLOQUEIO]);
    reqPainel().flush(painel);
    store.carregarLista();
    store.carregarGrupos();
    flushLista({ items: [RES(42, 'p', HOJE, DEPOIS)], total: 1 });
    http.expectOne(`${API}/grupos`).flush([GRUPO]);
    http.expectOne(`${API}/operadoras`).flush([OPERADORA]);
    http
      .expectOne((r) => r.url === `${API}/acomodacoes`)
      .flush({ items: [ACOMODACAO], total: 1 });
  };

  beforeEach(() => {
    tick.set(0);
    vi.clearAllMocks();
    confirm.perguntar.mockResolvedValue(true);
    TestBed.configureTestingModule({
      providers: [
        provideHttpClient(),
        provideHttpClientTesting(),
        { provide: RealtimeService, useValue: realtime },
        { provide: NotifyService, useValue: notify },
        { provide: TourService, useValue: tour },
        { provide: ConfirmService, useValue: confirm },
        { provide: AuthStore, useValue: auth },
        { provide: Router, useValue: router },
        { provide: ActivatedRoute, useValue: {} },
      ],
    });
    store = TestBed.runInInjectionContext(() => new TestRecepcao());
    http = TestBed.inject(HttpTestingController);
  });

  afterEach(() => http.verify());

  it('mantém chegadas e saídas visíveis quando a atualização do turno falha e recupera no retry', () => {
    store.ngOnInit();
    flushRecarga();
    const chegadas = store.chegadasS();
    const saidas = store.saidasS();

    store.carregar(false);
    expect(store.carregandoS()).toBe(false);
    expect(store.atualizandoS()).toBe(true);
    http.expectNone(`${API}/bloqueios`);
    reqPainel().flush(null, { status: 503, statusText: 'Unavailable' });

    expect(store.erroTurnoS()).toBe(true);
    expect(store.atualizandoS()).toBe(false);
    expect(store.chegadasS()).toBe(chegadas);
    expect(store.saidasS()).toBe(saidas);

    store.carregar(false);
    flushPainel();
    expect(store.erroTurnoS()).toBe(false);
  });

  it('aceita a leitura de bloqueios mesmo se o painel recarregar em paralelo', () => {
    store.ngOnInit();
    const bloqueios = http.expectOne(`${API}/bloqueios`);
    const primeiro = reqPainel();
    store.carregar(false);
    flushPainel();
    primeiro.flush({ chegadas: [], na_casa: [], mapa: [] });
    bloqueios.flush([BLOQUEIO]);

    expect(store.bloqueiosS()).toEqual([BLOQUEIO]);
    expect(store.chegadasS()).not.toHaveLength(0);
  });

  it('abre o Turno com duas leituras e só busca Reservas e Grupos nas respectivas abas', () => {
    store.ngOnInit();
    flushPainel();
    http.expectOne(`${API}/bloqueios`).flush([BLOQUEIO]);
    http.expectNone((r) => r.url !== `${API}/reservas/painel-recepcao`);
    expect(store.mapaS()).toHaveLength(4);
    store.selecionarAba('reservas');
    flushLista();
    store.selecionarAba('grupos');
    http.expectOne(`${API}/grupos`).flush([GRUPO]);
    http.expectOne(`${API}/operadoras`).flush([OPERADORA]);
    http.expectOne((r) => r.url === `${API}/acomodacoes`).flush({ items: [ACOMODACAO], total: 1 });
  });

  it('ngOnInit consolida o painel: chegadas, na casa, saídas de hoje e mapa', () => {
    boot();

    const painel = reqPainel;
    void painel;
    expect(store.chegadasS().map((r) => r.id)).toEqual([42, 43]);
    expect(store.naCasaS().map((r) => r.id)).toEqual([90, 91]);
    // saídas = na_casa filtrado por saidaprevista <= hoje
    expect(store.saidasS().map((r) => r.id)).toEqual([90]);
    expect(store.mapaS()).toHaveLength(4);
    expect(store.bloqueiosS()).toEqual([BLOQUEIO]);
    expect(store.gruposS()).toEqual([GRUPO]);
    expect(store.operadorasS()).toEqual([OPERADORA]);
    expect(store.acomodacoesS()).toEqual([ACOMODACAO]);
    expect(store.carregandoS()).toBe(false);
    expect(store.carregandoListaS()).toBe(false);
  });

  it('painel recebe a data local de hoje como parâmetro', () => {
    store.ngOnInit();
    const req = reqPainel();
    expect(req.request.params.get('data')).toBe(HOJE);
    req.flush(PAINEL);
    http.expectOne(`${API}/bloqueios`).flush([]);
  });

  it('separa quartos livres e ocupados por número e reage às mudanças no mapa', () => {
    boot();
    expect(store.resumo().disponiveis.map(q => q.numero)).toEqual([1]);
    expect(store.resumo().ocupados.map(q => q.numero)).toEqual([2]);
    store.definirMapa([
      QUARTO(19, null), QUARTO(11, 'l'), QUARTO(12, 'p'),
      QUARTO(13, null, { limpeza_pendente: 1 }), QUARTO(14, null, { manut_aberta: 1 }),
      QUARTO(15, null, { idreserva_hoje: 3 }),
    ]);
    expect(store.resumo().disponiveis.map(q => q.numero)).toEqual([11, 19]);
    expect(store.resumo().ocupados).toEqual([]);
  });

  it('ocupação e atenção derivam do mapa (status i, limpeza e manutenção)', () => {
    boot();
    expect(store.ocupadosS()).toBe(1);
    expect(store.ocupacaoS()).toBe(25); // 1/4
    expect(store.limpezaPendS()).toBe(1);
    expect(store.manutAbertaS()).toBe(1);
    expect(store.emAtencaoS()).toBe(2);
  });

  it('carregarLista envia busca, status, período e paginação', () => {
    boot();
    store.buscaSet('ana', false);
    store.filtrarStatus('i');
    // filtrarStatus → recarregar → pagina 1
    const req = reqLista();
    expect(req.request.params.get('busca')).toBe('ana');
    expect(req.request.params.get('status')).toBe('i');
    expect(req.request.params.get('page')).toBe('1');
    expect(req.request.params.get('por_pagina')).toBe('10');
    req.flush({ items: [RES(90, 'i', HOJE, DEPOIS)], total: 7 });
    expect(store.itemsS()).toHaveLength(1);
    expect(store.totalS()).toBe(7);
    expect(store.paginaS()).toBe(1);
  });

  it("atalho 'chegadas' filtra status p no período de hoje; 'saidas' filtra status i", () => {
    boot();
    store.atalho('chegadas');
    let req = reqLista();
    expect(req.request.params.get('status')).toBe('p');
    expect(req.request.params.get('inicio')).toBe(HOJE);
    expect(req.request.params.get('fim')).toBe(HOJE);
    req.flush({ items: [], total: 0 });
    expect(store.fStatusS()).toBe('p');
    expect(store.getFInicio()).toBe(store.hojeIsoS());

    store.atalho('saidas');
    req = reqLista();
    // saída prevista até hoje — inclui check-out vencido (hóspede fantasma)
    expect(req.request.params.get('status')).toBe('i');
    expect(req.request.params.get('saida_ate')).toBe(HOJE);
    expect(req.request.params.get('inicio')).toBeNull();
    expect(req.request.params.get('fim')).toBeNull();
    req.flush({ items: [], total: 0 });

    store.atalho('hospedados');
    req = reqLista();
    expect(req.request.params.get('status')).toBe('i');
    expect(req.request.params.get('inicio')).toBeNull();
    expect(req.request.params.get('saida_ate')).toBeNull();
    req.flush({ items: [], total: 0 });
    expect(store.getFInicio()).toBe('');
    expect(store.getFFim()).toBe('');
  });

  it('limparRange e filtro de status descartam o filtro exato de saída', () => {
    boot();
    store.atalho('saidas');
    reqLista().flush({ items: [], total: 0 });

    store.limparRange();
    let req = reqLista();
    expect(req.request.params.get('saida_ate')).toBeNull();
    req.flush({ items: [], total: 0 });

    store.atalho('saidas');
    reqLista().flush({ items: [], total: 0 });
    store.filtrarStatus('f');
    req = reqLista();
    expect(req.request.params.get('saida_ate')).toBeNull();
    req.flush({ items: [], total: 0 });
  });

  it('mudouPagina pede a página seguinte e limparRange volta sem período', () => {
    boot();
    store.mudouPagina({ pageIndex: 2, pageSize: 10, length: 30 });
    let req = reqLista();
    expect(req.request.params.get('page')).toBe('3');
    req.flush({ items: [], total: 30 });
    expect(store.paginaS()).toBe(3);

    store.atalho('chegadas');
    reqLista().flush({ items: [], total: 0 });
    expect(store.rangeAtiva()).toBe(true);
    store.limparRange();
    req = reqLista();
    expect(req.request.params.get('inicio')).toBeNull();
    expect(req.request.params.get('fim')).toBeNull();
    req.flush({ items: [], total: 0 });
    expect(store.rangeAtiva()).toBe(false);
  });

  it('check-in chama /check-in, sinaliza aguardando e recarrega painel e lista', () => {
    boot();
    store.checkin(RES(42, 'p', HOJE, DEPOIS));
    expect(store.aguardandoS()).toBe(42);
    const req = http.expectOne(`${API}/reservas/42/check-in`);
    expect(req.request.method).toBe('POST');
    req.flush({});

    expect(store.aguardandoS()).toBeNull();
    expect(notify.ok).toHaveBeenCalledWith(expect.stringContaining('Check-in'));
    flushRecarga();
    flushLista();
  });

  it('falha do check-in notifica e libera o aguardando', () => {
    boot();
    store.checkin(RES(42, 'p', HOJE, DEPOIS));
    http.expectOne(`${API}/reservas/42/check-in`).flush('erro', {
      status: 409,
      statusText: 'Conflito',
    });
    expect(store.aguardandoS()).toBeNull();
    expect(notify.erro).toHaveBeenCalled();
  });

  it('abrirBloqueio pré-preenche a semana corrente; salvarBloqueio posta e fecha o modal', () => {
    boot();
    const q = PAINEL.mapa[0];
    store.abrirBloqueio(q);
    expect(store.bloqueioAlvoS()?.id).toBe(1);
    expect(store.getBInicio()).toBe(HOJE);
    expect(store.getBFim()).toBe(iso(new Date(Date.now() + 7 * 864e5)));

    store.setDatasBloq(HOJE, iso(new Date(Date.now() + 7 * 864e5)), 'reforma do banheiro');
    store.salvarBloqueio();
    const req = http.expectOne(`${API}/acomodacoes/1/bloqueio`);
    expect(req.request.method).toBe('POST');
    expect(req.request.body).toMatchObject({ inicio: HOJE });
    req.flush(BLOQUEIO);

    expect(store.bloqueioAlvoS()).toBeNull();
    expect(notify.ok).toHaveBeenCalled();
    flushPainel();
    http.expectOne(`${API}/bloqueios`).flush([]);
  });

  it('salvarBloqueio não dispara request com período inválido', () => {
    boot();
    store.abrirBloqueio(PAINEL.mapa[0]);
    store.setDatasBloq(DEPOIS, HOJE, 'reforma');
    store.salvarBloqueio();
    http.expectNone(`${API}/acomodacoes/1/bloqueio`);
    expect(store.bloqueioAlvoS()).not.toBeNull();
  });

  it('salvarBloqueio exige motivo de 3+ caracteres — servidor valida também', () => {
    boot();
    store.abrirBloqueio(PAINEL.mapa[0]);
    store.setDatasBloq(HOJE, DEPOIS, 'ok'); // < 3 → bloqueado no cliente
    store.salvarBloqueio();
    http.expectNone(`${API}/acomodacoes/1/bloqueio`);
    expect(store.bloqueioAlvoS()).not.toBeNull();
  });

  it('desbloquearQuarto respeita o cancelamento e confirma com DELETE', async () => {
    boot();
    confirm.perguntar.mockResolvedValueOnce(false);
    await store.desbloquearQuarto(PAINEL.mapa[3]); // quarto 4 → bloqueio id 5
    http.expectNone(`${API}/bloqueios/5`);

    await store.desbloquearQuarto(PAINEL.mapa[3]);
    const req = http.expectOne(`${API}/bloqueios/5`);
    expect(req.request.method).toBe('DELETE');
    req.flush(null);
    expect(notify.ok).toHaveBeenCalled();
    flushRecarga();
  });

  it('bloqueioDe prefere o vigente ao futuro/encerrado do mesmo quarto', () => {
    boot();
    const futuro: Bloqueio = { ...BLOQUEIO, id: 8, inicio: AMANHA, fim: DEPOIS };
    store.setBloqueios([futuro, BLOQUEIO]);
    expect(store.bloqueioDe(PAINEL.mapa[3])?.id).toBe(5); // vigente, não o primeiro
  });

  it('marcarLimpa conclui a tarefa de limpeza do dia no mapa', () => {
    boot();
    store.marcarLimpa(PAINEL.mapa[1]); // idtarefa_limpeza = 7
    const req = http.expectOne(`${API}/governanca/tarefas/7/status`);
    expect(req.request.method).toBe('POST');
    expect(req.request.body).toEqual({ status: 'concluida' });
    req.flush({});
    expect(notify.ok).toHaveBeenCalled();
    flushRecarga();
  });

  it('criarGrupo exige nome, período e unidade; válido posta e reseta o formulário', () => {
    boot();
    store.criarGrupo();
    http.expectNone(`${API}/grupos`);
    expect(notify.aviso).toHaveBeenCalled();

    store.setGrupo('Casamento', AMANHA, DEPOIS);
    store.toggleUnidade(1);
    store.criarGrupo();
    const req = http.expectOne((r) => r.url === `${API}/grupos` && r.method === 'POST');
    expect(req.request.body).toMatchObject({
      nome: 'Casamento',
      inicio: AMANHA,
      fim: DEPOIS,
      unidades: [1],
      bloquear: true,
    });
    req.flush(GRUPO);

    expect(notify.ok).toHaveBeenCalled();
    // recarrega grupos + painel
    http.expectOne(`${API}/grupos`).flush([]);
    http.expectOne(`${API}/operadoras`).flush([]);
    flushRecarga();
  });

  it('toggleRooming abre a rooming list e fecha sem novo request', () => {
    boot();
    store.toggleRooming(3);
    http.expectOne(`${API}/grupos/3/unidades`).flush([UNIDADE]);
    expect(store.roomingAbertoS()).toBe(3);
    expect(store.roomingS()).toEqual([UNIDADE]);

    store.toggleRooming(3);
    expect(store.roomingAbertoS()).toBeNull();
    http.expectNone(`${API}/grupos/3/unidades`);
  });

  it('removerGrupo respeita o cancelamento e confirma com DELETE', async () => {
    boot();
    confirm.perguntar.mockResolvedValueOnce(false);
    await store.removerGrupo(GRUPO);
    http.expectNone(`${API}/grupos/3`);

    await store.removerGrupo(GRUPO);
    const req = http.expectOne(`${API}/grupos/3`);
    expect(req.request.method).toBe('DELETE');
    req.flush(null);
    http.expectOne(`${API}/grupos`).flush([]);
    http.expectOne(`${API}/operadoras`).flush([]);
    flushRecarga();
  });

  it('excluir reserva confirmado chama DELETE e recarrega painel e lista', async () => {
    boot();
    await store.excluir(RES(43, 'p', HOJE, AMANHA));
    const req = http.expectOne(`${API}/reservas/43`);
    expect(req.request.method).toBe('DELETE');
    req.flush(null);
    flushRecarga();
    flushLista();
  });

  it('prioriza check-outs vencidos na fila de saídas', () => {
    boot({
      ...PAINEL,
      // 'i' com saída ontem: o backend manda na_casa sem filtro de período;
      // a coluna Saídas deve expor o check-out pendente como o mais urgente.
      na_casa: [RES(90, 'i', HOJE, HOJE), RES(92, 'i', ONTEM, ONTEM), RES(91, 'i', HOJE, DEPOIS)],
    });
    expect(store.saidasS().map((r) => r.id)).toEqual([92, 90]);
  });

  it('delta realtime recarrega painel e lista de reservas aberta (com debounce)', async () => {
    boot();
    store.selecionarAba('reservas');
    flushLista();
    TestBed.tick();

    tick.set(1);
    TestBed.tick();

    // debounce de 400ms agrupa a rajada antes de disparar os requests.
    await new Promise((r) => setTimeout(r, 450));
    flushRecarga();
    flushLista();
  });

  it('modal de nova reserva publica presença contextual /recepcao/nova', () => {
    boot();
    TestBed.tick();
    expect(tela).toHaveBeenCalledWith('/recepcao');

    store.novaReserva();
    TestBed.tick();
    expect(tela).toHaveBeenCalledWith('/recepcao/nova');

    store.fecharNova();
    TestBed.tick();
    expect(store.modalNovaS()).toBe(false);
  });

  it('abrirNovaReserva preenche o seed do calendário (walk-in)', () => {
    boot();
    store.abrirNovaReserva({ idacomodacao: 2, entrada: AMANHA, saida: DEPOIS });
    expect(store.modalNovaS()).toBe(true);

    store.reservaCriada();
    expect(store.modalNovaS()).toBe(false);
    flushRecarga();
    flushLista();
  });

  it('criarEmpresaRapida cadastra, ordena e seleciona a operadora', () => {
    boot();
    store.setEmpresaNome('Agência Y');
    store.criarEmpresaRapida();
    const req = http.expectOne((r) => r.url === `${API}/operadoras` && r.method === 'POST');
    expect(req.request.body).toEqual({ nome: 'Agência Y' });
    req.flush({ operadora: { ...OPERADORA, id: 10, nome: 'Agência Y' }, token: 't' });

    expect(store.operadorasS().map((o) => o.nome)).toEqual(['Agência X', 'Agência Y']);
    expect(notify.ok).toHaveBeenCalled();
  });

  it('falha do painel notifica e libera o carregando', () => {
    store.ngOnInit();
    http.expectOne(`${API}/bloqueios`).flush([]);
    reqPainel().flush('erro', { status: 500, statusText: 'Erro' });

    expect(store.carregandoS()).toBe(false);
    expect(notify.erro).toHaveBeenCalled();
  });

  it('falha da lista notifica e libera o carregandoLista', () => {
    store.ngOnInit();
    http.expectOne(`${API}/bloqueios`).flush([]);
    flushPainel();
    store.selecionarAba('reservas');
    reqLista().flush('erro', { status: 500, statusText: 'Erro' });

    expect(store.carregandoListaS()).toBe(false);
    expect(notify.erro).toHaveBeenCalled();
  });

  it('helpers: iniciais, diarias, emCurso e chegaHoje respeitam o hoje local', () => {
    expect(store.iniciais('Ana Souza')).toBe('AS');
    expect(store.iniciais('naama')).toBe('N');
    expect(store.iniciais('')).toBe('?');

    expect(store.diarias(RES(1, 'p', HOJE, DEPOIS))).toBe(3);
    expect(store.diarias(RES(1, 'p', HOJE, HOJE))).toBe(1); // mínimo 1 diária

    // quem sai hoje ainda está na casa durante o dia — emCurso = true
    expect(store.emCurso(RES(90, 'i', HOJE, DEPOIS))).toBe(true);
    expect(store.emCurso(RES(90, 'i', HOJE, HOJE))).toBe(true);
    expect(store.chegaHoje(RES(42, 'p', HOJE, DEPOIS))).toBe(true);
    expect(store.chegaHoje(RES(42, 'p', AMANHA, DEPOIS))).toBe(false);
    // pendente atrasada (chegou ontem, ainda não fez check-in) — mesmo
    // critério da coluna Chegadas e do tape chart: segue precisando.
    expect(store.chegaHoje(RES(42, 'p', ONTEM, AMANHA))).toBe(true);
    expect(store.chegaHoje(RES(42, 'p', ONTEM, HOJE))).toBe(false);
    expect(store.st('i').rotulo).toBe('Hospedado');
  });
});
