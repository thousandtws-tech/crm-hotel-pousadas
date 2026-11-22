// UI de inteligencia — template, estilos e bindings. A lógica vive em inteligencia.store.ts.
import { Component, inject } from '@angular/core';
import { CurrencyPipe, DatePipe } from '@angular/common';
import { MatIconModule } from '@angular/material/icon';
import { InteligenciaStore } from './inteligencia.store';

@Component({
  selector: 'app-inteligencia',
  imports: [DatePipe, CurrencyPipe, MatIconModule],
  providers: [InteligenciaStore],
  templateUrl: './inteligencia.component.html',
  styleUrl: './inteligencia.component.css',
})
export class InteligenciaComponent {
  protected readonly store = inject(InteligenciaStore);
}
