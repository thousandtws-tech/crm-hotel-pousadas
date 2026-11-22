// UI de escalas — template, estilos e bindings. A lógica vive em escalas.store.ts.
import { Component, inject } from '@angular/core';
import { DatePipe } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { MatIconModule } from '@angular/material/icon';
import { EscalasStore } from './escalas.store';
import { DataGridComponent } from '@shared/data-grid/data-grid.component';

@Component({
  selector: 'app-escalas',
  imports: [FormsModule, DatePipe, MatIconModule, DataGridComponent],
  providers: [EscalasStore],
  templateUrl: './escalas.component.html',
  styleUrls: ['./escalas.component.css'],
})
export class EscalasComponent {
  protected readonly store = inject(EscalasStore);}
