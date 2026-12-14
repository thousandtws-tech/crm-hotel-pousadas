import { Component, inject } from '@angular/core';
import {
  NavigationCancel,
  NavigationEnd,
  NavigationError,
  Router,
  RouterOutlet,
} from '@angular/router';
import { filter, first } from 'rxjs';
import { ConfirmDialogComponent } from '@shared/components/confirm-dialog/confirm-dialog.component';
import { ToastContainerComponent } from '@shared/components/toast-container/toast-container.component';
import { FullscreenLoaderComponent } from '@shared/loaders/fullscreen-loader.component';
import { ProgressBarComponent } from '@shared/loaders/progress-bar.component';
import { LoadingService } from '@core/services/loading.service';
import { AppUpdateComponent } from '@shared/components/app-update/app-update.component';

@Component({
  imports: [
    RouterOutlet,
    ToastContainerComponent,
    ConfirmDialogComponent,
    FullscreenLoaderComponent,
    ProgressBarComponent,
    AppUpdateComponent,
  ],
  selector: 'app-root',
  template: `
    <app-progress-bar />
    <router-outlet />
    <app-toasts />
    <app-confirm />
    <app-fullscreen-loader />
    <app-release-update />
  `,
})
export class App {
  private readonly loading = inject(LoadingService);

  constructor() {
    // Splash de boot: cobre o primeiro paint + restauração de sessão
    // até a primeira navegação resolver (sucesso, cancel ou erro).
    this.loading.mostrar('Preparando seu painel…');
    inject(Router)
      .events.pipe(
        filter(
          (e) =>
            e instanceof NavigationEnd ||
            e instanceof NavigationCancel ||
            e instanceof NavigationError,
        ),
        first(),
      )
      .subscribe(() => this.loading.ocultar());
    // Failsafe: se a primeira navegação travar (API fora do ar, guard
    // esperando refresh), o splash sai sozinho em vez de travar o app.
    setTimeout(() => this.loading.ocultarTudo(), 9000);
  }
}
