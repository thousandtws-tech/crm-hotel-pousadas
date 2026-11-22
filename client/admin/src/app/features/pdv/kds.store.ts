// Lógica e estado de kds — separada da camada de UI (kds.component.ts).
// O componente herda os membros; templates e comportamento não mudam.
import { computed, effect, inject } from '@angular/core';
import { PdvApi } from '@core/api/pdv.api';
import { RealtimeService } from '../../core/services/realtime.service';
import { NotifyService } from '../../core/services/notify.service';
import { TourService } from '../../core/services/tour.service';
import { FilaItemView, PdvItemStatus } from '@core/models/pdv.models';

interface Ticket {
  idcomanda: number;
  destino: string;
  icone: string;
  cliente: string | null;
  garcom: string | null;
  recebido: string;
  itens: FilaItemView[];
  minutos: number;
}

interface Coluna {
  status: PdvItemStatus;
  rotulo: string;
  ajuda: string;
  icone: string;
  tickets: Ticket[];
}

type FiltroStatus = 'todos' | PdvItemStatus;
import { patchState, signalStore, withComputed, withHooks, withMethods, withProps, withState } from '@ngrx/signals';

function destino (i: FilaItemView): string {
    if (i.mesa_numero) return `Mesa ${i.mesa_numero}`;
    if (i.quarto_numero) return `Quarto ${i.quarto_numero}`;
    return i.rotulo ? `Balcão · ${i.rotulo}` : 'Balcão';
  }

function icone (tipo: FilaItemView['comanda_tipo']): string {
    return tipo === 'mesa' ? 'table_restaurant' : tipo === 'quarto' ? 'king_bed' : 'storefront';
  }

interface KdsState {
  fila: FilaItemView[];
  carregando: boolean;
  agora: number;
  filtroStatus: FiltroStatus;
  filtroCategoria: string;
  somAtivo: boolean;
  ocupando: ReadonlySet<number>;
}

let audio: AudioContext | null = null;
let pendentesAntes = 0;
let relogio: ReturnType<typeof setInterval> | null = null;
const etapas: {
  status: PdvItemStatus;
  rotulo: string;
  ajuda: string;
  icone: string;
}[] = [
  {
    status: 'pendente',
    rotulo: 'A fazer',
    ajuda: 'Comece pelos pedidos mais antigos',
    icone: 'assignment',
  },
  {
    status: 'em_preparo',
    rotulo: 'Em preparo',
    ajuda: 'Marque quando estiver pronto',
    icone: 'soup_kitchen',
  },
  {
    status: 'pronto',
    rotulo: 'Prontos',
    ajuda: 'Aguardando retirada · não entregues',
    icone: 'done_all',
  },
];

function ticketsDeM(fila: FilaItemView[], fc: string, agora: number, status: PdvItemStatus): Ticket[] {
  const mapa = new Map<number, Ticket>();
  for (const i of fila) {
    if (i.status !== status) continue;
    if (fc !== 'todas' && i.categoria_nome !== fc) continue;
    let t = mapa.get(i.idcomanda);
    if (!t) {
      t = {
        idcomanda: i.idcomanda,
        destino: destino(i),
        icone: icone(i.comanda_tipo),
        cliente: i.cliente_nome,
        garcom: i.garcom_nome,
        recebido: i.criado_em,
        itens: [],
        minutos: 0,
      };
      mapa.set(i.idcomanda, t);
    }
    t.itens.push(i);
    if (i.criado_em < t.recebido) t.recebido = i.criado_em;
    t.minutos = Math.max(t.minutos, Math.max(0, Math.floor((agora - new Date(i.criado_em).getTime()) / 60_000)));
  }
  return [...mapa.values()].sort((a, b) => b.minutos - a.minutos);
}

