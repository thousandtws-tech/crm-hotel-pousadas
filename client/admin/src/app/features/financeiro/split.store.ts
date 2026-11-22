// Lógica e estado de split — separada da camada de UI (split.component.ts).
// O componente herda os membros; templates e comportamento não mudam.
import { computed, effect, inject } from '@angular/core';
import { RealtimeService } from '@core/services/realtime.service';
import { FormControl, FormGroup, Validators } from '@angular/forms';
import { FinanceiroApi } from '@core/api/financeiro.api';
import { num } from '@core/utils/num.utils';
import { SplitEventoView, SplitResumo, StatusSplit, TributoApuracao, TributoConfig } from '@core/models/financeiro.models';
import type { ColDef, ValueFormatterParams, ValueGetterParams } from 'ag-grid-community';
import { StatusChipCell } from '@shared/data-grid/grid-cells';
import { NotifyService } from '@core/services/notify.service';
import { TourService } from '@core/services/tour.service';

const BRL = new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' });
const fmt = (v: string | number | null | undefined) => BRL.format(num(v));
const PCT = (v: string | number | null | undefined) =>
  `${num(v).toLocaleString('pt-BR', { maximumFractionDigits: 3 })}%`;

function isoLocal(d: Date): string {
  const p = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
}
import { patchState, signalStore, withComputed, withHooks, withMethods, withProps, withState } from '@ngrx/signals';

interface FinSplitState {
  config: TributoConfig | null;
  resumo: SplitResumo | null;
  eventos: SplitEventoView[];
  apuracoes: TributoApuracao[];
  cfgAberto: boolean;
  recAberto: boolean;
  page: number;
  total: number;
}

const TOM: Record<StatusSplit, 'ok' | 'aviso' | 'info' | 'neutro'> = {
    provisionado: 'aviso',
    segregado: 'info',
    recolhido: 'ok',
  };

