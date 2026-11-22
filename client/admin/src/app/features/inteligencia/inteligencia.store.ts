// Inteligência preditiva — NgRx SignalStore (padrão do projeto).
// BI, risco de no-show, perfis, pace e otimização — abas carregam lazy.
import { effect, inject } from '@angular/core';
import {
  patchState,
  signalStore,
  withHooks,
  withMethods,
  withProps,
  withState,
} from '@ngrx/signals';
import { InteligenciaApi } from '@core/api/inteligencia.api';
import { NotifyService } from '@core/services/notify.service';
import { RealtimeService } from '@core/services/realtime.service';
import { TourService } from '@core/services/tour.service';
import {
  IaEscalaDia,
  IaEstoquePrev,
  IaMesHistorico,
  IaPerfil,
  IaResumo,
  IaRisco,
  IaRiscoQuarto,
  IaUpsell,
} from '@core/models/inteligencia.models';

type Aba = 'visao' | 'riscos' | 'hospedes' | 'operacao';

const CLASSE_ROTULO: Record<string, string> = {
  vip: 'VIP',
  ativo: 'Ativo',
  em_risco: 'Em risco',
  churn: 'Churn',
  novo: 'Novo',
};

interface InteligenciaState {
  aba: Aba;
  resumo: IaResumo | null;
  historico: IaMesHistorico[];
  riscos: IaRisco[];
  riscoQuartos: IaRiscoQuarto[];
  perfis: IaPerfil[];
  upsells: IaUpsell[];
  escala: IaEscalaDia[];
  estoque: IaEstoquePrev[];
}

export const InteligenciaStore = signalStore(
  withState<InteligenciaState>({
    aba: 'visao',
    resumo: null,
    historico: [],
    riscos: [],
    riscoQuartos: [],
    perfis: [],
    upsells: [],
    escala: [],
    estoque: [],
  }),

  withProps(() => ({
    classeRotulo: CLASSE_ROTULO,
    classesOrdenadas: ['vip', 'ativo', 'em_risco', 'churn', 'novo'],
    /** Abas já carregadas — lazy-load por aba. */
    carregadas: new Set<Aba>(),
  })),

  withMethods(
    (
      store,
      api = inject(InteligenciaApi),
      notify = inject(NotifyService),
      tour = inject(TourService),
    ) => ({
      carregarVisao(): void {
        api.iaResumo().subscribe({
          next: (r) => patchState(store, { resumo: r }),
          error: (e) => notify.erro(e),
        });
        api.iaHistorico().subscribe({
          next: (h) => patchState(store, { historico: h }),
          error: () => {},
        });
      },

      trocar(aba: Aba): void {
        patchState(store, { aba });
        if (store.carregadas.has(aba)) return;
        store.carregadas.add(aba);
        if (aba === 'riscos') {
          api.iaRiscos().subscribe({
            next: (r) => patchState(store, { riscos: r }),
            error: (e) => notify.erro(e),
          });
          api.iaManutencao().subscribe({
            next: (r) => patchState(store, { riscoQuartos: r }),
            error: (e) => notify.erro(e),
          });
        } else if (aba === 'hospedes') {
          api.iaPerfis().subscribe({
            next: (p) => patchState(store, { perfis: p }),
            error: (e) => notify.erro(e),
          });
          api.iaUpsell().subscribe({
            next: (u) => patchState(store, { upsells: u }),
            error: (e) => notify.erro(e),
          });
        } else if (aba === 'operacao') {
          api.iaEscala().subscribe({
            next: (e) => patchState(store, { escala: e }),
            error: (e2) => notify.erro(e2),
          });
          api.iaEstoque().subscribe({
            next: (e) => patchState(store, { estoque: e }),
            error: (e2) => notify.erro(e2),
          });
        }
      },

      pct(ocupados: number, total: number): number {
        return total > 0 ? Math.round((ocupados / total) * 100) : 0;
      },

      somaReceita(r: IaResumo): number {
        return r.receita_4sem.reduce((a, s) => a + Number(s.receita), 0);
      },

      iniciarTour(): void {
        tour.iniciar([
          {
            popover: {
              title: 'Inteligência do negócio',
              description:
                'Análise preditiva <b>calculada no servidor</b> — sem custo de IA. ' +
                'Os números reagem em tempo real a reservas, consumo e operação.',
            },
          },
          {
            element: '#tour-abas',
            popover: {
              title: 'Quatro lentes',
              description:
                '<b>Visão & BI</b> — pace e receita prevista · <b>Riscos</b> — ' +
                'no-show e problemas antes de estourarem · <b>Hóspedes</b> — VIPs, ' +
                'churn e chances de upsell · <b>Operação</b> — escala e estoque ' +
                'previstos.',
              side: 'bottom',
            },
          },
          {
            element: '#tour-cards',
            popover: {
              title: 'Indicadores-chave',
              description:
                'Ocupação média, receita das próximas 4 semanas, fluxo de caixa ' +
                'previsto e <b>pace vs. ano anterior</b> — o cartão de risco acende ' +
                'quando há reserva com chance alta de no-show.',
              side: 'top',
            },
          },
        ]);
      },
    }),
  ),

  withHooks({
    onInit(store, rt = inject(RealtimeService)): void {
      // deltas das fontes do BI → recarrega a aba ativa
      let ultimo = -1;
      effect(() => {
        const v = rt.mudanca(
          'reserva',
          'consumo',
          'pagamento',
          'lancamento',
          'avaliacao',
          'cliente',
          'manutencao_ordem',
          'governanca_tarefa',
          'funcionario_jornada',
          'escala_turno',
          'estoque',
          'movimento_estoque',
        );
        if (ultimo < 0) {
          ultimo = v;
          return;
        }
        if (v !== ultimo) {
          ultimo = v;
          const a = store.aba();
          store.carregadas.delete(a);
          if (a === 'visao') store.carregarVisao();
          else store.trocar(a);
        }
      });
      store.carregarVisao();
      store.carregadas.add('visao');
    },
  }),
);
