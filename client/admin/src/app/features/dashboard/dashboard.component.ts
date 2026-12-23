// UI de dashboard — template, estilos e bindings. A lógica vive em dashboard.store.ts.
import { Component, computed, inject } from '@angular/core';
import { agruparEstadias, EstadiaAgrupadaComponent } from '@shared/components/estadia-agrupada';
import { Router, RouterLink } from '@angular/router';
import { DatePipe } from '@angular/common';
import { MatIconModule } from '@angular/material/icon';
import { EChartComponent } from '@shared/components/echart/echart.component';
import { PullToRefreshDirective } from '@shared/loaders';
import { DashboardStore } from './dashboard.store';

@Component({
  selector: 'app-dashboard',
  imports: [
    EstadiaAgrupadaComponent,
    RouterLink,
    DatePipe,
    MatIconModule,
    EChartComponent,
    PullToRefreshDirective,
  ],
  templateUrl: './dashboard.component.html',
  styleUrl: './dashboard.component.css',
})
export class DashboardComponent extends DashboardStore {
  private readonly navegacao = inject(Router);
  protected readonly recentes = computed(() =>
    agruparEstadias(this.dados()?.ultimas_reservas ?? []).slice(0, 8),
  );
  protected verQuarto(id: number) {
    void this.navegacao.navigate(['/reservas', id]);
  }
}
