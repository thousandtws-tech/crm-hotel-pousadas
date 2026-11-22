// UI de fluxo-caixa — template, estilos e bindings. A lógica vive em fluxo-caixa.store.ts.
import { Component, inject } from '@angular/core';
import { ReactiveFormsModule } from '@angular/forms';
import { MatIconModule } from '@angular/material/icon';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatInputModule } from '@angular/material/input';
import { MatDatepickerModule } from '@angular/material/datepicker';
import { provideNativeDateAdapter } from '@angular/material/core';
import { num } from '@core/utils/num.utils';
import { EChartComponent } from '@shared/components/echart/echart.component';
import { FinNavComponent } from './fin-nav.component';
import { FinFluxoCaixaStore } from './fluxo-caixa.store';
import { DataGridComponent } from '@shared/data-grid/data-grid.component';

@Component({
  selector: 'app-fin-fluxo-caixa',
  providers: [FinFluxoCaixaStore, provideNativeDateAdapter()],
  imports: [
    FinNavComponent,
    ReactiveFormsModule,
    MatIconModule,
    MatFormFieldModule,
    MatInputModule,
    MatDatepickerModule,
    EChartComponent,
    DataGridComponent,
  ],
  templateUrl: './fluxo-caixa.component.html',
  styleUrl: './fluxo-caixa.component.css',
})
export class FinFluxoCaixaComponent {
  protected readonly store = inject(FinFluxoCaixaStore);}
