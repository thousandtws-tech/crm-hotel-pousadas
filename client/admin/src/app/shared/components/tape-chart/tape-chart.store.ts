// Lógica e estado do tape chart reutilizável — separada da UI (tape-chart.component.ts).
import {
  DestroyRef,
  Directive,
  InputSignal,
  OnInit,
  OutputEmitterRef,
  computed,
  effect,
  inject,
  input,
  output,
  signal,
} from '@angular/core';
import { Router } from '@angular/router';
import { AcomodacoesApi } from '@core/api/acomodacoes.api';
import { ReservasApi } from '@core/api/reservas.api';
import { Acomodacao } from '@core/models/catalogo.models';
import { StatusReserva } from '@core/models/comum.models';
import { Bloqueio, MapaQuarto, ReservaResumo } from '@core/models/reservas.models';
import { ConfirmService } from '@core/services/confirm.service';
import { NotifyService } from '@core/services/notify.service';
import { RealtimeService } from '@core/services/realtime.service';

const DIA_MS = 86_400_000;
const JANELA_PADRAO = 14;
export const JANELA_OPCOES = [7, 14, 30] as const;
const COL_W = 92;
const ROW_H = 46;
/** Check-in ~14h / check-out ~11h: a barra ocupa metade da célula nas pontas,
    permitindo mostrar saída e chegada do mesmo quarto no mesmo dia. */
const MEIA_CEL = COL_W / 2;

/** Tape chart de ocupação (14 dias × acomodações) com drag-to-move e walk-in. */
@Directive()
export abstract class TapeChartStore implements OnInit {
  private readonly acomodacoesApi = inject(AcomodacoesApi);
  private readonly reservasApi = inject(ReservasApi);
  private readonly notify = inject(NotifyService);
  private readonly confirm = inject(ConfirmService);
  private readonly router = inject(Router);
  protected readonly rt = inject(RealtimeService);
  private readonly destroyRef = inject(DestroyRef);

  /** Emitido ao clicar numa célula vazia (walk-in). */
  abstract readonly novaReserva: ReturnType<typeof output<{
    idacomodacao: number;
    entrada: string;
    saida: string;
  }>>;

  /** Estado operacional por quarto (mapa da recepção) — opcional; sem ele o chart
      mostra apenas reservas/bloqueios. */
  readonly mapa: InputSignal<MapaQuarto[]> = input<MapaQuarto[]>([]);

  /** Ação operacional no quarto — o hospedeiro decide o que executar. */
  readonly quartoAcao: OutputEmitterRef<{ q: MapaQuarto; acao: 'bloquear' | 'desbloquear' | 'limpar' | 'manut' }> =
    output<{ q: MapaQuarto; acao: 'bloquear' | 'desbloquear' | 'limpar' | 'manut' }>();

  protected readonly JANELA_OPCOES = JANELA_OPCOES;
  protected readonly janelaDias = signal<number>(JANELA_PADRAO);
  protected readonly janelaInicio = signal<Date>(this.hoje());
  protected readonly dias = computed(() =>
    Array.from({ length: this.janelaDias() }, (_, i) => this.addDias(this.janelaInicio(), i)),
  );
  /** Colunas da grade — cabeçalho e rodapé seguem a janela de zoom atual. */
  protected readonly colunasCss = computed(
    () => `180px repeat(${this.janelaDias()}, ${COL_W}px)`,
  );
  protected readonly eventos = signal<ReservaResumo[]>([]);
  protected readonly bloqueios = signal<Bloqueio[]>([]);
  protected readonly acomodacoes = signal<Acomodacao[]>([]);
  /** Tarifa do dia por acomodação — `${idacomodacao}|${iso}` → valor. */
  protected readonly precos = signal<Map<string, number>>(new Map());
  protected readonly carregando = signal(true);
  /** getter (não campo): a recepção fica aberta o turno todo — após a
      meia-noite, check-in rápido e KPIs do dia precisam seguir o novo dia. */
  protected get hojeIso(): string {
    return this.isoLocal(new Date());
  }

