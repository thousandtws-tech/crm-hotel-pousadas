// UI de compras — template, estilos e bindings. A lógica vive em compras.store.ts.
import { DatePipe } from '@angular/common';
import { Component, inject } from '@angular/core';
import { ReactiveFormsModule } from '@angular/forms';
import { MatIconModule } from '@angular/material/icon';
import { DateInputComponent } from '@shared/components/date-input/date-input.component';
import { Fornecedor } from '@core/models/compras.models';
import { ComprasStore } from './compras.store';

@Component({
  selector: 'app-compras',
  imports: [ReactiveFormsModule, MatIconModule, DatePipe, DateInputComponent],
  providers: [ComprasStore],
  host: { '(document:keydown.escape)': 'store.fecharModais()' },
  templateUrl: './compras.component.html',
  styleUrl: './compras.component.css',
})
export class ComprasComponent {
  protected readonly store = inject(ComprasStore);}
