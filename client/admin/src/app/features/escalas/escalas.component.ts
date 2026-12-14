// UI de escalas — template, estilos e bindings. A lógica vive em escalas.store.ts.
import { Component } from '@angular/core';
import { DatePipe } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { MatIconModule } from '@angular/material/icon';
import { EscalasStore } from './escalas.store';
import { BottomSheetComponent } from '@shared/components/bottom-sheet/bottom-sheet.component';
import { DataGridComponent } from '@shared/data-grid/data-grid.component';

@Component({
  selector: 'app-escalas',
  imports: [FormsModule, DatePipe, MatIconModule, DataGridComponent, BottomSheetComponent],
  templateUrl: './escalas.component.html',
  styleUrls: ['./escalas.component.css', '../operacao/operacao-area.css'],
})
export class EscalasComponent extends EscalasStore {}
