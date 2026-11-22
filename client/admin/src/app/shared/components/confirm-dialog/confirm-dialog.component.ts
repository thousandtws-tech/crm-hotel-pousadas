// UI de confirm-dialog — template, estilos e bindings. A lógica vive em confirm-dialog.store.ts.
// O efeito de foco fica aqui: depende do viewChild do botão cancelar.
import { Component, effect, ElementRef, inject, viewChild } from '@angular/core';
import { ConfirmDialogStore } from './confirm-dialog.store';

@Component({
  selector: 'app-confirm',
  host: { '(document:keydown.escape)': 'store.fechar()' },
  providers: [ConfirmDialogStore],
  templateUrl: './confirm-dialog.component.html',
})
export class ConfirmDialogComponent {
  protected readonly store = inject(ConfirmDialogStore);
  protected readonly cancelarBtn = viewChild<ElementRef<HTMLButtonElement>>('cancelar');

  constructor() {
    effect(() => {
      if (this.store.confirm.atual()) this.cancelarBtn()?.nativeElement.focus();
    });
  }
}
