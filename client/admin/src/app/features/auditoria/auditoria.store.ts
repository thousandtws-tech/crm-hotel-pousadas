// Auditoria — NgRx SignalStore (padrão do projeto).
// O componente provê e injeta `AuditoriaStore`; bindings usam `store.<membro>`.
import { computed, effect, inject, signal } from '@angular/core';
import { FormBuilder } from '@angular/forms';
import { PageEvent } from '@angular/material/paginator';
import {
  patchState,
  signalStore,
  withComputed,
  withHooks,
  withMethods,
  withProps,
  withState,
} from '@ngrx/signals';
import { RelatoriosApi } from '@core/api/relatorios.api';
import { RegistroLog } from '@core/models/relatorios.models';
import { NotifyService } from '@core/services/notify.service';
import { RealtimeService } from '@core/services/realtime.service';
import { TourService } from '@core/services/tour.service';

interface AuditoriaState {
  items: RegistroLog[];
  total: number;
  pagina: number;
  carregando: boolean;
  aberto: number | null;
}

export const AuditoriaStore = signalStore(
  withState<AuditoriaState>({
    items: [],
    total: 0,
    pagina: 1,
    carregando: true,
    aberto: null,
  }),

  withProps(() => {
      const fb = inject(FormBuilder);
    return {
      skel: [0, 1, 2, 3, 4, 5],
      fTabela: fb.control<string | null>(null),
      fAcao: fb.control<string | null>(null),
      fDesde: fb.control<string | null>(null),
      fAte: fb.control<string | null>(null),
    };
  }),

  withMethods(
    (
      store,
      api = inject(RelatoriosApi),
      notify = inject(NotifyService),
      tour = inject(TourService),
    ) => ({
      alternar(id: number): void {
        patchState(store, { aberto: store.aberto() === id ? null : id });
      },

      carregar(): void {
        patchState(store, { carregando: true });
        api
          .logs({
            tabela: store.fTabela.value || null,
            acao: store.fAcao.value || null,
            desde: store.fDesde.value,
            ate: store.fAte.value,
            page: store.pagina(),
            porPagina: 50,
          })
          .subscribe({
            next: (p) =>
              patchState(store, { items: p.items, total: p.total, carregando: false }),
            error: (e) => {
              patchState(store, { carregando: false });
              notify.erro(e);
            },
          });
      },

      recarregar(): void {
        patchState(store, { pagina: 1 });
        this.carregar();
      },

      mudouPagina(e: PageEvent): void {
        patchState(store, { pagina: e.pageIndex + 1 });
        this.carregar();
      },

      iniciarTour(): void {
        tour.iniciar([
          {
            popover: {
              title: 'Auditoria',
              description:
                'Toda ação relevante do sistema fica registrada aqui — ' +
                '<b>quem fez, quando e o que mudou</b>. Essencial para segurança ' +
                'e para responder "quem mexeu nisso?".',
            },
          },
          {
            element: '#tour-filtros',
            popover: {
              title: 'Filtros de rastreio',
              description:
                'Filtre por <b>tabela</b>, ação ou usuário para achar um evento ' +
                'específico — por exemplo, quem cancelou uma reserva ou baixou ' +
                'um lançamento.',
              side: 'bottom',
            },
          },
          {
            element: '#tour-lista',
            popover: {
              title: 'Linha do tempo',
              description:
                'Cada linha mostra o registro com o antes/depois da alteração. ' +
                'A lista chega em tempo real conforme a equipe usa o sistema.',
              side: 'top',
            },
          },
        ]);
      },
    }),
  ),

  withHooks({
    onInit(store, rt = inject(RealtimeService)): void {
      let ultimo = -1;
      effect(() => {
        const v = rt.mudanca('log');
        if (ultimo < 0) {
          ultimo = v;
          return;
        }
        if (v !== ultimo) {
          ultimo = v;
          store.carregar();
        }
      });
      store.carregar();
    },
  }),
);
