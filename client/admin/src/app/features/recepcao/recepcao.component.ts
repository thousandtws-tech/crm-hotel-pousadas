// UI de recepcao — template, estilos e bindings. A lógica vive em recepcao.store.ts.
import { Component } from '@angular/core';
import { DatePipe } from '@angular/common';
import { RouterOutlet } from '@angular/router';
import { ReactiveFormsModule } from '@angular/forms';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatIconModule } from '@angular/material/icon';
import { MatPaginatorModule } from '@angular/material/paginator';
import { MatSelectModule } from '@angular/material/select';
import { TapeChartComponent } from '../../shared/components/tape-chart/tape-chart.component';
import { NovaReservaDialogComponent } from '@shared/components/nova-reserva-dialog/nova-reserva-dialog.component';
import { DataGridComponent } from '@shared/data-grid/data-grid.component';
import { FinPagamentosOnlineComponent } from './pagamentos-online.component';
import { PullToRefreshDirective } from '@shared/loaders';
import { RecepcaoStore } from './recepcao.store';

@Component({
  selector: 'app-recepcao',
  imports: [
    DatePipe,
    RouterOutlet,
    ReactiveFormsModule,
    MatFormFieldModule,
    MatIconModule,
    MatPaginatorModule,
    MatSelectModule,
    TapeChartComponent,
    NovaReservaDialogComponent,
    DataGridComponent,
    FinPagamentosOnlineComponent,
    PullToRefreshDirective,
  ],
  templateUrl: './recepcao.component.html',
  styleUrls: ['./recepcao.component.css', './recepcao.extra.css'],
})
export class RecepcaoComponent extends RecepcaoStore {}
