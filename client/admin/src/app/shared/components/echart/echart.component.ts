// UI de echart — template, estilos e bindings. A lógica vive em echart.store.ts.
import { Component, ElementRef, inject, input, viewChild } from '@angular/core';
import { EChartStore, type EChartOption } from './echart.store';
export type { EChartOption };

@Component({
  selector: 'app-echart',
  providers: [EChartStore],
  templateUrl: './echart.component.html',
  styleUrl: './echart.component.css',
})
export class EChartComponent {
  protected readonly store = inject(EChartStore);
  readonly option = input.required<EChartOption>();
  readonly rotulo = input<string>('Gráfico');
  protected readonly el = viewChild.required<ElementRef<HTMLDivElement>>('el');

  constructor() {
    this.store.conectar(this.el, this.option);
  }
}
