// UI de manutencao — template, estilos e bindings. A lógica vive em manutencao.store.ts.
import { Component } from '@angular/core';
import { DatePipe } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { MatIconModule } from '@angular/material/icon';
import { ManutencaoStore } from './manutencao.store';
import { DataGridComponent } from '@shared/data-grid/data-grid.component';

@Component({
  selector: 'app-manutencao',
  imports: [FormsModule, DatePipe, MatIconModule, DataGridComponent],
  templateUrl: './manutencao.component.html',
  styleUrls: ['./manutencao.component.css'],
})
export class ManutencaoComponent extends ManutencaoStore {}
