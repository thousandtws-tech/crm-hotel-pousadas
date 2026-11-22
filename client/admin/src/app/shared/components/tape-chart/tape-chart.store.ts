// Lógica e estado do tape chart reutilizável — separada da UI (tape-chart.component.ts).
import {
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
  private readonly router = inject(Router);
  protected readonly rt = inject(RealtimeService);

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
  protected readonly hojeIso = this.isoLocal(new Date());

  private readonly STATUS: Record<StatusReserva, { rotulo: string }> = {
    p: { rotulo: 'Pendente' },
    i: { rotulo: 'Hospedado' },
    f: { rotulo: 'Finalizado' },
    c: { rotulo: 'Cancelada' },
  };

  protected readonly eventosPorAcom = computed(() => {
    const m = new Map<number, ReservaResumo[]>();
    for (const e of this.eventos()) {
      const l = m.get(e.idacomodacao) ?? [];
      l.push(e);
      m.set(e.idacomodacao, l);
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
    for (const e of this.eventosDe(idacom)) {
      if (e.id === ignorarReserva || e.status === 'c' || e.status === 'f') continue;
      if (e.entradaprevista < sai && ent < e.saidaprevista) return true;
    }
    for (const b of this.bloqueiosDe(idacom)) {
      if (b.inicio < sai && ent < b.fim) return true;
    }
    return false;
  }

  private drag: { r: ReservaResumo; x0: number; y0: number } | null = null;
  private suprimirClique = false;

  constructor() {
    let ultimo = -1;
    effect(() => {
      const v = this.rt.mudanca('reserva', 'acomodacao', 'bloqueio');
      if (ultimo < 0) {
        ultimo = v;
        return;
      }
      if (v !== ultimo) {
        ultimo = v;
        this.carregarEventos();
      }
    });
  }

  ngOnInit(): void {
    this.acomodacoesApi.listarAcomodacoes(1, 200, true).subscribe({
      next: (p) => this.acomodacoes.set(p.items),
      error: () => undefined,
    });
    this.carregarEventos();
  }

  nav(d: number): void {
    this.janelaInicio.update((x) => this.addDias(x, d));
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

  carregarEventos(): void {
    this.carregando.set(true);
    const ini = this.isoLocal(this.dias()[0]);
    const fim = this.isoLocal(this.addDias(this.dias()[0], this.janelaDias()));
    this.reservasApi.eventosReserva(ini, fim).subscribe({
      next: (ev) => {
        this.eventos.set(ev);
        this.carregando.set(false);
      },
      error: (e) => {
        this.carregando.set(false);
        this.notify.erro(e);
      },
    });
    this.reservasApi.bloqueios().subscribe({
      next: (b) => this.bloqueios.set(b),
      error: () => this.bloqueios.set([]),
    });
    this.reservasApi.precosGrade(ini, fim).subscribe({
      next: (ps) =>
        this.precos.set(
          new Map(
            ps.map((p) => [`${p.idacomodacao}|${p.dia.slice(0, 10)}`, Number(p.valor)] as const),
          ),
        ),
      error: () => this.precos.set(new Map()),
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

  /** Quartos ocupados no dia (reserva ativa ou bloqueio). */
  private ocupadasEm(d: Date): number {
    const iso = this.isoLocal(d);
    const ocupadas = new Set<number>();
    for (const e of this.eventos()) {
      if (e.status === 'c' || e.status === 'f') continue;
      if (e.entradaprevista <= iso && iso < e.saidaprevista) ocupadas.add(e.idacomodacao);
    }
    for (const b of this.bloqueios()) {
      if (b.inicio <= iso && iso < b.fim) ocupadas.add(b.idacomodacao);
    }
    return ocupadas.size;
  }

  /** Quantas acomodações seguem livres no dia (sem reserva nem bloqueio). */
  livresEm(d: Date): number {
    return Math.max(0, this.acomodacoes().length - this.ocupadasEm(d));
  }

  /** Ocupação % do dia — rodapé estilo PMS (100 = lotado). */
  ocupacaoPct(d: Date): number {
    const total = this.acomodacoes().length;
    if (total === 0) return 0;
    return Math.round((this.ocupadasEm(d) / total) * 100);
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

  /** Clicar na faixa hachurada remove o bloqueio daquele quarto. */
  desbloquear(b: Bloqueio): void {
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
  }

  cliqueReserva(r: ReservaResumo): void {
    if (this.suprimirClique) return;
    void this.router.navigate(['/reservas', r.id]);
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
