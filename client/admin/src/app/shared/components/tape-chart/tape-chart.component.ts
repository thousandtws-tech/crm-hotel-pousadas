// UI do tape chart reutilizável — apenas decorador e bindings. Lógica em tape-chart.store.ts.
import { Component, output, inject, input } from '@angular/core';
import { MapaQuarto } from '@core/models/reservas.models';
import { DatePipe } from '@angular/common';
import { MatIconModule } from '@angular/material/icon';
import { TapeChartStore } from './tape-chart.store';

@Component({
  selector: 'app-tape-chart',
  imports: [DatePipe, MatIconModule],
  providers: [TapeChartStore],
  templateUrl: './tape-chart.component.html',
  styleUrl: './tape-chart.component.css',
})
export class TapeChartComponent {
  protected readonly store = inject(TapeChartStore);
  readonly mapa = input<MapaQuarto[]>([]);
  readonly quartoAcao = output<{ q: MapaQuarto; acao: 'bloquear' | 'desbloquear' | 'limpar' | 'manut' }>();

  constructor() {
    this.store.vincular({ mapa: this.mapa, quartoAcao: this.quartoAcao, novaReserva: this.novaReserva });
  }
  readonly novaReserva = output<{
    idacomodacao: number;
    entrada: string;
    saida: string;
  }>();
}