  // ---- busca, filtros, grupos e drawer ---------------------------------------

  /** Busca livre — casa nome do hóspede, nº da reserva, nome ou nº da acomodação. */
  readonly busca = signal('');
  /** Status de reserva visíveis nas barras (todos ligados por padrão). */
  readonly filtroStatus = signal<Set<StatusReserva>>(new Set(['p', 'i', 'f', 'c']));
  /** Grupos de acomodação recolhidos (por nome do tipo). */
  readonly gruposFechados = signal<Set<string>>(new Set());
  /** Reserva selecionada no painel lateral — clique abre, não navega. */
  readonly selecionada = signal<ReservaResumo | null>(null);
  readonly legendaAberta = signal(false);
  readonly checkinEmAndamento = signal(false);

  // ---- modos de visualização (estilo Google Agenda) ----------------------------

  /** 'tape' = grade acomodação×dia · 'mes' = mês com ocupação · 'agenda' = lista. */
  readonly modo = signal<'tape' | 'mes' | 'agenda'>('tape');

  /** Semanas (domingo→sábado) do mês onde a janela começa — visão mensal. */
  protected readonly mesSemanas = computed(() => {
    const ref = this.janelaInicio();
    const pri = new Date(ref.getFullYear(), ref.getMonth(), 1);
    const ini = new Date(pri);
    ini.setDate(ini.getDate() - ini.getDay());
    const semanas: Date[][] = [];
    for (let s = 0; s < 6; s++) {
      const sem: Date[] = [];
      for (let i = 0; i < 7; i++) sem.push(this.addDias(ini, s * 7 + i));
      semanas.push(sem);
      if (sem[6].getMonth() !== ref.getMonth() || (sem[6].getMonth() === ref.getMonth() && this.addDias(sem[6], 1).getMonth() !== ref.getMonth())) {
        if (s >= 3) break;
      }
    }
    return semanas;
  });

  /** Título do mês exibido ("novembro de 2026"). */
  protected readonly mesTitulo = computed(() =>
    this.janelaInicio().toLocaleDateString('pt-BR', { month: 'long', year: 'numeric' }),
  );

  /** Chegadas/saídas do dia — badges da visão mensal. */
  chegadasEm(d: Date): number {
    const iso = this.isoLocal(d);
    // Hoje inclui pendentes atrasadas (entrada <= hoje, saída não passou) —
    // mesmo critério do podeCheckin; outros dias contam a chegada exata.
    if (iso === this.hojeIso) {
      return this.eventos().filter(
        (e) => e.status === 'p' && e.entradaprevista <= iso && iso < e.saidaprevista,
      ).length;
    }
    return this.eventos().filter((e) => e.status !== 'c' && e.entradaprevista === iso).length;
  }

  saidasEm(d: Date): number {
    const iso = this.isoLocal(d);
    return this.eventos().filter((e) => e.status !== 'c' && e.saidaprevista === iso).length;
  }

  /** Reservas da janela ordenadas por entrada — visão Agenda. */
  protected readonly agendaItens = computed(() =>
    this.eventos()
      .filter((e) => this.filtroStatus().has(e.status))
      .slice()
      .sort((a, b) => a.entradaprevista.localeCompare(b.entradaprevista)),
  );

  /** Tipo/categoria por acomodação — vem do mapa da recepção quando presente. */
  private readonly tipoPorAcom = computed(() => {
    const m = new Map<number, string>();
    for (const q of this.mapa()) if (q.tipo) m.set(q.id, q.tipo);
    return m;
  });

  /** Reserva visível na grade respeitando o filtro de status. */
  private passaFiltro(e: ReservaResumo): boolean {
    return this.filtroStatus().has(e.status);
  }

