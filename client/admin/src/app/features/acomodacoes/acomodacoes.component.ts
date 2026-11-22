// UI de acomodacoes — template, estilos e bindings. A lógica vive em acomodacoes.store.ts.
import { DecimalPipe, DatePipe } from '@angular/common';
import { Component, inject } from '@angular/core';
import { ReactiveFormsModule } from '@angular/forms';
import { DataGridComponent } from '@shared/data-grid/data-grid.component';
import { MatIconModule } from '@angular/material/icon';
import { MatSelectModule } from '@angular/material/select';
import { MatFormFieldModule } from '@angular/material/form-field';
import { num } from '@core/utils/num.utils';
import { Quarto } from '@core/models/catalogo.models';
import { AcomodacoesStore } from './acomodacoes.store';
import { AuthStore } from '@core/services/auth.store';

@Component({
  selector: 'app-acomodacoes',
  host: { '(document:keydown.escape)': 'store.onEsc()' },
  imports: [
    DecimalPipe,
    DatePipe,
    MatIconModule,
    MatSelectModule,
    MatFormFieldModule,
    ReactiveFormsModule,
    DataGridComponent,
  ],
  providers: [AcomodacoesStore],
  templateUrl: './acomodacoes.component.html',
  styleUrl: './acomodacoes.component.css',
})
export class AcomodacoesComponent {
  protected readonly store = inject(AcomodacoesStore);
  protected readonly auth = inject(AuthStore);}
