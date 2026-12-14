// Lógica e estado de echart — separada da camada de UI (echart.component.ts).
// O componente herda os membros; templates e comportamento não mudam.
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
import { Directive } from '@angular/core';
import { IdentidadePousadaStore } from '@core/services/identidade-pousada.store';
import { CORES_PADRAO } from '@core/utils/identidade-visual.utils';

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

function aplicarPaleta(option: EChartOption, cores: string[]): EChartOption {
  const series = Array.isArray(option.series) ? option.series : option.series ? [option.series] : [];
  return {
    ...option,
    color: [
      ...cores,
      echarts.color.lift(cores[0], 0.35),
      echarts.color.lift(cores[1], -0.28),
      echarts.color.lift(cores[2], 0.46),
    ],
    series: series.map((serie, indice) => {
      const color = cores[indice % cores.length];
      if (serie.type === 'bar') {
        return { ...serie, itemStyle: { ...serie.itemStyle, color } };
      }
      if (serie.type === 'line') {
        return {
          ...serie,
          itemStyle: { ...serie.itemStyle, color },
          lineStyle: { ...serie.lineStyle, color },
          ...(serie.areaStyle
            ? { areaStyle: { ...serie.areaStyle, color: echarts.color.modifyAlpha(color, 0.16) } }
            : {}),
        };
      }
      return serie;
    }),
  };
}

@Directive()
export abstract class EChartStore {
  declare protected readonly option: InputSignal<EChartOption>;
  declare protected readonly rotulo: InputSignal<string>;
  declare protected readonly el: Signal<ElementRef<HTMLDivElement>>;

  private readonly identidade = inject(IdentidadePousadaStore);
  private chart: echarts.ECharts | null = null;
  private ro: ResizeObserver | null = null;
  private rafResize = 0;

  constructor() {
    inject(DestroyRef).onDestroy(() => {
      if (this.rafResize) cancelAnimationFrame(this.rafResize);
      this.ro?.disconnect();
      this.chart?.dispose();
      this.chart = null;
    });
    afterRenderEffect(() => {
      const el = this.el().nativeElement;
      if (!this.chart) {
        this.chart = echarts.init(el);
        // rAF: coalesce rajadas e tira o resize do "main process" do
        // setOption — chamá-lo ali dentro dispara warning do ECharts.
        this.ro = new ResizeObserver(() => {
          if (this.rafResize) return;
          this.rafResize = requestAnimationFrame(() => {
            this.rafResize = 0;
            this.chart?.resize();
          });
        });
        this.ro.observe(el);
      }
      const identidade = this.identidade.configuracao();
      const aparencia = identidade?.aparencia;
      const opt = aplicarPaleta(this.option(), [
        aparencia?.grafico_primaria ?? identidade?.secundaria ?? CORES_PADRAO.secundaria,
        aparencia?.grafico_secundaria ?? identidade?.destaque ?? CORES_PADRAO.destaque,
        aparencia?.grafico_terciaria ?? identidade?.primaria ?? CORES_PADRAO.primaria,
      ]);
      // notMerge:true reconstruía o gráfico inteiro a cada atualização.
      // replaceMerge troca só os componentes mudados e lazyUpdate agrupa
      // updates na mesma frame — updates de dados não dão reflow no canvas.
      this.chart.setOption(opt, {
        replaceMerge: ['xAxis', 'yAxis', 'series', 'grid', 'tooltip', 'legend'],
        lazyUpdate: true,
      });
    });
  }
}