  /** Linhas da grade: grupos de acomodações recolhíveis + filtro de busca. */
  protected readonly grupos = computed(() => {
    const termo = this.busca().trim().toLowerCase();
    const porTipo = new Map<string, Acomodacao[]>();
    for (const a of this.acomodacoes()) {
      const t = this.tipoPorAcom().get(a.id) ?? 'Acomodações';
      const l = porTipo.get(t) ?? [];
      l.push(a);
      porTipo.set(t, l);
    }
    const fechados = this.gruposFechados();
    return [...porTipo.entries()]
      .map(([tipo, itens]) => ({
        tipo,
        fechado: fechados.has(tipo),
        itens: termo
          ? itens.filter(
              (a) =>
                a.nome.toLowerCase().includes(termo) ||
                String(a.numero).includes(termo) ||
                this.eventosDe(a.id).some(
                  (e) =>
                    e.cliente_nome.toLowerCase().includes(termo) ||
                    String(e.id) === termo,
                ),
            )
          : itens,
      }))
      .filter((g) => g.itens.length > 0);
  });

  /** Quartos físicos — unidades `abrange_todas` representam a pousada
      inteira, não um quarto vendável (fora do denominador de ocupação). */
  private readonly fisicos = computed(() =>
    this.acomodacoes().filter((a) => !a.abrange_todas),
  );

  /** Quartos físicos ocupados no dia — união reservas ∪ bloqueios, com
      unidade `abrange_todas` ocupando todos os quartos físicos de uma vez. */
  private ocupadosIds(iso: string): Set<number> {
    const s = new Set<number>();
    const abrange = new Set(
      this.acomodacoes()
        .filter((a) => a.abrange_todas)
        .map((a) => a.id),
    );
    const marca = (idacom: number) => {
      if (abrange.has(idacom)) this.fisicos().forEach((a) => s.add(a.id));
      else s.add(idacom);
    };
    for (const e of this.eventos()) {
      if (e.status === 'c' || e.status === 'f') continue;
      if (e.entradaprevista <= iso && iso < e.saidaprevista) marca(e.idacomodacao);
    }
    for (const b of this.bloqueios()) {
      if (b.inicio <= iso && iso < b.fim) marca(b.idacomodacao);
    }
    return s;
  }

  /** Indicadores do dia corrente — dados reais da grade já carregada. */
  protected readonly kpis = computed(() => {
    const hoje = this.hojeIso;
    let chegadas = 0;
    let saidas = 0;
    for (const e of this.eventos()) {
      if (e.status === 'c' || e.status === 'f') continue;
      // <= hoje: pendente atrasada segue precisando de check-in — mesmo
      // critério do podeCheckin e da coluna Chegadas do painel.
      if (e.entradaprevista <= hoje && e.status === 'p' && hoje < e.saidaprevista) chegadas++;
      if (e.saidaprevista === hoje && e.status === 'i') saidas++;
    }
    const total = this.fisicos().length;
    const ocupReal = this.ocupadosIds(hoje).size;
    return {
      ocupadas: ocupReal,
      livres: Math.max(0, total - ocupReal),
      chegadas,
      saidas,
      bloqueios: this.bloqueios().filter((b) => b.fim > hoje).length,
      ocupPct: total > 0 ? Math.round((ocupReal / total) * 100) : 0,
    };
  });

  private readonly STATUS: Record<StatusReserva, { rotulo: string }> = {
    p: { rotulo: 'Pendente' },
    i: { rotulo: 'Hospedado' },
    f: { rotulo: 'Finalizado' },
    c: { rotulo: 'Cancelada' },
  };

  protected readonly eventosPorAcom = computed(() => {
    const abrangeIds = new Set(
      this.acomodacoes()
        .filter((a) => a.abrange_todas)
        .map((a) => a.id),
    );
    const fisicos = this.acomodacoes().filter((a) => !a.abrange_todas);
    const m = new Map<number, ReservaResumo[]>();
    for (const e of this.eventos()) {
      // Reserva em unidade que abrange a pousada inteira desenha a barra em
      // todos os quartos físicos, além da linha da própria unidade.
      const alvos = abrangeIds.has(e.idacomodacao)
        ? [e.idacomodacao, ...fisicos.map((a) => a.id)]
        : [e.idacomodacao];
      for (const id of alvos) {
        const l = m.get(id) ?? [];
        l.push(e);
        m.set(id, l);
      }
    }
    return m;
  });

