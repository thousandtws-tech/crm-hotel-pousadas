// DRE — NgRx SignalStore (padrão do projeto).
// O componente provê e injeta `FinDreStore`; bindings usam `store.<membro>`.
import { computed, effect, inject } from '@angular/core';
import { FormControl, FormGroup } from '@angular/forms';
import {
  patchState,
  signalStore,
  withComputed,
  withHooks,
  withMethods,
  withProps,
  withState,
} from '@ngrx/signals';
import { RealtimeService } from '@core/services/realtime.service';
import { FinanceiroApi } from '@core/api/financeiro.api';
import { num } from '@core/utils/num.utils';
import { Dre, GrupoDre } from '@core/models/financeiro.models';
import { NotifyService } from '@core/services/notify.service';
import { TourService } from '@core/services/tour.service';

const BRL = new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' });
const fmt = (v: string | number | null | undefined) => BRL.format(num(v));

function isoLocal(d: Date): string {
  const p = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
}

const ROTULO_GRUPO: Record<GrupoDre, string> = {
  receita_bruta: 'Receita bruta',
  deducoes: 'Deduções',
  custos: 'Custos',
  despesas_operacionais: 'Despesas operacionais',
  resultado_financeiro: 'Resultado financeiro',
  outras: 'Outras receitas/despesas',
};

interface LinhaDre {
  rotulo: string;
  valor: number;
  estilo: 'item' | 'subtotal' | 'destaque';
  sinal?: number; // -1 para dedução visual
}

interface DreState {
  dre: Dre | null;
}

export const FinDreStore = signalStore(
  withState<DreState>({ dre: null }),

  withProps(() => ({
    fmt,
    num,
    ROTULO: ROTULO_GRUPO,
    range: new FormGroup({
      inicio: new FormControl<Date | null>(
        new Date(new Date().getFullYear(), new Date().getMonth(), 1),
      ),
      fim: new FormControl<Date | null>(
        new Date(new Date().getFullYear(), new Date().getMonth() + 1, 0),
      ),
    }),
    /** Período ISO aplicado no fetch — mutável pelos métodos. */
    faixa: { ini: '', fim: '' },
  })),

  withComputed(({ dre }) => ({
    margem: computed(() => {
      const d = dre();
      if (!d) return '0,0';
      const rl = num(d.receita_liquida);
      if (rl <= 0) return '0,0';
      const m = (num(d.resultado_liquido) / rl) * 100;
      return m.toLocaleString('pt-BR', { maximumFractionDigits: 1 });
    }),

    estrutura: computed<LinhaDre[]>(() => {
      const d = dre();
      if (!d) return [];
      const n = num;
      return [
        { rotulo: '(=) Receita bruta', valor: n(d.receita_bruta), estilo: 'subtotal' },
        {
          rotulo: '(−) Deduções (descontos, IBS, CBS…)',
          valor: -n(d.deducoes),
          estilo: 'item',
          sinal: -1,
        },
        { rotulo: '(=) Receita líquida', valor: n(d.receita_liquida), estilo: 'subtotal' },
        { rotulo: '(−) Custos', valor: -n(d.custos), estilo: 'item', sinal: -1 },
        {
          rotulo: '(−) Despesas operacionais',
          valor: -n(d.despesas_operacionais),
          estilo: 'item',
          sinal: -1,
        },
        { rotulo: '(=) Lucro operacional', valor: n(d.lucro_operacional), estilo: 'subtotal' },
        { rotulo: '(±) Resultado financeiro', valor: n(d.resultado_financeiro), estilo: 'item' },
        { rotulo: '(±) Outras receitas/despesas', valor: n(d.outras), estilo: 'item' },
        {
          rotulo: '(=) Resultado líquido do período',
          valor: n(d.resultado_liquido),
          estilo: 'destaque',
        },
      ];
    }),
  })),

  withMethods(
    (
      store,
      api = inject(FinanceiroApi),
      notify = inject(NotifyService),
      tour = inject(TourService),
    ) => ({
      definirRangeInicial(): void {
        const { inicio, fim } = store.range.value;
        if (inicio && fim) {
          store.faixa.ini = isoLocal(inicio);
          store.faixa.fim = isoLocal(fim);
        }
      },

      aplicarRange(): void {
        const { inicio, fim } = store.range.value;
        if (inicio && fim) {
          store.faixa.ini = isoLocal(inicio);
          store.faixa.fim = isoLocal(fim);
          this.carregar();
        }
      },

      carregar(): void {
        patchState(store, { dre: null });
        api
          .dre(store.faixa.ini || undefined, store.faixa.fim || undefined)
          .subscribe({
            next: (d) => patchState(store, { dre: d }),
            error: (e) => notify.erro(e),
          });
      },

      iniciarTour(): void {
        tour.iniciar([
          {
            popover: {
              title: 'DRE',
              description:
                'O demonstrativo de resultados em <b>regime de competência</b>: ' +
                'receitas e despesas agrupadas por natureza, não por data de ' +
                'pagamento.',
            },
          },
          {
            element: '#tour-periodo',
            popover: {
              title: 'Competência',
              description:
                'Escolha o período contábil — o DRE mostra se a pousada deu ' +
                '<b>lucro ou prejuízo</b>, independente de quando o dinheiro ' +
                'movimentou.',
              side: 'bottom',
            },
          },
          {
            element: '#tour-nav',
            popover: {
              title: 'DRE × Fluxo',
              description:
                'Compare com o <b>Fluxo de caixa</b> (regime de caixa): lucro e ' +
                'caixa podem contar histórias diferentes do mesmo mês.',
              side: 'bottom',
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
        const v = rt.mudanca('lancamento', 'baixa_lancamento', 'consumo', 'pagamento');
        if (ultimo < 0) {
          ultimo = v;
          return;
        }
        if (v !== ultimo) {
          ultimo = v;
          store.carregar();
        }
      });
      store.definirRangeInicial();
      store.carregar();
    },
  }),
);
