import { inject } from '@angular/core';
import { CanActivateFn, Router } from '@angular/router';
import { AuthStore } from '@core/services/auth.store';

export const authGuard: CanActivateFn = () => {
  const auth = inject(AuthStore);
  if (auth.autenticado()) return true;
  return inject(Router).createUrlTree(['/login']);
};

export const guestGuard: CanActivateFn = () => {
  const auth = inject(AuthStore);
  if (!auth.autenticado()) return true;
  return inject(Router).createUrlTree(['/']);
};

export const financeiroGuard: CanActivateFn = () =>
  inject(AuthStore).canFinanceiro() || inject(Router).createUrlTree(['/']);

export const adminGuard: CanActivateFn = () => {
  const auth = inject(AuthStore);
  if (auth.isAdmin()) return true;
  return inject(Router).createUrlTree(['/']);
};

export const crmGuard: CanActivateFn = () =>
  !inject(AuthStore).isContador() || inject(Router).createUrlTree(['/contabilidade']);

export const contadorGuard: CanActivateFn = () =>
  inject(AuthStore).isContador() || inject(Router).createUrlTree(['/']);
