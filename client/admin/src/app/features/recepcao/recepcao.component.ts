// UI de recepcao — template, estilos e bindings. A lógica vive em recepcao.store.ts.
import { ImportarReservasComponent } from './importar-reservas.component';
import { computed } from '@angular/core';
import { agruparEstadias, EstadiaAgrupadaComponent } from '@shared/components/estadia-agrupada';
import { Component } from '@angular/core';
import { DatePipe } from '@angular/common';
import { RouterLink, RouterOutlet } from '@angular/router';
import { ReactiveFormsModule } from '@angular/forms';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatIconModule } from '@angular/material/icon';
import { MatMenuModule } from '@angular/material/menu';
import { MatPaginatorModule } from '@angular/material/paginator';
import { MatSelectModule } from '@angular/material/select';
import { MatTabsModule } from '@angular/material/tabs';
import { TapeChartComponent } from '../../shared/components/tape-chart/tape-chart.component';
import { NovaReservaDialogComponent } from '@shared/components/nova-reserva-dialog/nova-reserva-dialog.component';
import { DataGridComponent } from '@shared/data-grid/data-grid.component';
import { FinPagamentosOnlineComponent } from './pagamentos-online.component';
import { PullToRefreshDirective } from '@shared/loaders';
import { InternacionaisComponent } from './internacionais/internacionais.component';
import { RecepcaoStore } from './recepcao.store';
import { ClientesComponent } from '../../modules/clientes/clientes.component';
import { ReservaDrawerDirective } from '@shared/components/reserva-drawer.directive';

@Component({
  selector: 'app-recepcao',
  imports: [
    EstadiaAgrupadaComponent,
    ImportarReservasComponent,
    DatePipe,
    RouterLink,
    RouterOutlet,
    ReservaDrawerDirective,
    ReactiveFormsModule,
    MatFormFieldModule,
    MatIconModule,
    MatMenuModule,
    MatPaginatorModule,
    MatSelectModule,
    MatTabsModule,
    TapeChartComponent,
    NovaReservaDialogComponent,
    ClientesComponent,
    DataGridComponent,
    FinPagamentosOnlineComponent,
    InternacionaisComponent,
    PullToRefreshDirective,
  ],
  templateUrl: './recepcao.component.html',
  styleUrls: ['./recepcao.component.css', './recepcao.extra.css'],
})
export class RecepcaoComponent extends RecepcaoStore {
  private readonly estadias = computed(() => agruparEstadias(this.items()));
  protected readonly multiplas = computed(() => this.estadias().filter((g) => g.length > 1));
  protected readonly avulsas = computed(() =>
    this.estadias()
      .filter((g) => g.length === 1)
      .map((g) => g[0]),
  );
}
