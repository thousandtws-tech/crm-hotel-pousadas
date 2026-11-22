// Dialog de confirmação — NgRx SignalStore (padrão do projeto).
// O efeito de foco fica no componente: depende do viewChild do botão.
import { inject } from '@angular/core';
import { signalStore, withMethods, withProps } from '@ngrx/signals';
import { ConfirmService } from '@core/services/confirm.service';

export const ConfirmDialogStore = signalStore(
  withProps(() => ({ confirm: inject(ConfirmService) })),
  withMethods((store) => ({
    fechar(): void {
      store.confirm.responder(false);
    },
  })),
);
