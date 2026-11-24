import { Component } from '@angular/core';
import type { ILoadingOverlayAngularComp } from 'ag-grid-angular';
import type { ILoadingOverlayParams } from 'ag-grid-community';
import { LoaderComponent } from './loader.component';

/**
 * Overlay de carregamento do app-data-grid — plugado em
 * `[loadingOverlayComponent]` para todas as grids usarem o
 * `<app-loader>` unificado em vez do spinner padrão do AG Grid.
 */
@Component({
  selector: 'app-grid-loading-overlay',
  imports: [LoaderComponent],
  template: '<app-loader rotulo="Carregando…" [mostrarTexto]="true" />',
  styles: ':host { display: grid; place-items: center; height: 100%; }',
})
export class GridLoadingOverlayComponent implements ILoadingOverlayAngularComp {
  agInit(_params: ILoadingOverlayParams): void {}
}
