// Lógica e estado de fluxo-caixa — separada da camada de UI (fluxo-caixa.component.ts).
// O componente herda os membros; templates e comportamento não mudam.
import { computed, effect, inject, signal, OnInit, Directive } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { catchError, map, of, Subject, switchMap } from 'rxjs';
import { RealtimeService } from '@core/services/realtime.service';
import { FormControl, FormGroup } from '@angular/forms';
import { FinanceiroApi } from '@core/api/financeiro.api';
import { num } from '@core/utils/num.utils';
import { FluxoCaixa, FluxoCaixaDia } from '@core/models/financeiro.models';

import { TourService } from '@core/services/tour.service';
import type { ColDef } from 'ag-grid-community';
import { ValorSinalCell } from '@shared/data-grid/grid-cells';
import { EChartOption } from '@shared/components/echart/echart.component';

const BRL = new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' });
const fmt = (v: string | number | null | undefined) => BRL.format(num(v));
const COMPACTO = new Intl.NumberFormat('pt-BR', { notation: 'compact', maximumFractionDigits: 1 });

function isoLocal(d: Date): string {
  const p = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
}
function inicioMes(): string {
  const d = new Date();
  return isoLocal(new Date(d.getFullYear(), d.getMonth(), 1));
}
function fimMes(): string {
  const d = new Date();
  return isoLocal(new Date(d.getFullYear(), d.getMonth() + 1, 0));
}

@Directive()
export abstract class FinFluxoCaixaStore implements OnInit {
  private readonly rt = inject(RealtimeService);

  private readonly consultas = new Subject<{ inicio: string; fim: string }>();