  protected readonly arrastando = signal<{ r: ReservaResumo; dx: number; dy: number } | null>(
    null,
  );
  /** Destino do arraste: quarto/datas alvo + se há conflito (preview live). */
  protected readonly arrasteInfo = computed(() => {
    const a = this.arrastando();
    if (!a) return null;
    const d = Math.round(a.dx / COL_W);
    const rows = Math.round(a.dy / ROW_H);
    const lista = this.acomodacoes();
    const idx = lista.findIndex((x) => x.id === a.r.idacomodacao);
    const alvo = lista[idx + rows] ?? null;
    const entrada = this.addDias(this.parseDia(a.r.entradaprevista), d);
    const saida = this.addDias(this.parseDia(a.r.saidaprevista), d);
    const entIso = this.isoLocal(entrada);
    const saiIso = this.isoLocal(saida);
    const conflito =
      alvo !== null && this.conflita(alvo.id, entIso, saiIso, a.r.id);
    return { alvo, entrada, saida, entIso, saiIso, conflito };
  });

  /** Há outra reserva/bloqueio ocupando [ent, sai) no quarto? */
  private conflita(idacom: number, ent: string, sai: string, ignorarReserva: number): boolean {
    const abrangeIds = new Set(
      this.acomodacoes()
        .filter((a) => a.abrange_todas)
        .map((a) => a.id),
    );
    // Quarto físico já recebe os eventos/bloqueios abrange_todas via
    // eventosDe; unidade que abrange a pousada conflita com qualquer quarto.
    const alvoAbrange = abrangeIds.has(idacom);
    for (const e of alvoAbrange ? this.eventos() : this.eventosDe(idacom)) {
      if (e.id === ignorarReserva || e.status === 'c' || e.status === 'f') continue;
      if (e.entradaprevista < sai && ent < e.saidaprevista) return true;
    }
    for (const b of this.bloqueios()) {
      if (b.idacomodacao !== idacom && !abrangeIds.has(b.idacomodacao) && !alvoAbrange) continue;
      if (b.inicio < sai && ent < b.fim) return true;
    }
    return false;
  }

  private drag: { r: ReservaResumo; x0: number; y0: number } | null = null;
  private suprimirClique = false;
  /** Remove os listeners de window do arraste/resize em andamento — sem ele
      um destroy no meio do drag deixa handlers vivos até o próximo mouseup. */
  private dragCleanup: (() => void) | null = null;
  /** Timer do debounce realtime — cancelado no destroy com o drag. */
  private rtTimer: ReturnType<typeof setTimeout> | null = null;

  private agendarRecarga(): void {
    if (this.rtTimer) clearTimeout(this.rtTimer);
    this.rtTimer = setTimeout(() => {
      this.rtTimer = null;
      this.carregarEventos();
    }, 400);
  }

  constructor() {
    this.destroyRef.onDestroy(() => {
      this.dragCleanup?.();
      if (this.rtTimer) clearTimeout(this.rtTimer);
    });
    let ultimo = -1;
    effect(() => {
      const v = this.rt.mudanca('reserva', 'acomodacao', 'bloqueio');
      if (ultimo < 0) {
        ultimo = v;
        return;
      }
      if (v !== ultimo) {
        ultimo = v;
        // debounce — rajada de deltas (sync do channel manager, vários
        // check-ins) vira 1 reload em vez de 3 requests por delta.
        this.agendarRecarga();
      }
    });
  }

  ngOnInit(): void {
    this.acomodacoesApi.listarAcomodacoes(1, 200, true).subscribe({
      next: (p) => this.acomodacoes.set(p.items),
      error: (e) => this.notify.erro(e),
    });
    this.carregarEventos();
  }

  nav(d: number): void {
    this.janelaInicio.update((x) => {
      // No modo mês, ‹ › navegam mês a mês em vez de semanas.
      if (this.modo() === 'mes') {
        return new Date(x.getFullYear(), x.getMonth() + Math.sign(d), 1);
      }
      return this.addDias(x, d);
    });
    this.carregarEventos();
  }

