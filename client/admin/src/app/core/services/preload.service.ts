import { Service, inject } from '@angular/core';
import { PreloadingStrategy, Route } from '@angular/router';
import { AuthStore } from '@core/services/auth.store';
import { Observable, of, switchMap, timer } from 'rxjs';

const PRELOAD_DELAY_MS = 3_000;

/** Antecipa apenas telas operacionais, depois da primeira renderização do painel. */
@Service()
export class PreloadService implements PreloadingStrategy {
  private readonly auth = inject(AuthStore);

  preload(route: Route, load: () => Observable<unknown>): Observable<unknown> {
    if (route.data?.['preload'] !== true || !this.canPreload()) return of(null);

    // A navegação direta continua imediata. Só o carregamento especulativo aguarda.
    return timer(PRELOAD_DELAY_MS).pipe(
      switchMap(() => (this.canPreload() ? load() : of(null))),
    );
  }

  private canPreload(): boolean {
    return this.auth.autenticado() && !this.auth.isContador();
  }
}