export const FinSplitStore = signalStore(
  withState<FinSplitState>({
    config: null,
    resumo: null,
    eventos: [],
    apuracoes: [],
    cfgAberto: false,
    recAberto: false,
    page: 1,
    total: 0,
  }),
  withProps(() => ({
    fmt: fmt,
    num: num,
    PCT: PCT,
    colApuracoes: ([
    {
      headerName: 'Competência',
      field: 'competencia',
      width: 130,
      valueFormatter: (p: ValueFormatterParams) => (p.value ? `${p.value.slice(5, 7)}/${p.value.slice(0, 4)}` : '—'),
    },
    {
      headerName: 'IBS',
      field: 'valor_ibs',
      width: 130,
      type: 'numericColumn',
      valueFormatter: (p: ValueFormatterParams) => fmt(p.value),
    },
    {
      headerName: 'CBS',
      field: 'valor_cbs',
      width: 130,
      type: 'numericColumn',
      valueFormatter: (p: ValueFormatterParams) => fmt(p.value),
    },
    {
      headerName: 'Total',
      width: 140,
      type: 'numericColumn',
      valueGetter: (p: ValueGetterParams) => num(p.data?.valor_ibs) + num(p.data?.valor_cbs),
      valueFormatter: (p: ValueFormatterParams) => fmt(p.value),
    },
    {
      headerName: 'Status',
      field: 'status',
      width: 130,
      cellRenderer: StatusChipCell,
      cellRendererParams: {
        rotulo: (a: TributoApuracao) =>
          a.status === 'recolhido' ? 'Recolhido' : 'Provisionado',
        tom: (a: TributoApuracao) => (a.status === 'recolhido' ? 'ok' : 'aviso'),
      },
    },
  ]) as ColDef<TributoApuracao>[],
    colEventos: ([
    {
      headerName: 'Origem',
      field: 'origem',
      width: 110,
      valueFormatter: (p: ValueFormatterParams) => (p.value === 'consumo' ? 'Consumo' : 'Baixa'),
    },
    {
      headerName: 'Descrição',
      field: 'descricao',
      flex: 2,
      minWidth: 180,
      valueFormatter: (p: ValueFormatterParams) => p.value ?? '—',
    },
    {
      headerName: 'Competência',
      field: 'competencia',
      width: 120,
      valueFormatter: (p: ValueFormatterParams) => (p.value ? `${p.value.slice(5, 7)}/${p.value.slice(0, 4)}` : '—'),
    },
    {
      headerName: 'Base',
      field: 'base',
      width: 115,
      type: 'numericColumn',
      valueFormatter: (p: ValueFormatterParams) => fmt(p.value),
    },
    {
      headerName: 'IBS',
      field: 'valor_ibs',
      width: 110,
      type: 'numericColumn',
      valueFormatter: (p: ValueFormatterParams) => fmt(p.value),
    },
    {
      headerName: 'CBS',
      field: 'valor_cbs',
      width: 110,
      type: 'numericColumn',
      valueFormatter: (p: ValueFormatterParams) => fmt(p.value),
    },
    {
      headerName: 'Líquido',
      field: 'valor_liquido',
      width: 120,
      type: 'numericColumn',
      valueFormatter: (p: ValueFormatterParams) => fmt(p.value),
    },
    {
      headerName: 'Status',
      field: 'status',
      width: 125,
      cellRenderer: StatusChipCell,
      cellRendererParams: {
        rotulo: (e: SplitEventoView) => e.status,
        tom: (e: SplitEventoView) => TOM[e.status] ?? 'neutro',
      },
    },
  ]) as ColDef<SplitEventoView>[],
    cfgForm: new FormGroup({
    aliq_ibs: new FormControl<number | null>(null, {
      validators: [Validators.required, Validators.min(0)],
    }),
    aliq_cbs: new FormControl<number | null>(null, {
      validators: [Validators.required, Validators.min(0)],
    }),
    regime: new FormControl<'split' | 'destaque'>('split', { nonNullable: true }),
    vigente_desde: new FormControl(isoLocal(new Date()), { nonNullable: true }),
  }),
    recForm: new FormGroup({
    competencia: new FormControl(
      `${new Date().getFullYear()}-${String(new Date().getMonth() + 1).padStart(2, '0')}`,
      { nonNullable: true, validators: [Validators.required] },
    ),
  }),
  })),
  withComputed((store) => ({
    totalPaginas: computed(() => Math.max(1, Math.ceil(store.total() / 20))),
  })),
  withMethods(
    (store,
      rt = inject(RealtimeService),
      financeiroApi = inject(FinanceiroApi),
      notify = inject(NotifyService),
      tour = inject(TourService),
    ) => {

      return {
        definirRecAberto(v: boolean): void {
                patchState(store, { recAberto: v });
              },

        carregar(): void {
            financeiroApi.tributoConfig().subscribe({
              next: (c) => patchState(store, { config: c }),
              error: (e) => notify.erro(e),
            });
            financeiroApi.splitResumo().subscribe({
              next: (r) => patchState(store, { resumo: r }),
              error: (e) => notify.erro(e),
            });
            financeiroApi.listarApuracoes().subscribe({
              next: (a) => patchState(store, { apuracoes: a }),
              error: () => undefined,
            });
            this.carregarEventos();
          },
        carregarEventos(): void {
            financeiroApi.splitEventos(null, null, store.page()).subscribe({
              next: (p) => {
                patchState(store, { eventos: p.items });
                patchState(store, { total: p.total });
              },
              error: (e) => notify.erro(e),
            });
          },
        pagina(p: number): void {
            patchState(store, { page: p });
            this.carregarEventos();
          },
        toggleConfig(): void {
            patchState(store, { cfgAberto: ((v) => !v)(store.cfgAberto()) });
            const c = store.config();
            if (c) {
              store.cfgForm.patchValue({
                aliq_ibs: num(c.aliq_ibs),
                aliq_cbs: num(c.aliq_cbs),
                regime: c.regime === 'destaque' ? 'destaque' : 'split',
                vigente_desde: isoLocal(new Date()),
              });
            }
          },
        salvarConfig(): void {
            if (store.cfgForm.invalid) return;
            const v = store.cfgForm.getRawValue();
            financeiroApi
              .criarTributoConfig({
                aliq_ibs: Number(v.aliq_ibs),
                aliq_cbs: Number(v.aliq_cbs),
                regime: v.regime,
                vigente_desde: v.vigente_desde,
              })
              .subscribe({
                next: () => {
                  notify.ok('Alíquotas atualizadas.');
                  patchState(store, { cfgAberto: false });
                  this.carregar();
                },
                error: (e) => notify.erro(e),
              });
          },
        toggleRecolher(): void {
            patchState(store, { recAberto: ((v) => !v)(store.recAberto()) });
          },
        confirmarRecolher(): void {
            const mes = store.recForm.controls.competencia.value; // "yyyy-MM"
            if (!mes) return;
            financeiroApi.recolherApuracao(`${mes}-01`).subscribe({
              next: (a) => {
                notify.ok(
                  `Apuração ${mes} fechada: ${fmt(num(a.valor_ibs) + num(a.valor_cbs))} recolhidos.`,
                );
                patchState(store, { recAberto: false });
                this.carregar();
              },
              error: (e) => notify.erro(e),
            });
          },
        iniciarTour(): void {
            tour.iniciar([
              {
                popover: {
                  title: 'Split payment — IBS/CBS',
                  description:
                    'Reforma tributária: parte do recebimento já sai <b>segregada ' +
                    'para os tributos</b> (IBS/CBS) antes de cair na conta.',
                },
              },
              {
                element: '#tour-aliquotas',
                popover: {
                  title: 'Alíquotas vigentes',
                  description:
                    'Configure os percentuais por competência — os novos recebimentos ' +
                    'passam a segregar automaticamente pela alíquota do período.',
                  side: 'bottom',
                },
              },
              {
                element: '#tour-nav',
                popover: {
                  title: 'Onde o split aparece',
                  description:
                    'Os valores segregados entram na <b>Visão geral</b> e no ' +
                    '<b>Fluxo de caixa</b> marcados — você vê o líquido real da casa.',
                  side: 'bottom',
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
      
      let ultimo = -1;
          effect(() => {
            const v = rt.mudanca('split_payment', 'pagamento');
            if (ultimo < 0) {
              ultimo = v;
              return;
            }
            if (v !== ultimo) {
              ultimo = v;
              store.carregar();
            }
          });
      store.carregar();    },
  }),
);
export type FinSplitStore = InstanceType<typeof FinSplitStore>;
