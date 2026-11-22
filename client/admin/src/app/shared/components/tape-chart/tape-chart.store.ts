// Lógica e estado do tape chart reutilizável — separada da UI (tape-chart.component.ts).
import { computed, effect, inject, Signal, OutputEmitterRef } from '@angular/core';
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
import { patchState, signalStore, withComputed, withHooks, withMethods, withProps, withState } from '@ngrx/signals';

function addDias (d: Date, n: number): Date {
    const r = new Date(d);
    r.setDate(r.getDate() + n);
    return r;
  }

function hoje (): Date {
    const d = new Date();
    d.setHours(0, 0, 0, 0);
    return d;
  }

interface TapeChartState {
  refs: TapeChartRefs | null;
  janelaDias: number;
  janelaInicio: Date;
  eventos: ReservaResumo[];
  bloqueios: Bloqueio[];
  acomodacoes: Acomodacao[];
  precos: Map<string, number>;
  carregando: boolean;
  arrastando: { r: ReservaResumo; dx: number; dy: number } | null;
}

export interface TapeChartRefs {
  mapa: Signal<MapaQuarto[]>;
  quartoAcao: OutputEmitterRef<{ q: MapaQuarto; acao: 'bloquear' | 'desbloquear' | 'limpar' | 'manut' }>;
  novaReserva: OutputEmitterRef<{ idacomodacao: number; entrada: string; saida: string }>;
}

function parseDia(s: string): Date {
  const [y, m, d] = s.slice(0, 10).split("-").map(Number);
  return new Date(y, m - 1, d);
}
function isoLocal(d: Date): string {
  const m = String(d.getMonth() + 1).padStart(2, "0");
  const dia = String(d.getDate()).padStart(2, "0");
  return d.getFullYear() + "-" + m + "-" + dia;
}
function conflitaM(eventosPorAcom: Map<number, ReservaResumo[]>, bloqueios: Bloqueio[], idacom: number, ent: string, sai: string, ignorarReserva: number): boolean {
  for (const e of eventosPorAcom.get(idacom) ?? []) {
    if (e.id === ignorarReserva || e.status === "c" || e.status === "f") continue;
    if (e.entradaprevista < sai && ent < e.saidaprevista) return true;
  }
  for (const b of bloqueios.filter((x) => x.idacomodacao === idacom)) {
    if (b.inicio < sai && ent < b.fim) return true;
  }
  return false;
}