  /** Muda o modo de exibição; agenda/mês reaproveitam a janela carregada. */
  ver(m: 'tape' | 'mes' | 'agenda'): void {
    this.modo.set(m);
    if (m === 'mes') this.carregarMes();
  }

  /** O mês inteiro precisa estar carregado — busca a grade do período. */
  private carregarMes(): void {
    this.carregando.set(true);
    const seq = ++this.seqEv;
    const ref = this.janelaInicio();
    const ini = this.isoLocal(new Date(ref.getFullYear(), ref.getMonth(), 1));
    const fim = this.isoLocal(new Date(ref.getFullYear(), ref.getMonth() + 1, 1));
    this.reservasApi.eventosReserva(ini, fim).subscribe({
      next: (ev) => {
        if (seq !== this.seqEv) return;
        this.eventos.set(ev);
        this.carregando.set(false);
      },
      error: (e) => {
        if (seq !== this.seqEv) return;
        this.carregando.set(false);
        this.notify.erro(e);
      },
    });
  }

  /** Visão mês → clique num dia abre o tape naquela data. */
  abrirDia(d: Date): void {
    this.janelaInicio.set(d);
    this.modo.set('tape');
    this.carregarEventos();
  }

  irHoje(): void {
    this.janelaInicio.set(this.hoje());
    this.carregarEventos();
  }

  /** Zoom da janela (7 / 14 / 30 dias) — recarrega a grade no novo alcance. */
  zoom(n: number): void {
    if (this.janelaDias() === n) return;
    this.janelaDias.set(n);
    this.carregarEventos();
  }

  // sequencial — nav/zoom/realtime disparam leituras; a resposta de uma
  // janela antiga não sobrescreve nem mistura com a leitura mais nova.
  private seqEv = 0;

  carregarEventos(): void {
    this.carregando.set(true);
    const seq = ++this.seqEv;
    const ini = this.isoLocal(this.dias()[0]);
    const fim = this.isoLocal(this.addDias(this.dias()[0], this.janelaDias()));
    this.reservasApi.eventosReserva(ini, fim).subscribe({
      next: (ev) => {
        if (seq !== this.seqEv) return;
        this.eventos.set(ev);
        this.carregando.set(false);
      },
      error: (e) => {
        if (seq !== this.seqEv) return;
        this.carregando.set(false);
        this.notify.erro(e);
      },
    });
    this.reservasApi.bloqueios().subscribe({
      next: (b) => {
        if (seq === this.seqEv) this.bloqueios.set(b);
      },
      error: () => {
        if (seq === this.seqEv) this.bloqueios.set([]);
      },
    });
    this.reservasApi.precosGrade(ini, fim).subscribe({
      next: (ps) => {
        if (seq === this.seqEv)
          this.precos.set(
            new Map(
              ps.map((p) => [`${p.idacomodacao}|${p.dia.slice(0, 10)}`, Number(p.valor)] as const),
            ),
          );
      },
      error: () => {
        if (seq === this.seqEv) this.precos.set(new Map());
      },
    });
  }

  /** Tarifa do dia na célula — vazio quando a grade ainda não carregou. */
  precoDe(a: Acomodacao, d: Date): string {
    const v = this.precos().get(`${a.id}|${this.isoLocal(d)}`);
    if (v == null) return '';
    return v.toLocaleString('pt-BR', {
      style: 'currency',
      currency: 'BRL',
      maximumFractionDigits: 0,
    });
  }

  /** Quantas acomodações seguem livres no dia (sem reserva nem bloqueio). */
  livresEm(d: Date): number {
    return Math.max(0, this.fisicos().length - this.ocupadosIds(this.isoLocal(d)).size);
  }

  /** Ocupação % do dia — rodapé estilo PMS (100 = lotado). */
  ocupacaoPct(d: Date): number {
    const total = this.fisicos().length;
    if (total === 0) return 0;
    return Math.round((this.ocupadosIds(this.isoLocal(d)).size / total) * 100);
  }

