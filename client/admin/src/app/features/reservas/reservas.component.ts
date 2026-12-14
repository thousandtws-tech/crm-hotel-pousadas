// UI de reservas — template, estilos e bindings. A lógica vive em reservas.store.ts.
import { Component } from '@angular/core';
import { RouterLink } from '@angular/router';
import { ReactiveFormsModule } from '@angular/forms';
import { DatePipe } from '@angular/common';
import { DataGridComponent } from '@shared/data-grid/data-grid.component';
import { MatPaginatorModule } from '@angular/material/paginator';
import { MatIconModule } from '@angular/material/icon';
import { MatDatepickerModule } from '@angular/material/datepicker';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatInputModule } from '@angular/material/input';
import { provideNativeDateAdapter } from '@angular/material/core';
import { num } from '@core/utils/num.utils';
import { NovaReservaDialogComponent } from '@shared/components/nova-reserva-dialog/nova-reserva-dialog.component';
import { TapeChartComponent } from '../../shared/components/tape-chart/tape-chart.component';
import { ReservaDetailComponent } from './reserva-detail.component';
import { ButtonLoadingDirective, PullToRefreshDirective } from '@shared/loaders';
import { ReservasStore } from './reservas.store';
import { ReservaDrawerDirective } from '@shared/components/reserva-drawer.directive';

@Component({
  selector: 'app-reservas',
  providers: [provideNativeDateAdapter()],
  imports: [
    RouterLink,
    DatePipe,
    ReactiveFormsModule,
    MatPaginatorModule,
    MatIconModule,
    MatDatepickerModule,
    MatFormFieldModule,
    MatInputModule,
    NovaReservaDialogComponent,
    TapeChartComponent,
    DataGridComponent,
    ReservaDetailComponent,
    ReservaDrawerDirective,
    ButtonLoadingDirective,
    PullToRefreshDirective,
  ],
  templateUrl: './reservas.component.html',
  styleUrls: ['./reservas.component.css', './reservas.extra.css'],
})
export class ReservasComponent extends ReservasStore {}
