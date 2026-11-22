// UI de integracao-didit — template, estilos e bindings. A lógica vive em integracao-didit.store.ts.
import { Component, inject, input } from '@angular/core';
import { RouterLink } from '@angular/router';
import { ReactiveFormsModule } from '@angular/forms';
import { MatIconModule } from '@angular/material/icon';
import { IntegracaoDiditStore } from './integracao-didit.store';
import type { AmbienteIntegracao } from '@core/models';

@Component({
  selector: 'app-integracao-didit',
  imports: [RouterLink, ReactiveFormsModule, MatIconModule],
  providers: [IntegracaoDiditStore],
  templateUrl: './integracao-didit.component.html',
  styleUrl: './integracao-didit.component.css',
})
export class IntegracaoDiditComponent {
  protected readonly store = inject(IntegracaoDiditStore);
  /** `:ambiente` da rota, normalizado — via withComponentInputBinding. */
  readonly ambiente = input<AmbienteIntegracao, string>('producao', {
    transform: (v) => (v === 'teste' ? 'teste' : 'producao'),
  });

  constructor() {
    this.store.vincular({ ambiente: this.ambiente });
  }
}