  /** Posição X da linha "agora" — só quando hoje está dentro da janela. */
  protected readonly agoraL = computed(() => {
    const jIni = this.dias()[0];
    const jFim = this.addDias(jIni, this.janelaDias());
    const agora = new Date();
    if (agora < jIni || agora >= jFim) return null;
    const frac = (agora.getTime() - jIni.getTime()) / DIA_MS;
    return Math.round(180 + frac * COL_W);
  });

  // ---- mapa de quartos unificado ---------------------------------------------

  quartoDe(idacomodacao: number): MapaQuarto | undefined {
    return this.mapa().find((q) => q.id === idacomodacao);
  }

  /** Mesma semântica do mapa: bloqueado > hospedado > chega hoje > livre. */
  statusQuarto(idacomodacao: number): 'bloq' | 'ocup' | 'pend' | 'livre' {
    const q = this.quartoDe(idacomodacao);
    if (!q) return 'livre';
    if (q.bloqueado) return 'bloq';
    if (q.status_hoje === 'i') return 'ocup';
    if (q.status_hoje === 'p') return 'pend';
    return 'livre';
  }

  rotuloQuarto(idacomodacao: number): string {
    switch (this.statusQuarto(idacomodacao)) {
      case 'bloq':
        return 'Bloqueado';
      case 'ocup':
        return 'Ocupado';
      case 'pend':
        return 'Chega hoje';
      default:
        return 'Livre';
    }
  }

  bloqueiosDe(idacomodacao: number): Bloqueio[] {
    return this.bloqueios().filter((b) => b.idacomodacao === idacomodacao);
  }

  /** Geometria do overlay de bloqueio — célula inteira (bloqueio é diária cheia). */
  bloqGeo(b: Bloqueio): { l: number; w: number } | null {
    return this.geoIntervalo(b.inicio, b.fim, false);
  }

  acaoNoQuarto(q: MapaQuarto, acao: 'bloquear' | 'desbloquear' | 'limpar' | 'manut'): void {
    this.quartoAcao.emit({ q, acao });
  }

  /** Clicar na faixa hachurada remove o bloqueio daquele quarto — com
      confirmação, igual às demais ações destrutivas da recepção. */
  async desbloquear(b: Bloqueio, nomeQuarto?: string): Promise<void> {
    const ok = await this.confirm.perguntar(
      `Remover o bloqueio${nomeQuarto ? ` de ${nomeQuarto}` : ''} (${b.motivo})? O período volta à venda.`,
      { titulo: 'Desbloquear quarto', confirmar: 'Desbloquear' },
    );
    if (!ok) return;
    this.reservasApi.desbloquear(b.id).subscribe({
      next: () => {
        this.notify.ok('Bloqueio removido.');
        this.carregarEventos();
      },
      error: (e) => this.notify.erro(e),
    });
  }

  eventosDe(idacomodacao: number): ReservaResumo[] {
    return this.eventosPorAcom().get(idacomodacao) ?? [];
  }

  barGeo(r: ReservaResumo): { l: number; w: number } | null {
    return this.geoIntervalo(r.entradaprevista, r.saidaprevista);
  }

  /** Posição de qualquer intervalo [ini, fim) sobre a janela de dias.
      Padrão tape chart de PMS: a barra entra ao meio da célula no dia de
      check-in e sai ao meio no dia de check-out — saída + chegada do mesmo
      quarto no mesmo dia dividem a célula sem sobrepor. */
  protected geoIntervalo(
    inicio: string,
    fimIso: string,
    meiaCel = true,
  ): { l: number; w: number } | null {
    const ini = this.parseDia(inicio);
    const fim = this.parseDia(fimIso);
    const jIni = this.dias()[0];
    const jFim = this.addDias(jIni, this.janelaDias());
    const clipIni = ini < jIni;
    const clipFim = fim > jFim;
    const s = clipIni ? jIni : ini;
    const e = clipFim ? jFim : fim;
    if (e <= s) return null;
    const recuo = meiaCel ? MEIA_CEL : 0;
    const l = ((s.getTime() - jIni.getTime()) / DIA_MS) * COL_W + (clipIni ? 0 : recuo);
    const dir = ((e.getTime() - jIni.getTime()) / DIA_MS) * COL_W - (clipFim ? 0 : recuo);
    const w = dir - l - 3;
    return { l, w: Math.max(w, 18) };
  }

