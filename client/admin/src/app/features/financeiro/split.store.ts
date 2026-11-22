// Lógica e estado de split — separada da camada de UI (split.component.ts).
// O componente herda os membros; templates e comportamento não mudam.
import { computed, effect, inject, signal, OnInit, Directive } from '@angular/core';
import { RealtimeService } from '@core/services/realtime.service';
import { FormControl, FormGroup, Validators } from '@angular/forms';
import { FinanceiroApi } from '@core/api/financeiro.api';
import { num } from '@core/utils/num.utils';
import {
  SplitEventoView,
  SplitResumo,
  StatusSplit,
  TributoApuracao,
  TributoConfig,
} from '@core/models/financeiro.models';
import type { ColDef } from 'ag-grid-community';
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

@Directive()
export abstract class FinSplitStore implements OnInit {
  private readonly rt = inject(RealtimeService);

  constructor() {
    let ultimo = -1;
    effect(() => {
      const v = this.rt.mudanca('split_payment', 'pagamento');
      if (ultimo < 0) {
        ultimo = v;
        return;
      }
      if (v !== ultimo) {
        ultimo = v;
        this.carregar();
      }
    });
  }

  private readonly financeiroApi = inject(FinanceiroApi);
  private readonly notify = inject(NotifyService);
  private readonly tour = inject(TourService);

  readonly fmt = fmt;
  readonly num = num;
  readonly PCT = PCT;

  readonly config = signal<TributoConfig | null>(null);
  readonly resumo = signal<SplitResumo | null>(null);
  readonly eventos = signal<SplitEventoView[]>([]);
  readonly apuracoes = signal<TributoApuracao[]>([]);
  readonly cfgAberto = signal(false);
  readonly recAberto = signal(false);
  readonly page = signal(1);
  readonly total = signal(0);
  readonly totalPaginas = computed(() => Math.max(1, Math.ceil(this.total() / 20)));

  // -- AG Grid -----------------------------------------------------------------
  private static readonly TOM: Record<StatusSplit, 'ok' | 'aviso' | 'info' | 'neutro'> = {
    provisionado: 'aviso',
    segregado: 'info',
    recolhido: 'ok',
  };

