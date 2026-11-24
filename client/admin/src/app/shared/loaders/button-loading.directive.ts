import { Directive, booleanAttribute, input } from '@angular/core';

/**
 * Loader dentro de botão de submit/ação:
 * `<button appBtnLoading [appBtnLoading]="salvando()">`
 * Enquanto ativo: desabilita, esconde o conteúdo e mostra um anel
 * giratório centralizado (CSS `.is-loading` em styles.css).
 */
@Directive({
  selector: 'button[appBtnLoading]',
  host: {
    '[disabled]': 'appBtnLoading()',
    '[class.is-loading]': 'appBtnLoading()',
    '[attr.aria-busy]': 'appBtnLoading() || null',
  },
})
export class ButtonLoadingDirective {
  readonly appBtnLoading = input(false, { transform: booleanAttribute });
}
