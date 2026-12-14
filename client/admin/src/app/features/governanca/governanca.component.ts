// UI de governanca — template, estilos e bindings. A lógica vive em governanca.store.ts.
import { Component } from '@angular/core';
import { DatePipe } from '@angular/common';
import { RouterLink } from '@angular/router';
import { FormsModule } from '@angular/forms';
import { MatIconModule } from '@angular/material/icon';
import { GovernancaStore } from './governanca.store';
import { BottomSheetComponent } from '@shared/components/bottom-sheet/bottom-sheet.component';
import { DataGridComponent } from '@shared/data-grid/data-grid.component';

@Component({
  selector: 'app-governanca',
  imports: [RouterLink, FormsModule, DatePipe, MatIconModule, DataGridComponent, BottomSheetComponent],
  templateUrl: './governanca.component.html',
  styleUrls: ['./governanca.component.css', '../operacao/operacao-area.css'],
})
export class GovernancaComponent extends GovernancaStore {}
