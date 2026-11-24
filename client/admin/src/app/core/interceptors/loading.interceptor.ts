// Interceptor: conta requisições em voo para a barra de progresso
// global (ProgressService). Requests marcadas com SEM_PROGRESSO
// (consultas silenciosas/polling) não movem a barra.

import { HttpContextToken, HttpInterceptorFn } from '@angular/common/http';
import { inject } from '@angular/core';
import { finalize } from 'rxjs';
import { ProgressService } from '@core/services/progress.service';

/** Marcar com `new HttpContext().set(SEM_PROGRESSO, true)`. */
export const SEM_PROGRESSO = new HttpContextToken<boolean>(() => false);

export const loadingInterceptor: HttpInterceptorFn = (req, next) => {
  if (req.context.get(SEM_PROGRESSO)) return next(req);
  const progress = inject(ProgressService);
  progress.httpIniciou();
  return next(req).pipe(finalize(() => progress.httpTerminou()));
};
