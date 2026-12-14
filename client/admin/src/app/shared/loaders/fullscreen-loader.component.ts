import { Component, inject } from '@angular/core';
import { NgOptimizedImage } from '@angular/common';
import { IdentidadePousadaStore } from '@core/services/identidade-pousada.store';
import { LoadingService } from '@core/services/loading.service';

/**
 * Overlay de tela cheia para esperas que bloqueiam o uso — boot da
 * aplicação, restauração de sessão, operações críticas. Controlado pelo
 * LoadingService (contador: N mostrar() pedem N ocultar()).
 */
@Component({
  selector: 'app-fullscreen-loader',
  imports: [NgOptimizedImage],
  template: `
    @if (loading.ativo()) {
      <div class="fsl">
        <div class="fsl-box">
          <div class="fsl-marca">
            <div class="fsl-logo">
              <img [ngSrc]="pousada.logo()" [alt]="pousada.nome()" fill priority (error)="pousada.usarLogoPadrao()" />
            </div>
          </div>
          <div class="fsl-andamento">
            <div class="fsl-meta">
              <p class="fsl-txt" role="status">{{ loading.rotulo() }}</p>
              @if (pousada.id(); as id) {
                <span class="fsl-id">ID {{ id }}</span>
              }
            </div>
            <div class="fsl-trilho" aria-hidden="true"></div>
          </div>
        </div>
      </div>
    }
  `,
  styleUrl: './fullscreen-loader.component.css',
})
export class FullscreenLoaderComponent {
  protected readonly loading = inject(LoadingService);
  protected readonly pousada = inject(IdentidadePousadaStore);
}
