// UI de nova-reserva-dialog — template, estilos e bindings. A lógica vive em nova-reserva-dialog.store.ts.
import { Component, input, output, inject } from '@angular/core';
import { ReactiveFormsModule } from '@angular/forms';
import { DecimalPipe } from '@angular/common';
import { MatIconModule } from '@angular/material/icon';
import { num } from '@core/utils/num.utils';
import { DateInputComponent } from '@shared/components/date-input/date-input.component';
import { of } from 'rxjs';
import { NovaReservaDialogStore } from './nova-reserva-dialog.store';

@Component({
  selector: 'app-nova-reserva-dialog',
  imports: [ReactiveFormsModule, DecimalPipe, MatIconModule, DateInputComponent],
  providers: [NovaReservaDialogStore],
  templateUrl: './nova-reserva-dialog.component.html',
  styleUrl: './nova-reserva-dialog.component.css',
})
export class NovaReservaDialogComponent {
  protected readonly store = inject(NovaReservaDialogStore);


  constructor() {
    this.store.vincular({ preseed: this.preseed, criada: this.criada });
  }
  readonly fechar = output<void>();
  readonly criada = output<void>();
  readonly preseed = input<{
    idacomodacao: number;
    entrada: string;
    saida: string;
  } | null>(null);
}
