// UI de pagamentos-online — template, estilos e bindings. A lógica vive em pagamentos-online.store.ts.
import { Component } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { FinPagamentosOnlineStore } from './pagamentos-online.store';
import { DataGridComponent } from '@shared/data-grid/data-grid.component';

@Component({
  selector: 'app-fin-pagamentos-online',
  imports: [FormsModule, DataGridComponent],
  templateUrl: './pagamentos-online.component.html',
  styleUrls: ['./pagamentos-online.component.css'],
})
export class FinPagamentosOnlineComponent extends FinPagamentosOnlineStore {}