  readonly colApuracoes: ColDef<TributoApuracao>[] = [
    {
      headerName: 'Competência',
      field: 'competencia',
      width: 130,
      valueFormatter: (p) => (p.value ? `${p.value.slice(5, 7)}/${p.value.slice(0, 4)}` : '—'),
    },
    {
      headerName: 'IBS',
      field: 'valor_ibs',
      width: 130,
      type: 'numericColumn',
      valueFormatter: (p) => fmt(p.value),
    },
    {
      headerName: 'CBS',
      field: 'valor_cbs',
      width: 130,
      type: 'numericColumn',
      valueFormatter: (p) => fmt(p.value),
    },
    {
      headerName: 'Total',
      width: 140,
      type: 'numericColumn',
      valueGetter: (p) => num(p.data?.valor_ibs) + num(p.data?.valor_cbs),
      valueFormatter: (p) => fmt(p.value),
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
  ];

  readonly colEventos: ColDef<SplitEventoView>[] = [
    {
      headerName: 'Origem',
      field: 'origem',
      width: 115,
      cellRenderer: StatusChipCell,
      cellRendererParams: {
        rotulo: (e: SplitEventoView) => (e.origem === 'consumo' ? 'Consumo' : 'Baixa'),
        tom: () => 'info',
      },
    },
    {
      headerName: 'Descrição',
      field: 'descricao',
      flex: 2,
      minWidth: 180,
      valueFormatter: (p) => p.value ?? '—',
    },
    {
      headerName: 'Competência',
      field: 'competencia',
      width: 120,
      valueFormatter: (p) => (p.value ? `${p.value.slice(5, 7)}/${p.value.slice(0, 4)}` : '—'),
    },
    {
      headerName: 'Base',
      field: 'base',
      width: 115,
      type: 'numericColumn',
      valueFormatter: (p) => fmt(p.value),
    },
    {
      headerName: 'IBS',
      field: 'valor_ibs',
      width: 110,
      type: 'numericColumn',
      valueFormatter: (p) => fmt(p.value),
    },
    {
      headerName: 'CBS',
      field: 'valor_cbs',
      width: 110,
      type: 'numericColumn',
      valueFormatter: (p) => fmt(p.value),
    },
    {
      headerName: 'Líquido',
      field: 'valor_liquido',
      width: 120,
      type: 'numericColumn',
      valueFormatter: (p) => fmt(p.value),
    },
    {
      headerName: 'Status',
      field: 'status',
      width: 125,
      cellRenderer: StatusChipCell,
      cellRendererParams: {
        rotulo: (e: SplitEventoView) => e.status,
        tom: (e: SplitEventoView) => FinSplitStore.TOM[e.status] ?? 'neutro',
      },
    },
  ];

  readonly cfgForm = new FormGroup({
    aliq_ibs: new FormControl<number | null>(null, {
      validators: [Validators.required, Validators.min(0)],
    }),
    aliq_cbs: new FormControl<number | null>(null, {
      validators: [Validators.required, Validators.min(0)],
    }),
    regime: new FormControl<'split' | 'destaque'>('split', { nonNullable: true }),
    vigente_desde: new FormControl(isoLocal(new Date()), { nonNullable: true }),
  });

  readonly recForm = new FormGroup({
    competencia: new FormControl(
      `${new Date().getFullYear()}-${String(new Date().getMonth() + 1).padStart(2, '0')}`,
      { nonNullable: true, validators: [Validators.required] },
    ),
  });

  ngOnInit(): void {
    this.carregar();
  }

  carregar(): void {
    this.financeiroApi.tributoConfig().subscribe({
      next: (c) => this.config.set(c),
      error: (e) => this.notify.erro(e),
    });
    this.financeiroApi.splitResumo().subscribe({
      next: (r) => this.resumo.set(r),
      error: (e) => this.notify.erro(e),
    });
    this.financeiroApi.listarApuracoes().subscribe({
      next: (a) => this.apuracoes.set(a),
      error: () => undefined,
    });
    this.carregarEventos();
  }

  carregarEventos(): void {
    this.financeiroApi.splitEventos(null, null, this.page()).subscribe({
      next: (p) => {
        this.eventos.set(p.items);
        this.total.set(p.total);
      },
      error: (e) => this.notify.erro(e),
    });
  }

  pagina(p: number): void {
    this.page.set(p);
    this.carregarEventos();
  }

  toggleConfig(): void {
    this.cfgAberto.update((v) => !v);
    const c = this.config();
    if (c) {
      this.cfgForm.patchValue({
        aliq_ibs: num(c.aliq_ibs),
        aliq_cbs: num(c.aliq_cbs),
        regime: c.regime === 'destaque' ? 'destaque' : 'split',
        vigente_desde: isoLocal(new Date()),
      });
    }
  }

  salvarConfig(): void {
    if (this.cfgForm.invalid) return;
    const v = this.cfgForm.getRawValue();
    this.financeiroApi
      .criarTributoConfig({
        aliq_ibs: Number(v.aliq_ibs),
        aliq_cbs: Number(v.aliq_cbs),
        regime: v.regime,
        vigente_desde: v.vigente_desde,
      })
      .subscribe({
        next: () => {
          this.notify.ok('Alíquotas atualizadas.');
          this.cfgAberto.set(false);
          this.carregar();
        },
        error: (e) => this.notify.erro(e),
      });
  }

  toggleRecolher(): void {
    this.recAberto.update((v) => !v);
  }

  confirmarRecolher(): void {
    const mes = this.recForm.controls.competencia.value; // "yyyy-MM"
    if (!mes) return;
    this.financeiroApi.recolherApuracao(`${mes}-01`).subscribe({
      next: (a) => {
        this.notify.ok(
          `Apuração ${mes} fechada: ${fmt(num(a.valor_ibs) + num(a.valor_cbs))} recolhidos.`,
        );
        this.recAberto.set(false);
        this.carregar();
      },
      error: (e) => this.notify.erro(e),
    });
  }

  iniciarTour(): void {
    this.tour.iniciar([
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
  }
}
