// Pilha de toasts — NgRx SignalStore (padrão do projeto).
import { inject } from '@angular/core';
import { signalStore, withMethods, withProps } from '@ngrx/signals';
import { NotifyService, ToastTipo } from '@core/services/notify.service';

export const ToastContainerStore = signalStore(
  withProps(() => ({ notify: inject(NotifyService) })),
  withMethods(() => ({
    rotulo(tipo: ToastTipo): string {
      switch (tipo) {
        case 'sucesso':
          return 'Sucesso';
        case 'erro':
          return 'Erro';
        default:
          return 'Atenção';
      }
    },
  })),
);