export const TapeChartStore = signalStore(
  withState<TapeChartState>({
    refs: null,
    janelaDias: JANELA_PADRAO,
    janelaInicio: hoje(),
    eventos: [],
    bloqueios: [],
    acomodacoes: [],
    precos: new Map(),
    carregando: true,
    arrastando: null,
  }),
  withProps(() => ({
    JANELA_OPCOES: JANELA_OPCOES,
    hojeIso: undefined as unknown as string /* lateInit */,
  })),
  withComputed((store) => ({
    dias: computed(() =>
    Array.from({ length: store.janelaDias() }, (_, i) => addDias(store.janelaInicio(), i)),
  ),
  })),
  withComputed((store) => ({
    colunasCss: computed(
    () => `180px repeat(${store.janelaDias()}, ${COL_W}px)`,
  ),
  })),
  withComputed((store) => ({
    eventosPorAcom: computed(() => {
    const m = new Map<number, ReservaResumo[]>();
    for (const e of store.eventos()) {
      const l = m.get(e.idacomodacao) ?? [];
      l.push(e);
      m.set(e.idacomodacao, l);
    }
    return m;
  }),
  })),
  withComputed((store) => ({
    arrasteInfo: computed(() => {
    const a = store.arrastando();
    if (!a) return null;
    const d = Math.round(a.dx / COL_W);
    const rows = Math.round(a.dy / ROW_H);
    const lista = store.acomodacoes();
    const idx = lista.findIndex((x) => x.id === a.r.idacomodacao);
    const alvo = lista[idx + rows] ?? null;
    const entrada = addDias(parseDia(a.r.entradaprevista), d);
    const saida = addDias(parseDia(a.r.saidaprevista), d);
    const entIso = isoLocal(entrada);
    const saiIso = isoLocal(saida);
    const conflito =
      alvo !== null && conflitaM(store.eventosPorAcom(), store.bloqueios(), alvo.id, entIso, saiIso, a.r.id);
    return { alvo, entrada, saida, entIso, saiIso, conflito };
  }),
  })),
  withComputed((store) => ({
    agoraL: computed(() => {
    const jIni = store.dias()[0];
    const jFim = addDias(jIni, store.janelaDias());
    const agora = new Date();
    if (agora < jIni || agora >= jFim) return null;
    const frac = (agora.getTime() - jIni.getTime()) / DIA_MS;
    return Math.round(180 + frac * COL_W);
  }),
  })),
  withMethods(
    (store,
      acomodacoesApi = inject(AcomodacoesApi),
      reservasApi = inject(ReservasApi),
      notify = inject(NotifyService),
      router = inject(Router),
      rt = inject(RealtimeService),
    ) => {
      let STATUS: Record<StatusReserva, { rotulo: string }> = {
    p: { rotulo: 'Pendente' },
    i: { rotulo: 'Hospedado' },
    f: { rotulo: 'Finalizado' },
    c: { rotulo: 'Cancelada' },
  };
      let drag: { r: ReservaResumo; x0: number; y0: number } | null = null;
      let suprimirClique = false;

      return {
    vincular(r: TapeChartRefs): void {
      patchState(store, { refs: r });
    },
        /** Há outra reserva/bloqueio ocupando [ent, sai) no quarto? */
        conflita(idacom: number, ent: string, sai: string, ignorarReserva: number): boolean {
            for (const e of this.eventosDe(idacom)) {
              if (e.id === ignorarReserva || e.status === 'c' || e.status === 'f') continue;
              if (e.entradaprevista < sai && ent < e.saidaprevista) return true;
            }
            for (const b of this.bloqueiosDe(idacom)) {
              if (b.inicio < sai && ent < b.fim) return true;
            }
            return false;
          },
        nav(d: number): void {
            patchState(store, { janelaInicio: ((x) => addDias(x, d))(store.janelaInicio()) });
            this.carregarEventos();
          },
        irHoje(): void {
            patchState(store, { janelaInicio: hoje() });
            this.carregarEventos();
          },
        /** Zoom da janela (7 / 14 / 30 dias) — recarrega a grade no novo alcance. */
        zoom(n: number): void {
            if (store.janelaDias() === n) return;
            patchState(store, { janelaDias: n });
            this.carregarEventos();
          },
        carregarEventos(): void {
            patchState(store, { carregando: true });
            const ini = isoLocal(store.dias()[0]);
            const fim = isoLocal(addDias(store.dias()[0], store.janelaDias()));
            reservasApi.eventosReserva(ini, fim).subscribe({
              next: (ev) => {
                patchState(store, { eventos: ev });
                patchState(store, { carregando: false });
              },
              error: (e) => {
                patchState(store, { carregando: false });
                notify.erro(e);
              },
            });
            reservasApi.bloqueios().subscribe({
              next: (b) => patchState(store, { bloqueios: b }),
              error: () => patchState(store, { bloqueios: [] }),
            });
            reservasApi.precosGrade(ini, fim).subscribe({
              next: (ps) =>
                patchState(store, { precos: new Map(
                    ps.map((p) => [`${p.idacomodacao}|${p.dia.slice(0, 10)}`, Number(p.valor)] as const),
                  ) }),
              error: () => patchState(store, { precos: new Map() }),
            });
          },
        /** Tarifa do dia na célula — vazio quando a grade ainda não carregou. */
        precoDe(a: Acomodacao, d: Date): string {
            const v = store.precos().get(`${a.id}|${isoLocal(d)}`);
            if (v == null) return '';
            return v.toLocaleString('pt-BR', {
              style: 'currency',
              currency: 'BRL',
              maximumFractionDigits: 0,
            });
          },
        /** Quartos ocupados no dia (reserva ativa ou bloqueio). */
        ocupadasEm(d: Date): number {
            const iso = isoLocal(d);
            const ocupadas = new Set<number>();
            for (const e of store.eventos()) {
              if (e.status === 'c' || e.status === 'f') continue;
              if (e.entradaprevista <= iso && iso < e.saidaprevista) ocupadas.add(e.idacomodacao);
            }
            for (const b of store.bloqueios()) {
              if (b.inicio <= iso && iso < b.fim) ocupadas.add(b.idacomodacao);
            }
            return ocupadas.size;
          },
        /** Quantas acomodações seguem livres no dia (sem reserva nem bloqueio). */
        livresEm(d: Date): number {
            return Math.max(0, store.acomodacoes().length - this.ocupadasEm(d));
          },
        /** Ocupação % do dia — rodapé estilo PMS (100 = lotado). */
        ocupacaoPct(d: Date): number {
            const total = store.acomodacoes().length;
            if (total === 0) return 0;
            return Math.round((this.ocupadasEm(d) / total) * 100);
          },
        // ---- mapa de quartos unificado ---------------------------------------------
        quartoDe(idacomodacao: number): MapaQuarto | undefined {
            return store.refs()!.mapa().find((q) => q.id === idacomodacao);
          },
        /** Mesma semântica do mapa: bloqueado > hospedado > chega hoje > livre. */
        statusQuarto(idacomodacao: number): 'bloq' | 'ocup' | 'pend' | 'livre' {
            const q = this.quartoDe(idacomodacao);
            if (!q) return 'livre';
            if (q.bloqueado) return 'bloq';
            if (q.status_hoje === 'i') return 'ocup';
            if (q.status_hoje === 'p') return 'pend';
            return 'livre';
          },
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
          },
        bloqueiosDe(idacomodacao: number): Bloqueio[] {
            return store.bloqueios().filter((b) => b.idacomodacao === idacomodacao);
          },
        /** Geometria do overlay de bloqueio — célula inteira (bloqueio é diária cheia). */
        bloqGeo(b: Bloqueio): { l: number; w: number } | null {
            return this.geoIntervalo(b.inicio, b.fim, false);
          },
        acaoNoQuarto(q: MapaQuarto, acao: 'bloquear' | 'desbloquear' | 'limpar' | 'manut'): void {
            store.refs()!.quartoAcao.emit({ q, acao });
          },
        /** Clicar na faixa hachurada remove o bloqueio daquele quarto. */
        desbloquear(b: Bloqueio): void {
            reservasApi.desbloquear(b.id).subscribe({
              next: () => {
                notify.ok('Bloqueio removido.');
                this.carregarEventos();
              },
              error: (e) => notify.erro(e),
            });
          },
        eventosDe(idacomodacao: number): ReservaResumo[] {
            return store.eventosPorAcom().get(idacomodacao) ?? [];
          },
        barGeo(r: ReservaResumo): { l: number; w: number } | null {
            return this.geoIntervalo(r.entradaprevista, r.saidaprevista);
          },
        /** Posição de qualquer intervalo [ini, fim) sobre a janela de dias.
              Padrão tape chart de PMS: a barra entra ao meio da célula no dia de
              check-in e sai ao meio no dia de check-out — saída + chegada do mesmo
              quarto no mesmo dia dividem a célula sem sobrepor. */
        geoIntervalo(
            inicio: string,
            fimIso: string,
            meiaCel = true,
          ): { l: number; w: number } | null {
            const ini = parseDia(inicio);
            const fim = parseDia(fimIso);
            const jIni = store.dias()[0];
            const jFim = addDias(jIni, store.janelaDias());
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
          },
        iniciarArraste(r: ReservaResumo, ev: MouseEvent): void {
            if (r.status !== 'p' || ev.button !== 0) return;
            ev.preventDefault();
            drag = { r, x0: ev.clientX, y0: ev.clientY };
            const mover = (e: MouseEvent) =>
              patchState(store, { arrastando: {
                r,
                dx: e.clientX - drag!.x0,
                dy: e.clientY - drag!.y0,
              } });
            const soltar = (e: MouseEvent) => {
              window.removeEventListener('mousemove', mover);
              window.removeEventListener('mouseup', soltar);
              const dx = e.clientX - drag!.x0;
              const dy = e.clientY - drag!.y0;
              const info = store.arrasteInfo();
              drag = null;
              patchState(store, { arrastando: null });
              if (Math.abs(dx) < 6 && Math.abs(dy) < 6) return;
              suprimirClique = true;
              setTimeout(() => (suprimirClique = false), 0);
              const alvo = info?.alvo;
              if (!alvo || !info) return;
              if (alvo.id === r.idacomodacao && info.entIso === r.entradaprevista) return;
              if (info.conflito) {
                notify.aviso(
                  `${alvo.nome} já está ocupada nesse período — escolha outra data ou quarto.`,
                );
                return;
              }
              reservasApi
                .remanejar(r.id, {
                  idacomodacao: alvo.id,
                  entradaprevista: info.entIso,
                  saidaprevista: info.saiIso,
                })
                .subscribe({
                next: () => {
                  notify.ok(`Reserva de ${r.cliente_nome} remanejada para ${alvo.nome}.`);
                  this.carregarEventos();
                },
                error: (err) => {
                  notify.erro(err);
                  this.carregarEventos();
                },
              });
            };
            window.addEventListener('mousemove', mover);
            window.addEventListener('mouseup', soltar);
          },
        cliqueReserva(r: ReservaResumo): void {
            if (suprimirClique) return;
            void router.navigate(['/reservas', r.id]);
          },
        novaReservaEm(a: Acomodacao, d: Date): void {
            store.refs()!.novaReserva.emit({
              idacomodacao: a.id,
              entrada: isoLocal(d),
              saida: isoLocal(addDias(d, 1)),
            });
          },
        stRotulo(s: StatusReserva): string {
            return STATUS[s]?.rotulo ?? s;
          },
        nomeCompleto(nome: string): string {
            return nome
              .trim()
              .split(/\s+/)
              .filter(Boolean)
              .map((p) => p[0].toUpperCase() + p.slice(1).toLowerCase())
              .join(' ');
          },
        parseDia(s: string): Date {
            const [y, m, d] = s.slice(0, 10).split('-').map(Number);
            return new Date(y, m - 1, d);
          },
        isoLocal(d: Date): string {
            const m = String(d.getMonth() + 1).padStart(2, '0');
            const dia = String(d.getDate()).padStart(2, '0');
            return `${d.getFullYear()}-${m}-${dia}`;
          },
      };
    },
  ),
  withHooks({
    onInit(store,
        acomodacoesApi = inject(AcomodacoesApi),
        rt = inject(RealtimeService)) {
      
      store.hojeIso = store.isoLocal(new Date());
      let ultimo = -1;
          effect(() => {
            const v = rt.mudanca('reserva', 'acomodacao', 'bloqueio');
            if (ultimo < 0) {
              ultimo = v;
              return;
            }
            if (v !== ultimo) {
              ultimo = v;
              store.carregarEventos();
            }
          });
      acomodacoesApi.listarAcomodacoes(1, 200, true).subscribe({
            next: (p) => patchState(store, { acomodacoes: p.items }),
            error: () => undefined,
          });
          store.carregarEventos();    },
  }),
);
export type TapeChartStore = InstanceType<typeof TapeChartStore>;