  iniciarArraste(r: ReservaResumo, ev: MouseEvent): void {
    if (r.status !== 'p' || ev.button !== 0) return;
    ev.preventDefault();
    this.drag = { r, x0: ev.clientX, y0: ev.clientY };
    const mover = (e: MouseEvent) =>
      this.arrastando.set({
        r,
        dx: e.clientX - this.drag!.x0,
        dy: e.clientY - this.drag!.y0,
      });
    const soltar = (e: MouseEvent) => {
      window.removeEventListener('mousemove', mover);
      window.removeEventListener('mouseup', soltar);
      this.dragCleanup = null;
      const dx = e.clientX - this.drag!.x0;
      const dy = e.clientY - this.drag!.y0;
      const info = this.arrasteInfo();
      this.drag = null;
      this.arrastando.set(null);
      if (Math.abs(dx) < 6 && Math.abs(dy) < 6) return;
      this.suprimirClique = true;
      setTimeout(() => (this.suprimirClique = false), 0);
      const alvo = info?.alvo;
      if (!alvo || !info) return;
      if (alvo.id === r.idacomodacao && info.entIso === r.entradaprevista) return;
      if (info.conflito) {
        this.notify.aviso(
          `${alvo.nome} já está ocupada nesse período — escolha outra data ou quarto.`,
        );
        return;
      }
      this.reservasApi
        .remanejar(r.id, {
          idacomodacao: alvo.id,
          entradaprevista: info.entIso,
          saidaprevista: info.saiIso,
        })
        .subscribe({
        next: () => {
          this.notify.ok(`Reserva de ${r.cliente_nome} remanejada para ${alvo.nome}.`);
          this.carregarEventos();
        },
        error: (err) => {
          this.notify.erro(err);
          this.carregarEventos();
        },
      });
    };
    window.addEventListener('mousemove', mover);
    window.addEventListener('mouseup', soltar);
    this.dragCleanup = () => {
      window.removeEventListener('mousemove', mover);
      window.removeEventListener('mouseup', soltar);
      this.drag = null;
      this.arrastando.set(null);
    };
  }

  cliqueReserva(r: ReservaResumo): void {
    if (this.suprimirClique) return;
    this.selecionada.set(r);
  }

  fecharSel(): void {
    this.selecionada.set(null);
  }

  abrirReserva(r: ReservaResumo): void {
    void this.router.navigate(['/reservas', r.id]);
  }

  /** Check-in rápido direto do painel — mesma ação da tela de reservas. */
  checkinRapido(r: ReservaResumo): void {
    if (this.checkinEmAndamento()) return;
    this.checkinEmAndamento.set(true);
    this.reservasApi.checkin(r.id).subscribe({
      next: () => {
        this.checkinEmAndamento.set(false);
        this.notify.ok(`Check-in de ${r.cliente_nome} registrado.`);
        this.selecionada.set(null);
        this.carregarEventos();
      },
      error: (e) => {
        this.checkinEmAndamento.set(false);
        this.notify.erro(e);
      },
    });
  }

  toggleFiltro(s: StatusReserva): void {
    this.filtroStatus.update((f) => {
      const n = new Set(f);
      if (n.has(s)) n.delete(s);
      else n.add(s);
      return n;
    });
  }

  toggleGrupo(tipo: string): void {
    this.gruposFechados.update((g) => {
      const n = new Set(g);
      if (n.has(tipo)) n.delete(tipo);
      else n.add(tipo);
      return n;
    });
  }

  /** Salta a janela para a data escolhida no seletor. */
  irPara(iso: string): void {
    if (!iso) return;
    this.janelaInicio.set(this.parseDia(iso));
    this.carregarEventos();
  }

  inicioIso(): string {
    return this.isoLocal(this.dias()[0]);
  }

  /** Barras visíveis de uma acomodação — respeita o filtro de status. */
  barrasDe(idacomodacao: number): ReservaResumo[] {
    return this.eventosDe(idacomodacao).filter((e) => this.passaFiltro(e));
  }

