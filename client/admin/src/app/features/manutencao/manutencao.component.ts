// UI de manutencao — template, estilos e bindings. A lógica vive em manutencao.store.ts.
import { Component } from '@angular/core';
import { DatePipe } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { MatIconModule } from '@angular/material/icon';
import { ManutencaoStore } from './manutencao.store';
import { BottomSheetComponent } from '@shared/components/bottom-sheet/bottom-sheet.component';
import { DataGridComponent } from '@shared/data-grid/data-grid.component';

@Component({
  selector: 'app-manutencao',
  imports: [FormsModule, DatePipe, MatIconModule, DataGridComponent, BottomSheetComponent],
  templateUrl: './manutencao.component.html',
  styleUrls: ['./manutencao.component.css', '../operacao/operacao-area.css'],
})
export class ManutencaoComponent extends ManutencaoStore {}
