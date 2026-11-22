// Ciclo de vida do gráfico ECharts — NgRx SignalStore (padrão do projeto).
// Inputs/viewChild ficam no componente; ele chama `conectar(el, option)`
// no construtor (contexto de injeção) para ligar efeito e teardown.
import { DestroyRef, ElementRef, afterRenderEffect, inject } from '@angular/core';
import * as echarts from 'echarts/core';
import { BarChart, GaugeChart, LineChart, PieChart } from 'echarts/charts';
import { GridComponent, LegendComponent, TooltipComponent } from 'echarts/components';
import { CanvasRenderer } from 'echarts/renderers';
import type { ComposeOption } from 'echarts/core';
import type {
  BarSeriesOption,
  GaugeSeriesOption,
  LineSeriesOption,
  PieSeriesOption,
} from 'echarts/charts';
import type {
  GridComponentOption,
  LegendComponentOption,
  TooltipComponentOption,
} from 'echarts/components';
import type { InputSignal, Signal } from '@angular/core';
import { signalStore, withMethods, withProps } from '@ngrx/signals';

// Tree-shaking: só os módulos usados entram no bundle.
echarts.use([
  BarChart,
  GaugeChart,
  LineChart,
  PieChart,
  GridComponent,
  LegendComponent,
  TooltipComponent,
  CanvasRenderer,
]);

export type EChartOption = ComposeOption<
  | BarSeriesOption
  | GaugeSeriesOption
  | LineSeriesOption
  | PieSeriesOption
  | GridComponentOption
  | LegendComponentOption
  | TooltipComponentOption
>;

export const EChartStore = signalStore(
  withProps(() => ({
    chart: null as echarts.ECharts | null,
    ro: null as ResizeObserver | null,
    rafResize: 0,
  })),

  withMethods((store) => ({
    /** Liga o ciclo de vida do gráfico aos inputs do componente.
     *  Deve ser chamado num contexto de injeção (construtor do componente). */
    conectar(
      el: Signal<ElementRef<HTMLDivElement>>,
      option: InputSignal<EChartOption>,
    ): void {
      inject(DestroyRef).onDestroy(() => {
        if (store.rafResize) cancelAnimationFrame(store.rafResize);
        store.ro?.disconnect();
        store.chart?.dispose();
        store.chart = null;
      });
      afterRenderEffect(() => {
        const elNat = el().nativeElement;
        if (!store.chart) {
          store.chart = echarts.init(elNat);
          // rAF: coalesce rajadas e tira o resize do "main process" do
          // setOption — chamá-lo ali dentro dispara warning do ECharts.
          store.ro = new ResizeObserver(() => {
            if (store.rafResize) return;
            store.rafResize = requestAnimationFrame(() => {
              store.rafResize = 0;
              store.chart?.resize();
            });
          });
          store.ro.observe(elNat);
        }
        const opt = option();
        // replaceMerge troca só os componentes mudados e lazyUpdate agrupa
        // updates na mesma frame — updates de dados não dão reflow no canvas.
        store.chart.setOption(opt, {
          replaceMerge: ['xAxis', 'yAxis', 'series', 'grid', 'tooltip', 'legend'],
          lazyUpdate: true,
        });
      });
    },
  })),
);
