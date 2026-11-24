import { Component, inject } from '@angular/core';
import { LoadingService } from '@core/services/loading.service';
import { LoaderComponent } from './loader.component';

/**
 * Overlay de tela cheia para esperas que bloqueiam o uso — boot da
 * aplicação, restauração de sessão, operações críticas. Controlado pelo
 * LoadingService (contador: N mostrar() pedem N ocultar()).
 */
@Component({
  selector: 'app-fullscreen-loader',
  imports: [LoaderComponent],
  template: `
    @if (loading.ativo()) {
      <div class="fsl" role="alert" aria-busy="true" [attr.aria-label]="loading.rotulo()">
        <div class="fsl-box">
          <span class="fsl-logo" aria-hidden="true">EM</span>
          <app-loader tipo="pulso" tamanho="lg" [rotulo]="loading.rotulo()" />
          <p class="fsl-txt">{{ loading.rotulo() }}</p>
        </div>
      </div>
    }
  `,
  styleUrl: './fullscreen-loader.component.css',
})
export class FullscreenLoaderComponent {
  protected readonly loading = inject(LoadingService);
}
