// UI de estabelecimento — template, estilos e bindings. A lógica vive em estabelecimento.store.ts.
import { Component, inject } from '@angular/core';
import { ReactiveFormsModule } from '@angular/forms';
import { MatIconModule } from '@angular/material/icon';
import { DataGridComponent } from '@shared/data-grid/data-grid.component';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatSelectModule } from '@angular/material/select';
import { EstabelecimentoStore } from './estabelecimento.store';

@Component({
  selector: 'app-estabelecimento',
  host: { '(document:keydown.escape)': 'store.onEsc()' },
  imports: [ReactiveFormsModule, MatIconModule, MatFormFieldModule, MatSelectModule, DataGridComponent],
  providers: [EstabelecimentoStore],
  templateUrl: './estabelecimento.component.html',
  styleUrl: './estabelecimento.component.css',
})
export class EstabelecimentoComponent {
  protected readonly store = inject(EstabelecimentoStore);}