  constructor() {
    this.consultas.pipe(
      switchMap(({ inicio, fim }) => this.financeiroApi.fluxoCaixa(inicio, fim).pipe(
        map((dados) => ({ tipo: 'sucesso', dados }) as const),
        catchError(() => of({ tipo: 'erro' } as const)),
      )),
      takeUntilDestroyed(),
    ).subscribe((resultado) => {
      if (resultado.tipo === 'erro') {
        this.estado.set('erro');
        return;
      }
      this.fx.set(resultado.dados);
      this.estado.set('pronto');
    });

    let ultimo = -1;
    effect(() => {
      const v = this.rt.mudanca(
        'lancamento',
        'baixa_lancamento',
        'pagamento',
        'caixa_movimento',
      );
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
  private readonly tour = inject(TourService);

  readonly fmt = fmt;
  readonly num = num;
  readonly fx = signal<FluxoCaixa | null>(null);
  readonly estado = signal<'carregando' | 'pronto' | 'erro'>('carregando');

  // -- AG Grid -----------------------------------------------------------------
  readonly colDias: ColDef<FluxoCaixaDia>[] = [
    {
      headerName: 'Data',
      field: 'data',
      width: 130,
      valueFormatter: (p) => {
        const d = new Date(`${p.value}T00:00:00`);
        return Number.isNaN(d.getTime())
          ? p.value
          : d
              .toLocaleDateString('pt-BR', { weekday: 'short', day: '2-digit', month: '2-digit' })
              .replace('.', '');
      },
    },
    {
      headerName: 'Entradas',
      field: 'entradas',
      width: 125,
      cellRenderer: ValorSinalCell,
      cellRendererParams: {
        valor: (d: FluxoCaixaDia) => Math.abs(num(d.entradas)),
        fmt,
      },
    },
    {
      headerName: 'Saídas',
      field: 'saidas',
      width: 125,
      cellRenderer: ValorSinalCell,
      cellRendererParams: {
        valor: (d: FluxoCaixaDia) => -Math.abs(num(d.saidas)),
        fmt,
      },
    },
    {
      headerName: 'Saldo do dia',
      field: 'saldo',
      width: 130,
      cellRenderer: ValorSinalCell,
      cellRendererParams: { valor: (d: FluxoCaixaDia) => num(d.saldo), fmt },
    },
    {
      headerName: 'Acumulado',
      field: 'acumulado',
      width: 135,
      cellRenderer: ValorSinalCell,
      cellRendererParams: { valor: (d: FluxoCaixaDia) => num(d.acumulado), fmt },
    },
    {
      headerName: 'Prev. entradas',
      field: 'prev_entradas',
      width: 135,
      type: 'numericColumn',
      valueFormatter: (p) => fmt(p.value),
    },
    {
      headerName: 'Prev. saídas',
      field: 'prev_saidas',
      width: 125,
      type: 'numericColumn',
      valueFormatter: (p) => fmt(p.value),
    },
  ];

  readonly range = new FormGroup({
    inicio: new FormControl<Date | null>(
      new Date(new Date().getFullYear(), new Date().getMonth(), 1),
    ),
    fim: new FormControl<Date | null>(
      new Date(new Date().getFullYear(), new Date().getMonth() + 1, 0),
    ),
  });

  private ini = inicioMes();
  private fim = fimMes();

  readonly saldoFinalReal = computed(() => {
    const f = this.fx();
    if (!f) return '0';
    return String(num(f.saldo_abertura) + num(f.total_entradas) - num(f.total_saidas));
  });

  ngOnInit(): void {
    this.carregar();
  }

  aplicarRange(): void {
    const { inicio, fim } = this.range.value;
    if (inicio && fim) {
      this.ini = isoLocal(inicio);
      this.fim = isoLocal(fim);
      this.carregar();
    }
  }

  carregar(): void {
    this.fx.set(null);
    this.estado.set('carregando');
    this.consultas.next({ inicio: this.ini, fim: this.fim });
  }

  chartOption(): EChartOption {
    const f = this.fx();
    if (!f) return {};
    const dias = f.dias.map((d) => d.data.slice(8, 10) + '/' + d.data.slice(5, 7));
    return {
      tooltip: {
        trigger: 'axis',
        valueFormatter: (v: unknown) => BRL.format(Number(v)),
      },
      legend: { top: 0, textStyle: { color: '#5d6d7e', fontSize: 11 } },
      grid: { left: 8, right: 8, top: 34, bottom: 8, containLabel: true },
      xAxis: {
        type: 'category',
        data: dias,
        axisTick: { show: false },
        axisLine: { lineStyle: { color: '#dbe4e9' } },
        axisLabel: { color: '#7d97a1', fontSize: 10 },
      },
      yAxis: {
        type: 'value',
        axisLabel: {
          color: '#8fa3ab',
          fontSize: 11,
          formatter: (v: number) => COMPACTO.format(v),
        },
        splitLine: { lineStyle: { color: '#eef2f5' } },
      },
      series: [
        {
          name: 'Entradas',
          type: 'bar',
          stack: 'mov',
          barMaxWidth: 14,
          itemStyle: { color: '#1a6f8a', borderRadius: [0, 0, 0, 0] },
          data: f.dias.map((d) => num(d.entradas)),
        },
        {
          name: 'Saídas',
          type: 'bar',
          stack: 'mov2',
          barMaxWidth: 14,
          itemStyle: { color: '#b5811f' },
          data: f.dias.map((d) => num(d.saidas)),
        },
        {
          name: 'Acumulado',
          type: 'line',
          smooth: true,
          symbolSize: 5,
          lineStyle: { width: 2.4, color: '#054054' },
          itemStyle: { color: '#054054' },
          areaStyle: { color: 'rgba(5,64,84,0.06)' },
          data: f.dias.map((d) => num(d.acumulado)),
        },
      ],
    };
  }

  iniciarTour(): void {
    this.tour.iniciar([
      {
        popover: {
          title: 'Fluxo de caixa',
          description:
            'O <b>realizado</b> dia a dia somado à <b>projeção</b> dos ' +
            'vencimentos em aberto — responde "quanto entra e sai até X?".',
        },
      },
      {
        element: '#tour-periodo',
        popover: {
          title: 'Período de análise',
          description:
            'Escolha o intervalo — o gráfico e o detalhamento recalculam ' +
            'na hora.',
          side: 'bottom',
        },
      },
      {
        element: '#tour-detalhe',
        popover: {
          title: 'Dia a dia',
          description:
            'Entradas, saídas e saldo acumulado por dia. Dias com saldo ' +
            'negativo aparecem em alerta — antecipe recebíveis ou segure ' +
            'pagamentos.',
          side: 'top',
        },
      },
    ]);
  }
}
