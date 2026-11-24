import { Component, inject } from '@angular/core';
import { ProgressService } from '@core/services/progress.service';

/**
 * Barra fina no topo — estilo YouTube/Airbnb. Mostra progresso de
 * navegação (determinado, trickle) e de chamadas HTTP (indeterminado).
 * Montada uma vez no App root; o estado vive no ProgressService.
 */
@Component({
  selector: 'app-progress-bar',
  template: `
    @if (progress.ativa()) {
      <div
        class="pgb"
        [class.pgb-ind]="progress.indeterminada()"
        [class.pgb-fim]="progress.finalizando()"
        role="progressbar"
        [attr.aria-valuenow]="progress.indeterminada() ? null : progress.valorArredondado()"
        aria-valuemin="0"
        aria-valuemax="100"
        aria-label="Carregando"
      >
        <span class="pgb-fill" [style.width.%]="progress.valor()"></span>
      </div>
    }
  `,
  styleUrl: './progress-bar.component.css',
})
export class ProgressBarComponent {
  protected readonly progress = inject(ProgressService);
}
