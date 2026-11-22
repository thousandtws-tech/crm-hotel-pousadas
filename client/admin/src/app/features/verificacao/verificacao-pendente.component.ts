// UI de verificacao-pendente — template, estilos e bindings. A lógica vive em verificacao-pendente.store.ts.
import { Component, inject } from '@angular/core';
import { MatIconModule } from '@angular/material/icon';
import { VerificacaoPendenteStore } from './verificacao-pendente.store';

@Component({
  selector: 'app-verificacao-pendente',
  imports: [MatIconModule],
  providers: [VerificacaoPendenteStore],
  templateUrl: './verificacao-pendente.component.html',
  styleUrl: './verificacao-pendente.component.css',
})
export class VerificacaoPendenteComponent {
  protected readonly store = inject(VerificacaoPendenteStore);
}