  /** Noites da estadia (checkout não conta como noite ocupada). */
  noites(r: ReservaResumo): number {
    return Math.round(
      (this.parseDia(r.saidaprevista).getTime() - this.parseDia(r.entradaprevista).getTime()) /
        DIA_MS,
    );
  }

  fmtValor(v: string | null): string {
    if (!v) return '—';
    return Number(v).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });
  }

  /** Check-in liberado quando a entrada já chegou e a saída ainda não passou. */
  podeCheckin(r: ReservaResumo): boolean {
    return r.status === 'p' && r.entradaprevista <= this.hojeIso && this.hojeIso < r.saidaprevista;
  }

  // ---- redimensionar estadia (handles nas pontas da barra) -------------------

  /** Arraste da ponta esquerda ajusta o check-in; da direita, o check-out. */
  iniciarResize(r: ReservaResumo, ev: MouseEvent, borda: 'inicio' | 'fim'): void {
    if (r.status !== 'p' || ev.button !== 0) return;
    ev.preventDefault();
    ev.stopPropagation();
    const x0 = ev.clientX;
    const soltar = (e: MouseEvent) => {
      window.removeEventListener('mouseup', soltar);
      this.dragCleanup = null;
      const d = Math.round((e.clientX - x0) / COL_W);
      this.suprimirClique = true;
      setTimeout(() => (this.suprimirClique = false), 0);
      if (d === 0) return;
      const entrada = this.addDias(this.parseDia(r.entradaprevista), borda === 'inicio' ? d : 0);
      const saida = this.addDias(this.parseDia(r.saidaprevista), borda === 'fim' ? d : 0);
      if (saida <= entrada || saida.getTime() - entrada.getTime() > 30 * DIA_MS) {
        this.notify.aviso('A estadia precisa ter entre 1 e 30 noites.');
        return;
      }
      const entIso = this.isoLocal(entrada);
      const saiIso = this.isoLocal(saida);
      if (this.conflita(r.idacomodacao, entIso, saiIso, r.id)) {
        this.notify.aviso('O novo período conflita com outra reserva ou bloqueio.');
        return;
      }
      this.reservasApi
        .remanejar(r.id, { idacomodacao: r.idacomodacao, entradaprevista: entIso, saidaprevista: saiIso })
        .subscribe({
          next: () => {
            this.notify.ok(`Estadia de ${r.cliente_nome} ajustada (${entIso} → ${saiIso}).`);
            this.carregarEventos();
          },
          error: (err) => {
            this.notify.erro(err);
            this.carregarEventos();
          },
        });
    };
    window.addEventListener('mouseup', soltar);
    this.dragCleanup = () => window.removeEventListener('mouseup', soltar);
  }

  novaReservaEm(a: Acomodacao, d: Date): void {
    this.novaReserva.emit({
      idacomodacao: a.id,
      entrada: this.isoLocal(d),
      saida: this.isoLocal(this.addDias(d, 1)),
    });
  }

  stRotulo(s: StatusReserva): string {
    return this.STATUS[s]?.rotulo ?? s;
  }

  nomeCompleto(nome: string): string {
    return nome
      .trim()
      .split(/\s+/)
      .filter(Boolean)
      .map((p) => p[0].toUpperCase() + p.slice(1).toLowerCase())
      .join(' ');
  }

  parseDia(s: string): Date {
    const [y, m, d] = s.slice(0, 10).split('-').map(Number);
    return new Date(y, m - 1, d);
  }

  isoLocal(d: Date): string {
    const m = String(d.getMonth() + 1).padStart(2, '0');
    const dia = String(d.getDate()).padStart(2, '0');
    return `${d.getFullYear()}-${m}-${dia}`;
  }

  private addDias(d: Date, n: number): Date {
    const r = new Date(d);
    r.setDate(r.getDate() + n);
    return r;
  }

  private hoje(): Date {
    const d = new Date();
    d.setHours(0, 0, 0, 0);
    return d;
  }
}
