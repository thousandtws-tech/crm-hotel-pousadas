import { TestBed } from '@angular/core/testing';
import { signal } from '@angular/core';
import { Observable, of, Subject, throwError } from 'rxjs';
import { NotificacoesApi } from '@core/api/notificacoes.api';
import { Notificacao } from '@core/models/notificacoes.models';
import { AuthStore } from './auth.store';
import { NotificacoesService } from './notificacoes.service';
import { RealtimeService } from './realtime.service';

type Historico = { items: Notificacao[]; proximo_cursor: number | null };

const item = (id: number, lida = false): Notificacao => ({
  id,
  tipo: 'info',
  titulo: `Aviso QA ${id}`,
  mensagem: 'Mensagem sintética',
  autor_nome: null,
  dados: null,
  lida,
  criado_em: '2026-12-09T12:00:00Z',
});

describe('Histórico do sino', () => {
  let svc: NotificacoesService;
  let registros: Notificacao[];
  const usuario = signal<{ id: number; nivel: number } | null>({ id: 1, nivel: 1 });
  const avisoSeq = signal(0);
  const mudanca = signal(0);
  const pagina = (antes: number | null, naoLidas: boolean): Historico => {
    const elegiveis = registros.filter((n) => (antes === null || n.id < antes) && (!naoLidas || !n.lida));
    const items = elegiveis.slice(0, 30);
    return { items, proximo_cursor: elegiveis.length > items.length ? items.at(-1)!.id : null };
  };
  const historico = vi.fn<(antes: number | null, naoLidas: boolean) => Observable<Historico>>();
  const lerTodasNotificacoes = vi.fn(() => {
    registros = registros.map((n) => ({ ...n, lida: true }));
    return of({ ok: true, marcadas: registros.length });
  });

  beforeEach(() => {
    vi.useFakeTimers();
    vi.clearAllMocks();
    usuario.set({ id: 1, nivel: 1 });
    avisoSeq.set(0);
    mudanca.set(0);
    registros = Array.from({ length: 44 }, (_, index) => item(44 - index));
    historico.mockImplementation((antes, naoLidas) => of(pagina(antes, naoLidas)));
    TestBed.configureTestingModule({
      providers: [
        { provide: AuthStore, useValue: { user: usuario, isAdmin: () => true } },
        { provide: RealtimeService, useValue: { avisoSeq, mudanca } },
        { provide: NotificacoesApi, useValue: {
          historico,
          naoLidas: () => of({ total: registros.filter((n) => !n.lida).length }),
          lerTodasNotificacoes,
        } },
      ],
    });
    svc = TestBed.inject(NotificacoesService);
    TestBed.tick();
  });

  afterEach(() => vi.useRealTimers());

  it('reúne as 44 notificações e mantém todas com um aviso realtime durante Carregar mais', async () => {
    svc.alternarPainel();
    expect(svc.inbox().map((n) => n.id)).toEqual(Array.from({ length: 30 }, (_, i) => 44 - i));
    expect(svc.temMais()).toBe(true);
    expect(svc.naoLidas()).toBe(44);

    const paginaAntiga = new Subject<Historico>();
    historico.mockImplementationOnce(() => paginaAntiga);
    svc.carregarMais();
    svc.carregarMais();
    expect(historico).toHaveBeenCalledTimes(2);
    expect(svc.inbox()).toHaveLength(30);
    expect(svc.carregandoMais()).toBe(true);

    registros = [item(45), ...registros];
    avisoSeq.set(1);
    mudanca.set(1);
    TestBed.tick();
    await vi.advanceTimersByTimeAsync(181);
    expect(svc.naoLidas()).toBe(45);
    expect(svc.inbox()).toHaveLength(30);

    paginaAntiga.next(pagina(15, false));
    paginaAntiga.complete();
    expect(svc.inbox().map((n) => n.id)).toEqual(Array.from({ length: 45 }, (_, i) => 45 - i));
    expect(svc.temMais()).toBe(false);
    expect(svc.carregandoMais()).toBe(false);
  });

  it('não revela uma página inteira de avisos antigos só porque chegou um novo', async () => {
    svc.alternarPainel();
    registros = [item(45), ...registros];
    avisoSeq.set(1);
    TestBed.tick();
    await vi.advanceTimersByTimeAsync(181);
    expect(svc.inbox().map((n) => n.id)).toEqual(Array.from({ length: 31 }, (_, i) => 45 - i));
    expect(svc.temMais()).toBe(true);
    svc.carregarMais();
    expect(svc.inbox()).toHaveLength(45);
  });

  it('filtra no servidor e marca todas mesmo quando o aviso não está na primeira página', async () => {
    registros = registros.map((n) => ({ ...n, lida: n.id > 1 }));
    svc.iniciar();
    svc.alternarPainel();
    expect(svc.visiveis().some((n) => !n.lida)).toBe(false);
    expect(svc.naoLidas()).toBe(1);
    svc.definirFiltro('nao_lidas');
    expect(historico).toHaveBeenLastCalledWith(null, true);
    expect(svc.visiveis().map((n) => n.id)).toEqual([1]);
    svc.lerTodas();
    await vi.advanceTimersByTimeAsync(181);
    expect(lerTodasNotificacoes).toHaveBeenCalledTimes(1);
    expect(svc.naoLidas()).toBe(0);
    expect(svc.visiveis()).toHaveLength(0);
  });

  it('preserva os avisos em erro de continuação e permite tentar novamente', () => {
    svc.alternarPainel();
    historico.mockImplementationOnce(() => throwError(() => new Error('falha')));
    svc.carregarMais();
    expect(svc.erro()).toBe('mais');
    expect(svc.inbox()).toHaveLength(30);
    expect(svc.temMais()).toBe(true);
    svc.carregarMais();
    expect(svc.erro()).toBe(null);
    expect(svc.inbox()).toHaveLength(44);
  });

  it('remove histórico privilegiado e descarta respostas atrasadas na troca de nível do mesmo operador', () => {
    svc.alternarPainel();
    const atrasada = new Subject<Historico>();
    historico.mockImplementationOnce(() => atrasada);
    svc.carregarMais();
    expect(svc.visiveis()).toHaveLength(30);
    usuario.set({ id: 1, nivel: 3 });
    expect(svc.visiveis()).toHaveLength(0);
    TestBed.tick();
    atrasada.next(pagina(15, false));
    atrasada.complete();
    expect(svc.aberto()).toBe(false);
    expect(svc.inbox()).toHaveLength(0);
    svc.alternarPainel();
    expect(svc.visiveis()).toHaveLength(30);
  });

  it('descarta respostas da sessão anterior ao trocar o operador', () => {
    const atrasada = new Subject<Historico>();
    historico.mockImplementationOnce(() => atrasada);
    svc.alternarPainel();
    usuario.set({ id: 2, nivel: 1 });
    TestBed.tick();
    atrasada.next(pagina(null, false));
    atrasada.complete();
    expect(svc.aberto()).toBe(false);
    expect(svc.inbox()).toHaveLength(0);
  });
});
