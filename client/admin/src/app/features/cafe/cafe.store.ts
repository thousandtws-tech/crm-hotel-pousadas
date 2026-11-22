// Quadro de presença do café da manhã — NgRx SignalStore (padrão do projeto).
import { computed, effect, inject } from '@angular/core';
import {
  patchState,
  signalStore,
  withComputed,
  withHooks,
  withMethods,
  withProps,
  withState,
} from '@ngrx/signals';
import { CafeApi } from '@core/api/cafe.api';
import { RealtimeService } from '../../core/services/realtime.service';
import { NotifyService } from '../../core/services/notify.service';
import { TourService } from '../../core/services/tour.service';
import { CafeQuadroItem } from '@core/models/cafe.models';

type FiltroPresenca = 'todas' | 'aguardando' | 'presentes';

const isoHoje = (): string => {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
};

interface CafeState {
  quadro: CafeQuadroItem[];
  carregando: boolean;
  dia: string;
  /** idreserva com stepper aberto — 0 = nenhum. */
  escolhendo: number;
  qtd: number;
  ocupando: boolean;
  busca: string;
  filtro: FiltroPresenca;
}

export const CafeStore = signalStore(
  withState<CafeState>({
    quadro: [],
    carregando: true,
    dia: isoHoje(),
    escolhendo: 0,
    qtd: 1,
    ocupando: false,
    busca: '',
    filtro: 'todas',
  }),

  withProps(() => ({
    filtros: [
      { v: 'todas', rotulo: 'Todas' },
      { v: 'aguardando', rotulo: 'Aguardando' },
      { v: 'presentes', rotulo: 'Presentes' },
    ] as { v: FiltroPresenca; rotulo: string }[],
  })),

  withComputed(({ quadro, busca, filtro }) => ({
    presentes: computed(() => quadro().filter((r) => r.presenca_id !== null).length),
    aguardando: computed(() => quadro().filter((r) => r.presenca_id === null).length),
    pessoasServidas: computed(() =>
      quadro().reduce((s, r) => s + (r.presenca_quantidade ?? 0), 0),
    ),

    quadroFiltrado: computed(() => {
      const q = busca().trim().toLowerCase();
      const f = filtro();
      return quadro().filter((r) => {
        if (f === 'aguardando' && r.presenca_id !== null) return false;
        if (f === 'presentes' && r.presenca_id === null) return false;
        if (!q) return true;
        return (
          r.cliente_nome.toLowerCase().includes(q) ||
          (r.quarto_numero ?? '').toLowerCase().includes(q) ||
          r.acomodacao_nome.toLowerCase().includes(q)
        );
      });
    }),
  })),

  withMethods(
    (
      store,
      api = inject(CafeApi),
      notify = inject(NotifyService),
      tour = inject(TourService),
    ) => ({
      definirBusca(v: string): void {
        patchState(store, { busca: v });
      },

      definirFiltro(f: FiltroPresenca): void {
        patchState(store, { filtro: f });
      },

      fecharEscolha(): void {
        patchState(store, { escolhendo: 0 });
      },

      contagemFiltro(f: FiltroPresenca): number {
        if (f === 'todas') return store.quadro().length;
        return f === 'aguardando' ? store.aguardando() : store.presentes();
      },

      carregar(spinner: boolean): void {
        if (spinner) patchState(store, { carregando: true });
        api.quadroCafe(store.dia()).subscribe({
          next: (q) => patchState(store, { quadro: q, carregando: false }),
          error: () => {
            patchState(store, { carregando: false });
            notify.erro('Não foi possível carregar o quadro do café.');
          },
        });
      },

      abrir(r: CafeQuadroItem): void {
        patchState(store, { qtd: r.quantidade_hospedes, escolhendo: r.idreserva });
      },

      passo(d: number, r: CafeQuadroItem): void {
        patchState(store, {
          qtd: Math.min(r.quantidade_hospedes, Math.max(1, store.qtd() + d)),
        });
      },

      confirmar(r: CafeQuadroItem): void {
        if (store.ocupando()) return;
        patchState(store, { ocupando: true });
        api.registrarPresenca(r.idreserva, store.qtd(), store.dia()).subscribe({
          next: () => {
            patchState(store, { ocupando: false, escolhendo: 0 });
            this.carregar(false);
          },
          error: (e: { error?: { erro?: { mensagem?: string } | string } }) => {
            patchState(store, { ocupando: false });
            const m = e?.error?.erro;
            notify.erro(
              typeof m === 'string' ? m : (m?.mensagem ?? 'Não foi possível registrar.'),
            );
          },
        });
      },

      desmarcar(r: CafeQuadroItem): void {
        if (store.ocupando() || r.presenca_id === null) return;
        patchState(store, { ocupando: true });
        api.removerPresenca(r.presenca_id).subscribe({
          next: () => {
            patchState(store, { ocupando: false });
            this.carregar(false);
          },
          error: () => {
            patchState(store, { ocupando: false });
            notify.erro('Não foi possível desfazer.');
          },
        });
      },

      mudarDia(d: number): void {
        const dt = new Date(store.dia() + 'T12:00:00');
        dt.setDate(dt.getDate() + d);
        patchState(store, { dia: dt.toISOString().slice(0, 10) });
        this.carregar(true);
      },

      definirDia(v: string): void {
        if (v && v !== store.dia()) {
          patchState(store, { dia: v });
          this.carregar(true);
        }
      },

      hoje(): void {
        patchState(store, { dia: isoHoje() });
        this.carregar(true);
      },

      ehHoje(): boolean {
        return store.dia() === isoHoje();
      },

      diaFormatado(): string {
        return new Date(store.dia() + 'T12:00:00').toLocaleDateString('pt-BR', {
          day: '2-digit',
          month: '2-digit',
          year: 'numeric',
        });
      },

      hora(iso: string): string {
        return new Date(iso).toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' });
      },

      iniciarTour(): void {
        tour.iniciar([
          {
            popover: {
              title: 'Café da Manhã',
              description:
                'O quadro de presença do café — feito para o tablet do salão: ' +
                'achar a reserva e registrar presença em segundos.',
            },
          },
          {
            element: '#tour-dia',
            popover: {
              title: 'Navegue pelos dias',
              description:
                'Veja o quadro de hoje ou volte dias anteriores para conferir ' +
                'presenças passadas.',
              side: 'bottom',
            },
          },
          {
            element: '#tour-stats',
            popover: {
              title: 'Cobertura em tempo real',
              description:
                'Reservas na casa, quantas já <b>passaram pelo café</b> e total de ' +
                'pessoas servidas — atualiza sozinho quando outro tablet registra.',
              side: 'bottom',
            },
          },
          {
            element: '#tour-quadro',
            popover: {
              title: 'Marcar presença',
              description:
                'Busque por nome ou quarto e marque a presença informando ' +
                '<b>quantas pessoas</b> vieram — a cozinha acompanha a demanda ' +
                'ao vivo.',
              side: 'top',
            },
          },
        ]);
      },
    }),
  ),

  withHooks({
    onInit(store, rt = inject(RealtimeService)): void {
      // realtime — qualquer presença (outra recepção/tablet) reflete aqui
      let ultimo = -1;
      effect(() => {
        const v = rt.mudanca('cafe_presenca', 'reserva');
        if (ultimo < 0) {
          ultimo = v;
          return;
        }
        if (v !== ultimo) {
          ultimo = v;
          store.carregar(false);
        }
      });
      store.carregar(true);
    },
  }),
);
