// Estado de autenticação — NgRx SignalStore global (providedIn: 'root').
// Access+refresh tokens persistidos em localStorage, usuário no estado.
// Rotação de refresh é serializada (single-flight) para chamadas
// concorrentes não dispararem 2 rotações.

import { computed, inject } from '@angular/core';
import { Router } from '@angular/router';
import {
  patchState,
  signalStore,
  withComputed,
  withMethods,
  withState,
} from '@ngrx/signals';
import { Observable, catchError, map, of, shareReplay, tap } from 'rxjs';
import { AuthApi } from '@core/api/auth.api';
import { FuncionarioView, TokenResponse } from '@core/models/funcionarios.models';

const K_ACCESS = 'clarituz.access';
const K_REFRESH = 'clarituz.refresh';
const K_USER = 'clarituz.user';

const accessToken = (): string | null => localStorage.getItem(K_ACCESS);
const refreshToken = (): string | null => localStorage.getItem(K_REFRESH);

const readUser = (): FuncionarioView | null => {
  try {
    const raw = localStorage.getItem(K_USER);
    return raw ? (JSON.parse(raw) as FuncionarioView) : null;
  } catch {
    return null;
  }
};

interface AuthState {
  user: FuncionarioView | null;
}

export const AuthStore = signalStore(
  { providedIn: 'root' },
  withState<AuthState>({ user: readUser() }),

  withComputed(({ user }) => ({
    autenticado: computed(() => user() !== null && accessToken() !== null),
    isAdmin: computed(() => user()?.nivel === 1),
    /** Pode consultar financeiro online e executar reembolsos (admin implícito). */
    canFinanceiro: computed(() => user()?.nivel === 1 || user()?.financeiro === true),
  })),

  withMethods((store, authApi = inject(AuthApi), router = inject(Router)) => {
    let refreshing: Observable<boolean> | null = null;

    const persist = (r: TokenResponse): void => {
      localStorage.setItem(K_ACCESS, r.access_token);
      localStorage.setItem(K_REFRESH, r.refresh_token);
      localStorage.setItem(K_USER, JSON.stringify(r.funcionario));
      patchState(store, { user: r.funcionario });
    };

    const limpar = (): void => {
      localStorage.removeItem(K_ACCESS);
      localStorage.removeItem(K_REFRESH);
      localStorage.removeItem(K_USER);
      patchState(store, { user: null });
    };

    return {
      accessToken,
      refreshToken,

      login(login: string, senha: string): Observable<FuncionarioView> {
        return authApi.login(login, senha).pipe(
          tap((r) => persist(r)),
          map((r) => r.funcionario),
        );
      },

      logout(): void {
        const rt = refreshToken();
        if (rt) authApi.logout(rt).subscribe({ error: () => undefined });
        limpar();
        void router.navigateByUrl('/login');
      },

      /** Rotação single-flight: retorna true quando a sessão foi renovada. */
      tentarRefresh(): Observable<boolean> {
        const rt = refreshToken();
        if (!rt) return of(false);
        refreshing ??= authApi.refresh(rt).pipe(
          tap((r) => persist(r)),
          map(() => true),
          catchError(() => {
            limpar();
            return of(false);
          }),
          shareReplay(1),
        );
        return refreshing.pipe(
          tap(() => {
            refreshing = null;
          }),
        );
      },

      sairSilencioso(): void {
        limpar();
        void router.navigateByUrl('/login');
      },
    };
  }),
);
