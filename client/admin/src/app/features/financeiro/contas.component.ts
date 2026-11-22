// UI de contas — template, estilos e bindings. A lógica vive em contas.store.ts.
import { Component, inject } from '@angular/core';
import { DatePipe } from '@angular/common';
import { DataGridComponent } from '@shared/data-grid/data-grid.component';
import { ReactiveFormsModule } from '@angular/forms';
import { MatIconModule } from '@angular/material/icon';
import { DateInputComponent } from '@shared/components/date-input/date-input.component';
import { num } from '@core/utils/num.utils';
import { FinNavComponent } from './fin-nav.component';
import { FinContasStore } from './contas.store';

@Component({
  selector: 'app-fin-contas',
  imports: [
    FinNavComponent,
    DatePipe,
    ReactiveFormsModule,
    MatIconModule,
    DateInputComponent,
    DataGridComponent,
  ],
  providers: [FinContasStore],
  templateUrl: './contas.component.html',
  styleUrl: './contas.component.css',
})
export class FinContasComponent {
  protected readonly store = inject(FinContasStore);}
