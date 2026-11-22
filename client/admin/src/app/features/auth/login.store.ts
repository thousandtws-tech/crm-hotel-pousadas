// Login — NgRx SignalStore (padrão do projeto).
import { inject } from '@angular/core';
import { Router } from '@angular/router';
import { FormBuilder, Validators } from '@angular/forms';
import { patchState, signalStore, withMethods, withProps, withState } from '@ngrx/signals';
import { AuthStore } from '@core/services/auth.store';

interface LoginState {
  carregando: boolean;
  erro: string | null;
}

export const LoginStore = signalStore(
  withState<LoginState>({ carregando: false, erro: null }),

  withProps(() => ({
    form: inject(FormBuilder).nonNullable.group({
      login: ['', Validators.required],
      senha: ['', Validators.required],
    }),
  })),

  withMethods((store, auth = inject(AuthStore), router = inject(Router)) => ({
    entrar(): void {
      if (store.form.invalid) return;
      patchState(store, { carregando: true, erro: null });
      const { login, senha } = store.form.getRawValue();
      auth.login(login, senha).subscribe({
        next: () => void router.navigateByUrl('/dashboard'),
        error: (e: { error?: { erro?: { mensagem?: string } } }) =>
          patchState(store, {
            carregando: false,
            erro: e.error?.erro?.mensagem ?? 'Usuário ou senha inválidos.',
          }),
      });
    },
  })),
);