export const KdsStore = signalStore(
  withState<KdsState>({
    fila: [],
    carregando: true,
    agora: Date.now(),
    filtroStatus: 'todos',
    filtroCategoria: 'todas',
    somAtivo: false,
    ocupando: new Set<number>(),
  }),
  withProps(() => ({
    filtrosStatus: [
    { v: 'todos', rotulo: 'Todos' },
    { v: 'pendente', rotulo: 'A fazer' },
    { v: 'em_preparo', rotulo: 'Em preparo' },
    { v: 'pronto', rotulo: 'Prontos' },
  ] as const,
  })),
  withComputed((store) => ({
    categorias: computed(() => {
    const set = new Set<string>();
    for (const i of store.fila()) if (i.categoria_nome) set.add(i.categoria_nome);
    return [...set].sort();
  }),
  })),
  withComputed((store) => ({
    colunasVisiveis: computed<Coluna[]>(() => {
    const f = store.filtroStatus();
    return etapas
      .filter((e) => f === 'todos' || e.status === f)
      .map((e) => ({ ...e, tickets: ticketsDeM(store.fila(), store.filtroCategoria(), store.agora(), e.status) }));
  }),
  })),
  withComputed((store) => ({
    ticketsTotal: computed(() =>
    store.colunasVisiveis().reduce((s, c) => s + c.tickets.length, 0),
  ),
  })),
  withComputed((store) => ({
    itensTotal: computed(() =>
    store.colunasVisiveis().reduce(
      (s, c) => s + c.tickets.reduce((x, t) => x + t.itens.length, 0),
      0,
    ),
  ),
  })),
  withMethods(
    (store,
      rt = inject(RealtimeService),
      pdvApi = inject(PdvApi),
      notify = inject(NotifyService),
      tour = inject(TourService),
    ) => {
      return {
        definirFiltroStatus(v: FiltroStatus): void {
                patchState(store, { filtroStatus: v });
              },
        definirFiltroCategoria(v: string): void {
                patchState(store, { filtroCategoria: v });
              },

        /** Tickets de uma etapa: comanda agrupada, só com os itens daquela etapa. */
        ticketsDe(status: PdvItemStatus): Ticket[] {
            return ticketsDeM(store.fila(), store.filtroCategoria(), store.agora(), status);
          },
        colunaDe(status: PdvItemStatus): Coluna {
            const meta = etapas.find((e) => e.status === status)!;
            return { ...meta, tickets: this.ticketsDe(status) };
          },
        carregar(mostrarSpinner: boolean): void {
            if (mostrarSpinner) patchState(store, { carregando: true });
            pdvApi.filaCozinha().subscribe({
              next: (f) => {
                const pendentes = f.filter((i) => i.status === 'pendente').length;
                if (store.somAtivo() && pendentes > pendentesAntes) this.bip();
                pendentesAntes = pendentes;
                patchState(store, { fila: f });
                patchState(store, { carregando: false });
              },
              error: () => {
                patchState(store, { carregando: false });
                notify.erro('Não foi possível carregar a fila da cozinha.');
              },
            });
          },
        minutosItem(iso: string): number {
            return Math.max(0, Math.floor((store.agora() - new Date(iso).getTime()) / 60_000));
          },
        ocupandoTicket(t: Ticket): boolean {
            return t.itens.some((i) => store.ocupando().has(i.id));
          },
        /** Ação do card aplica a transição a todos os itens exibidos daquela etapa. */
        acaoTicket(t: Ticket, acao: 'preparar' | 'pronto' | 'entregar'): void {
            for (const i of t.itens) {
              if (acao === 'preparar')
                void this.transicao(i, () => pdvApi.prepararItem(i.idcomanda, i.id));
              else if (acao === 'pronto')
                void this.transicao(i, () => pdvApi.prontoItem(i.idcomanda, i.id));
              else void this.transicao(i, () => pdvApi.entregarItem(i.idcomanda, i.id));
            }
          },
        async retornar(i: FilaItemView): Promise<void> {
            await this.transicao(i, () => pdvApi.retornarItem(i.idcomanda, i.id));
          },
        alternarSom(): void {
            const on = !store.somAtivo();
            patchState(store, { somAtivo: on });
            if (on && !audio) {
              audio = new AudioContext();
              void audio.resume();
            }
          },
        /** Update otimista + fallback para a fila real em caso de erro/conflito. */
        async transicao(
            item: FilaItemView,
            req: () => ReturnType<PdvApi['prepararItem']>,
          ): Promise<void> {
            if (store.ocupando().has(item.id)) return;
            patchState(store, { ocupando: ((s) => new Set(s).add(item.id))(store.ocupando()) });
            req().subscribe({
              next: (novo) => {
                patchState(store, { fila: ((f) =>
                  f.map((x) => (x.id === novo.id ? { ...x, status: novo.status } : x)))(store.fila()) });
                patchState(store, { ocupando: ((s) => {
                  const n = new Set(s);
                  n.delete(item.id);
                  return n;
                })(store.ocupando()) });
              },
              error: (e: { error?: { erro?: { mensagem?: string } } }) => {
                patchState(store, { ocupando: ((s) => {
                  const n = new Set(s);
                  n.delete(item.id);
                  return n;
                })(store.ocupando()) });
                notify.erro(e?.error?.erro?.mensagem ?? 'Ação recusada — o item mudou de estado.');
                this.carregar(false);
              },
            });
          },
        bip(): void {
            if (!audio) return;
            const t = audio.currentTime;
            for (const [ini, freq] of [
              [0, 880],
              [0.16, 1320],
            ] as const) {
              const osc = audio.createOscillator();
              const gain = audio.createGain();
              osc.type = 'sine';
              osc.frequency.value = freq;
              gain.gain.setValueAtTime(0.18, t + ini);
              gain.gain.exponentialRampToValueAtTime(0.001, t + ini + 0.14);
              osc.connect(gain).connect(audio.destination);
              osc.start(t + ini);
              osc.stop(t + ini + 0.15);
            }
          },
        iniciarTour(): void {
            tour.iniciar([
              {
                popover: {
                  title: 'KDS — tela da cozinha',
                  description:
                    'Cada pedido lançado no salão <b>chega aqui sozinho</b>, em tempo ' +
                    'real e com som de aviso. Nada de comanda de papel.',
                },
              },
              {
                element: '#tour-stats',
                popover: {
                  title: 'Fila em números',
                  description:
                    'A fazer, em preparo e prontos — a cozinha inteira vê a mesma ' +
                    'fila ao mesmo tempo.',
                  side: 'bottom',
                },
              },
              {
                element: '#tour-board',
                popover: {
                  title: 'Fluxo do ticket',
                  description:
                    'Toque no ticket para avançar: <b>pendente → em preparo → ' +
                    'pronto</b>. O garçom vê no PDV quando o prato sai — e a fila ' +
                    'prioriza os mais antigos.',
                  side: 'top',
                },
              },
            ]);
          },
      };
    },
  ),
  withHooks({
    onInit(store,
        rt = inject(RealtimeService)) {
      // 100% realtime — deltas das triggers recarregam a fila (debounce no service)
          effect(() => {
            rt.delta('pdv_comanda_item');
            rt.delta('pdv_comanda');
            store.carregar(false);
          });
      store.carregar(true);
          relogio = setInterval(() => patchState(store, { agora: Date.now() }), 20_000);    },
    onDestroy(store) {
      
      if (relogio) clearInterval(relogio);
          audio?.close().catch(() => undefined);    },
  }),
);
export type KdsStore = InstanceType<typeof KdsStore>;
