// UI de pagamentos — template, estilos e bindings. A lógica vive em pagamentos.store.ts.
import { Component, inject } from '@angular/core';
import { MatIconModule } from '@angular/material/icon';
import { PagamentosStore } from './pagamentos.store';
import { AuthStore } from '@core/services/auth.store';

@Component({
  selector: 'app-pagamentos',
  host: { '(document:keydown.escape)': 'store.onEsc()' },
  imports: [MatIconModule],
  providers: [PagamentosStore],
  templateUrl: './pagamentos.component.html',
  styleUrl: './pagamentos.component.css',
})
export class PagamentosComponent {
  protected readonly store = inject(PagamentosStore);
  protected readonly auth = inject(AuthStore);}
