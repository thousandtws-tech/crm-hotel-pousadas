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
import { forkJoin, fromEvent, of } from 'rxjs';
import { DOCUMENT } from '@angular/common';
import { CheckoutsConfirmadosService } from '@core/services/checkouts-confirmados.service';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { Router } from '@angular/router';
import { AcomodacoesApi } from '@core/api/acomodacoes.api';
import { ReservasApi } from '@core/api/reservas.api';
import { Acomodacao } from '@core/models/catalogo.models';
import { StatusReserva } from '@core/models/comum.models';
import { agruparEstadias } from '../estadia-agrupada';
import { Bloqueio, MapaQuarto, ReservaResumo } from '@core/models/reservas.models';
import { ConfirmService } from '@core/services/confirm.service';
import { NotifyService } from '@core/services/notify.service';
import { RealtimeService } from '@core/services/realtime.service';

const DIA_MS = 86_400_000;
const JANELA_PADRAO = 14;
export const JANELA_OPCOES = [7, 14, 30] as const;
const COL_W = 92;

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
  private readonly checkoutsConfirmados = inject(CheckoutsConfirmadosService);
  private readonly documento = inject(DOCUMENT);

  /** Emitido ao clicar numa célula vazia (walk-in). */
  abstract readonly novaReserva: ReturnType<typeof output<{
    idacomodacao: number;
    entrada: string;
    saida: string;
  }>>;

  /** Estado operacional por quarto (mapa da recepção) — opcional; sem ele o chart
      mostra apenas reservas/bloqueios. */
  readonly mapa: InputSignal<MapaQuarto[]> = input<MapaQuarto[]>([]);

  readonly hospedados = input<ReservaResumo[]>([]);
  /** A recepção também atualiza a situação dos quartos ao fechar um detalhe. */
  readonly turnoAtualizando = input(false);
  readonly periodo = signal<{ quarto: Acomodacao; entrada: string } | null>(null);
  readonly editandoDestino = signal(false);
  readonly salvandoDestino = signal(false);
  readonly erroGrade = signal(false);
  protected readonly erroAcomodacoes = signal(false);
  protected readonly carregandoAcomodacoes = signal(true);
  protected readonly atualizandoEventos = signal(true);
  private readonly acomodacoesConsultadas = signal(false);
  private readonly janelaConsultada = signal<string | null>(null);
  protected readonly gradePronta = computed(() => {
    const { ini, fim } = this.intervaloGrade();
    return this.acomodacoesConsultadas() && this.janelaConsultada() === `${ini}/${fim}`;
  });
  protected readonly hojeNaGrade = computed(() => {
    const { ini, fim } = this.intervaloGrade();
    return ini <= this.hojeIso && this.hojeIso < fim;
  });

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
  private readonly eventosRecebidos = signal<ReservaResumo[]>([]);
  protected readonly eventos = computed(() => {
    const hospedados = new Set(this.hospedados().map(r => r.id));
    const finalizados = this.checkoutsConfirmados.ids();
    return this.eventosRecebidos().map(r => {
      if ((r.status === 'i' || r.status === 'p') && finalizados.has(r.id)) return { ...r, status: 'f' as const };
      return r.status === 'p' && hospedados.has(r.id) ? { ...r, status: 'i' as const } : r;
    });
  });
  readonly bloqueiosCompartilhados = input<Bloqueio[] | null>(null);
  readonly bloqueiosAlterados = output<void>();
  private readonly bloqueiosProprios = signal<Bloqueio[]>([]);
  protected readonly bloqueios = computed(() => this.bloqueiosCompartilhados() ?? this.bloqueiosProprios());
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
  /** Status de reserva visíveis nas barras (histórico sob demanda). */
  readonly filtroStatus = signal<Set<StatusReserva>>(new Set(['p', 'i']));
  /** Grupos de acomodação recolhidos (por nome do tipo). */
  readonly gruposFechados = signal<Set<string>>(new Set());
  /** Reserva selecionada no painel inferior — clique abre, não navega. */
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

  // O filtro decide quais barras aparecem. O saldo sempre inclui a estadia inteira.
  protected readonly estadiaPorReserva = computed(() => {
    const indice = new Map<number, ReservaResumo[]>();
    for (const grupo of agruparEstadias(this.eventos())) {
      if (grupo.length > 1) {
        grupo.sort((a,b) => a.id - b.id);
        for (const r of grupo) indice.set(r.id, grupo);
      }
    }
    return indice;
  });

  protected readonly agendaAgrupada = computed(() => {
    const unicos = new Map<number, ReservaResumo[]>();
    const busca = this.busca().trim().toLowerCase();
    for (const r of this.agendaItens()) {
      if (busca && !r.cliente_nome.toLowerCase().includes(busca) &&
          !r.acomodacao_nome.toLowerCase().includes(busca) &&
          !String(r.acomodacao_numero).includes(busca) && String(r.id) !== busca) continue;
      const grupo = this.estadiaPorReserva().get(r.id) ?? [r];
      unicos.set(grupo[0].id, grupo);
    }
    return [...unicos.values()];
  });

  // Exibe o nome na primeira linha visível, inclusive após busca ou recolhimento.
  protected readonly titularVisivel = computed(() => {
    const primeiro = new Map<number, number>();
    for (const categoria of this.grupos()) {
      if (categoria.fechado) continue;
      for (const a of categoria.itens) {
        for (const r of this.barrasDe(a.id)) {
          const grupo = this.estadiaPorReserva().get(r.id);
          if (grupo && !primeiro.has(grupo[0].id)) primeiro.set(grupo[0].id, r.id);
        }
      }
    }
    return primeiro;
  });

  protected abrirQuarto(id: number): void {
    const reserva = this.eventos().find(r => r.id === id);
    if (reserva) this.abrirReserva(reserva);
  }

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

  protected readonly inventario = computed(() => {
    const dias = this.modo() === 'mes' ? this.mesSemanas().flat() : this.dias();
    const hoje = this.hojeIso;
    const datas = new Set([hoje, ...dias.map((dia) => this.isoLocal(dia))]);
    const resultado = new Map<string, { reservados: number; bloqueados: number; livres: number }>();
    const quartos = this.fisicos();
    for (const iso of datas) {
      let reservados = 0;
      let bloqueados = 0;
      let livres = 0;
      for (const q of quartos) {
        const reservado = this.eventosDe(q.id).some(e => e.status !== 'c' &&
          (e.status !== 'f' || iso < hoje) &&
          e.entradaprevista <= iso && iso < e.saidaprevista);
        const bloqueado = this.bloqueiosDe(q.id).some(b => b.inicio <= iso && iso <= b.fim);
        if (reservado) reservados++;
        if (bloqueado) bloqueados++;
        if (!reservado && !bloqueado) livres++;
      }
      resultado.set(iso, { reservados, bloqueados, livres });
    }
    return resultado;
  });

  protected readonly kpis = computed(() => {
    const hoje = this.hojeIso;
    const total = this.fisicos().length;
    const livres = this.inventario().get(hoje)?.livres ?? total;
    const ocupadas = total - livres;
    const eventos = this.eventos();

    return {
      ocupadas,
      livres,
      chegadas: eventos.filter((r) => this.podeCheckin(r)).length,
      saidas: eventos.filter((r) => r.status === 'i' && r.saidaprevista === hoje).length,
      bloqueios: this.bloqueios().filter((b) => b.fim >= hoje).length,
      ocupPct: total > 0 ? Math.round((ocupadas / total) * 100) : 0,
    };
  });

  protected readonly prontos = computed(() => {
    const ocupados = new Set(this.hospedados().map(r => r.idacomodacao));
    if (this.acomodacoes().some(a => a.abrange_todas && ocupados.has(a.id))) return 0;
    return this.fisicos().filter(a => {
      const q = this.quartoDe(a.id);
      return q && !ocupados.has(a.id) && q.status_hoje !== 'i' && !q.bloqueado &&
        q.limpeza_pendente === 0 && q.manut_aberta === 0;
    }).length;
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

  protected readonly arrastando = signal<{ r: ReservaResumo; dx: number; dy: number; alvoId: number | null } | null>(
    null,
  );
  protected readonly ajusteEstadia = signal<{
    id: number;
    entrada: string;
    saida: string;
    geo: { l: number; w: number } | null;
    aviso: string;
  } | null>(null);
  /** Destino do arraste: quarto/datas alvo + se há conflito (preview live). */
  protected readonly arrasteInfo = computed(() => {
    const a = this.arrastando();
    if (!a) return null;
    const d = Math.round(a.dx / COL_W);
    const alvo = this.acomodacoes().find(q => q.id === a.alvoId) ?? null;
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
      if (b.inicio < sai && ent <= b.fim) return true;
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

  private pendencias = { eventos: false, tarifas: false, acomodacoes: false };
  private agendarRecarga(eventos: boolean, tarifas: boolean, acomodacoes: boolean): void {
    this.pendencias.eventos ||= eventos;
    this.pendencias.tarifas ||= tarifas;
    this.pendencias.acomodacoes ||= acomodacoes;
    if (this.rtTimer) clearTimeout(this.rtTimer);
    this.rtTimer = setTimeout(() => {
      this.rtTimer = null;
      const p = this.pendencias;
      this.pendencias = { eventos: false, tarifas: false, acomodacoes: false };
      if (p.acomodacoes) this.carregarAcomodacoes();
      if (p.eventos) this.carregarEventos(false, true);
      if (p.tarifas) this.carregarPrecos();
    }, 400);
  }

  constructor() {
    this.destroyRef.onDestroy(() => {
      this.dragCleanup?.();
      if (this.rtTimer) clearTimeout(this.rtTimer);
    });
    this.checkoutsConfirmados.confirmado$.pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe(() => this.carregarEventos(false, this.gradePronta()));
    fromEvent(this.documento, 'visibilitychange').pipe(takeUntilDestroyed(this.destroyRef)).subscribe(() => {
      if (this.documento.visibilityState === 'visible') this.carregarEventos(false, this.gradePronta());
    });
    let anteriores: number[] | null = null;
    effect(() => {
      const compartilhados = this.bloqueiosCompartilhados() !== null;
      const atuais = [
        this.rt.mudanca('reserva'),
        this.rt.mudanca('bloqueio'),
        this.rt.mudanca('tarifa_periodo', 'tarifa_ocupacao'),
        this.rt.mudanca('acomodacao'),
      ];
      const prev = anteriores;
      anteriores = atuais;
      if (!prev) return;
      const mudou = atuais.map((v, i) => v !== prev[i]);
      if (mudou.some(Boolean)) {
        this.agendarRecarga(mudou[0] || (!compartilhados && mudou[1]) || mudou[3], mudou[2] || mudou[3], mudou[3]);
      }
    });
  }

  ngOnInit(): void {
    this.carregarAcomodacoes();
    this.carregarEventos();
  }

  recarregarGrade(): void {
    this.carregarAcomodacoes();
    this.carregarEventos(true, this.gradePronta());
  }

  private seqAcomodacoes = 0;
  private carregarAcomodacoes(): void {
    const seq = ++this.seqAcomodacoes;
    this.carregandoAcomodacoes.set(true);
    this.erroAcomodacoes.set(false);
    this.acomodacoesApi.listarAcomodacoes(1, 200, true).pipe(takeUntilDestroyed(this.destroyRef)).subscribe({
      next: (p) => {
        if (seq !== this.seqAcomodacoes) return;
        this.carregandoAcomodacoes.set(false);
        if (!Array.isArray(p?.items)) {
          this.erroAcomodacoes.set(true);
          return;
        }
        this.acomodacoes.set(p.items);
        this.acomodacoesConsultadas.set(true);
      },
      error: () => {
        if (seq !== this.seqAcomodacoes) return;
        this.carregandoAcomodacoes.set(false);
        this.erroAcomodacoes.set(true);
      },
    });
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
    this.carregarEventos();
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

  carregarEventos(atualizarPrecos = true, emFundo = false): void {
    if (!emFundo) {
      this.carregando.set(true);
      this.periodo.set(null);
    }
    this.erroGrade.set(false);
    this.atualizandoEventos.set(true);
    const seq = ++this.seqEv;
    const { ini, fim } = this.intervaloGrade();
    forkJoin({
      eventos: this.reservasApi.eventosReserva(ini, fim),
      bloqueios: this.bloqueiosCompartilhados() === null ? this.reservasApi.bloqueios() : of(null),
    }).pipe(takeUntilDestroyed(this.destroyRef)).subscribe({
      next: ({ eventos, bloqueios }) => {
        if (seq !== this.seqEv) return;
        this.atualizandoEventos.set(false);
        this.carregando.set(false);
        if (!Array.isArray(eventos) || (bloqueios !== null && !Array.isArray(bloqueios))) {
          this.erroGrade.set(true);
          return;
        }
        this.janelaConsultada.set(`${ini}/${fim}`);
        this.eventosRecebidos.set(eventos);
        if (bloqueios !== null) this.bloqueiosProprios.set(bloqueios);
        const atual = this.selecionada();
        if (atual) this.selecionada.set(eventos.find(r => r.id === atual.id) ?? null);
      },
      error: () => {
        if (seq !== this.seqEv) return;
        this.erroGrade.set(true);
        this.atualizandoEventos.set(false);
        this.carregando.set(false);
      },
    });
    if (atualizarPrecos) this.carregarPrecos();
  }

  private intervaloGrade(): { ini: string; fim: string } {
    const dias = this.modo() === 'mes' ? this.mesSemanas().flat() : this.dias();
    return { ini: this.isoLocal(dias[0]), fim: this.isoLocal(this.addDias(dias[dias.length - 1], 1)) };
  }

  private seqPrecos = 0;
  private carregarPrecos(): void {
    const { ini, fim } = this.intervaloGrade();
    const seq = ++this.seqPrecos;
    this.reservasApi.precosGrade(ini, fim).pipe(takeUntilDestroyed(this.destroyRef)).subscribe({
      next: (ps) => {
        if (seq === this.seqPrecos)
          this.precos.set(
            new Map(
              ps.map((p) => [`${p.idacomodacao}|${p.dia.slice(0, 10)}`, Number(p.valor)] as const),
            ),
          );
      },
      error: () => {
        if (seq === this.seqPrecos) this.precos.set(new Map());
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
      minimumFractionDigits: 0,
      maximumFractionDigits: 2,
    });
  }

  /** Quantas acomodações seguem livres no dia (sem reserva nem bloqueio). */
  livresEm(d: Date): number {
    return this.inventario().get(this.isoLocal(d))?.livres ?? 0;
  }

  /** Ocupação % do dia — rodapé estilo PMS (100 = lotado). */
  ocupacaoPct(d: Date): number {
    const total = this.fisicos().length;
    if (total === 0) return 0;
    return Math.round(((this.inventario().get(this.isoLocal(d))?.reservados ?? 0) / total) * 100);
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
  statusQuarto(idacomodacao: number): 'bloq' | 'ocup' | 'pend' | 'livre' | 'conferir' {
    const q = this.quartoDe(idacomodacao);
    if (!q) return 'livre';
    if (q.bloqueado) return 'bloq';
    if (q.status_hoje === 'i' && q.idreserva_hoje != null && this.checkoutsConfirmados.ids().has(q.idreserva_hoje)) return 'conferir';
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
      case 'conferir':
        return 'A confirmar';
      default:
        return 'Livre';
    }
  }

  bloqueiosDe(idacomodacao: number): Bloqueio[] {
    return this.bloqueios().filter(b => b.idacomodacao === idacomodacao ||
      this.acomodacoes().some(a => a.abrange_todas && a.id === b.idacomodacao));
  }

  /** Geometria do overlay de bloqueio — célula inteira (bloqueio é diária cheia). */
  bloqGeo(b: Bloqueio): { l: number; w: number } | null {
    return this.geoIntervalo(b.inicio, this.isoLocal(this.addDias(this.parseDia(b.fim), 1)), false);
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
        if (this.bloqueiosCompartilhados() !== null) this.bloqueiosAlterados.emit();
        else this.carregarEventos(false);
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
    const clipFim = fim >= jFim;
    const s = clipIni ? jIni : ini;
    const e = clipFim ? jFim : fim;
    if (fim < jIni || ini >= jFim || (fim <= jIni && !meiaCel)) return null;
    const recuo = meiaCel ? MEIA_CEL : 0;
    const l = ((s.getTime() - jIni.getTime()) / DIA_MS) * COL_W + (clipIni ? 0 : recuo);
    const dir = ((e.getTime() - jIni.getTime()) / DIA_MS) * COL_W + (clipFim ? 0 : recuo);
    const w = dir - l - 3;
    return { l, w: Math.max(w, 18) };
  }

  iniciarArraste(r: ReservaResumo, ev: MouseEvent): void {
    if (r.status !== 'p' || ev.button !== 0 || this.dragCleanup || this.salvandoDestino()) return;
    ev.preventDefault();
    this.drag = { r, x0: ev.clientX, y0: ev.clientY };
    const alvoEm = (e: MouseEvent) => {
      const linha = document.elementFromPoint(e.clientX, e.clientY)?.closest<HTMLElement>('[data-quarto]');
      return linha ? Number(linha.dataset['quarto']) : null;
    };
    const mover = (e: MouseEvent) =>
      this.arrastando.set({
        r,
        alvoId: alvoEm(e),
        dx: e.clientX - this.drag!.x0,
        dy: e.clientY - this.drag!.y0,
      });
    const soltar = (e: MouseEvent) => {
      window.removeEventListener('mousemove', mover);
      window.removeEventListener('mouseup', soltar);
      this.dragCleanup = null;
      const dx = e.clientX - this.drag!.x0;
      const dy = e.clientY - this.drag!.y0;
      this.arrastando.set({ r, dx, dy, alvoId: alvoEm(e) });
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
      void this.confirmarDestino(r, alvo.id, info.entIso, info.saiIso);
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
    this.periodo.set(null);
    this.editandoDestino.set(false);
    this.selecionada.set(r);
    this.carregarEventos(false, true);
  }

  fecharSel(): void {
    this.selecionada.set(null);
  }

  abrirReserva(r: ReservaResumo, checkout = false): void {
    this.fecharSel();
    const rota = this.router.url.startsWith('/recepcao') ? '/recepcao/reserva' : '/reservas';
    void this.router.navigate([rota, r.id], { queryParams: checkout ? { acao: 'checkout' } : {} });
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
        this.eventosRecebidos.update(xs => xs.map(x => x.id === r.id ? { ...x, status: 'i' } : x));
        this.carregarEventos(false, true);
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
  iniciarResize(r: ReservaResumo, ev: PointerEvent, borda: 'inicio' | 'fim'): void {
    if (r.status !== 'p' || ev.button !== 0 || this.dragCleanup || this.salvandoDestino()) return;
    ev.preventDefault();
    ev.stopPropagation();
    const alca = ev.currentTarget as HTMLElement;
    const trilho = alca.closest('.tape-scroll');
    const scroll0 = trilho?.scrollLeft ?? 0;
    const x0 = ev.clientX;
    const ponteiro = ev.pointerId;
    const entradaOriginal = this.parseDia(r.entradaprevista);
    const saidaOriginal = this.parseDia(r.saidaprevista);

    const calcular = (x: number) => {
      const dx = x - x0 + (trilho?.scrollLeft ?? 0) - scroll0;
      const d = Math.sign(dx) * Math.round(Math.abs(dx) / COL_W);
      const inicio = this.addDias(entradaOriginal, borda === 'inicio' ? d : 0);
      const fim = this.addDias(saidaOriginal, borda === 'fim' ? d : 0);
      const entrada = this.isoLocal(inicio);
      const saida = this.isoLocal(fim);
      const valida = this.duracaoValida(inicio, fim);
      const conflito = valida && this.conflita(r.idacomodacao, entrada, saida, r.id);
      const aviso = !valida ? 'Estadia de 1 a 30 noites' : conflito ? 'Período indisponível' : '';
      return { id: r.id, entrada, saida, geo: valida ? this.geoIntervalo(entrada, saida) : null, aviso };
    };
    const mover = (e: PointerEvent) => {
      if (e.pointerId === ponteiro) this.ajusteEstadia.set(calcular(e.clientX));
    };
    const limpar = () => {
      window.removeEventListener('pointermove', mover);
      window.removeEventListener('pointerup', soltar);
      alca.removeEventListener('lostpointercapture', limpar);
      window.removeEventListener('blur', limpar);
      if (alca.hasPointerCapture(ponteiro)) alca.releasePointerCapture(ponteiro);
      this.ajusteEstadia.set(null);
      this.dragCleanup = null;
    };
    const soltar = (e: PointerEvent) => {
      if (e.pointerId !== ponteiro) return;
      const { entrada, saida } = calcular(e.clientX);
      limpar();
      this.suprimirClique = true;
      setTimeout(() => (this.suprimirClique = false), 0);
      if (entrada !== r.entradaprevista || saida !== r.saidaprevista) {
        void this.confirmarDestino(r, r.idacomodacao, entrada, saida);
      }
    };
    alca.setPointerCapture(ponteiro);
    alca.addEventListener('lostpointercapture', limpar);
    window.addEventListener('blur', limpar);
    window.addEventListener('pointermove', mover);
    window.addEventListener('pointerup', soltar);
    this.dragCleanup = limpar;
  }

  private duracaoValida(entrada: Date, saida: Date): boolean {
    const noites = Math.round((saida.getTime() - entrada.getTime()) / DIA_MS);
    return noites >= 1 && noites <= 30;
  }

  async confirmarDestino(r: ReservaResumo, quarto: number, entrada: string, saida: string): Promise<void> {
    if (this.salvandoDestino() || r.status !== 'p') return;
    const alvo = this.acomodacoes().find(a => a.id === quarto);
    if (!alvo || !this.duracaoValida(this.parseDia(entrada), this.parseDia(saida))) {
      this.notify.aviso('Escolha o quarto e uma estadia de 1 a 30 noites.');
      return;
    }
    if (this.conflita(quarto, entrada, saida, r.id)) {
      this.notify.aviso('Há uma reserva ou bloqueio no período escolhido.');
      return;
    }
    const data = (iso: string) => this.parseDia(iso).toLocaleDateString('pt-BR');
    this.salvandoDestino.set(true);
    const ok = await this.confirm.perguntar(
      `De ${r.acomodacao_nome} nº ${r.acomodacao_numero} (${data(r.entradaprevista)} a ${data(r.saidaprevista)}) para ${alvo.nome} nº ${alvo.numero} (${data(entrada)} a ${data(saida)}).`,
      { titulo: `Remanejar ${r.cliente_nome}?`, confirmar: 'Confirmar alteração' });
    if (!ok) { this.salvandoDestino.set(false); return; }
    this.reservasApi.remanejar(r.id, { idacomodacao: quarto, entradaprevista: entrada, saidaprevista: saida }).subscribe({
      next: () => {
        this.salvandoDestino.set(false);
        this.editandoDestino.set(false);
        this.notify.ok('Reserva remanejada.');
        this.carregarEventos();
      },
      error: e => { this.salvandoDestino.set(false); this.notify.erro(e); this.carregarEventos(); },
    });
  }

  indisponivel(a: Acomodacao, d: Date): boolean {
    const iso = this.isoLocal(d);
    return this.conflita(a.id, iso, this.isoLocal(this.addDias(d, 1)), -1);
  }

  novaReservaEm(a: Acomodacao, d: Date): void {
    const iso = this.isoLocal(d);
    const p = this.periodo();
    if (p && a.id === p.quarto.id && iso > p.entrada) {
      this.reservarAte(iso);
    } else if (!this.indisponivel(a, d)) {
      this.fecharSel();
      this.periodo.set({ quarto: a, entrada: iso });
    }
  }

  reservarAte(saida: string): void {
    const p = this.periodo();
    if (!p) return;
    if (!saida || saida <= p.entrada || this.conflita(p.quarto.id, p.entrada, saida, -1)) {
      this.notify.aviso('Escolha uma saída após a entrada, com todas as noites disponíveis.');
      return;
    }
    this.periodo.set(null);
    this.novaReserva.emit({ idacomodacao: p.quarto.id, entrada: p.entrada, saida });
  }

  stRotulo(s: StatusReserva): string {
    return this.STATUS[s]?.rotulo ?? s;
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
