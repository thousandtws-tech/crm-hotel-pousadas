import { DOCUMENT } from '@angular/common';
import { FocusTrap, FocusTrapFactory } from '@angular/cdk/a11y';
import {
  afterRenderEffect,
  DestroyRef,
  Directive,
  ElementRef,
  inject,
  input,
  output,
} from '@angular/core';

/** Gerencia o foco do painel lateral sem mover nem recriar o router-outlet. */
@Directive({
  selector: '[appReservaDrawer]',
  host: { '(document:keydown.escape)': 'aoPressionarEscape($event)' },
})
export class ReservaDrawerDirective {
  readonly aberto = input.required<boolean>({ alias: 'appReservaDrawer' });
  readonly drawerFechou = output<void>();

  private readonly painel: HTMLElement = inject(ElementRef).nativeElement;
  private readonly doc = inject(DOCUMENT);
  private readonly fabricaFoco = inject(FocusTrapFactory);
  private readonly destroy = inject(DestroyRef);
  private trap?: FocusTrap;
  private origem?: HTMLElement;

  constructor() {
    afterRenderEffect({
      mixedReadWrite: () => {
        if (this.aberto()) this.ativar();
        else this.desativar();
      },
    });
    this.destroy.onDestroy(() => this.trap?.destroy());
  }

  private ativar(): void {
    if (this.trap) return;
    const foco = this.doc.activeElement;
    if (foco instanceof HTMLElement && foco !== this.doc.body && !this.painel.contains(foco)) {
      this.origem = foco;
    }
    this.trap = this.fabricaFoco.create(this.painel);
    if (!this.modalInterno() && !this.painel.contains(this.doc.activeElement)) {
      this.painel.querySelector<HTMLElement>('app-reserva-detail .rd-topbar > button')
        ?.focus({ preventScroll: true });
      if (!this.painel.contains(this.doc.activeElement)) {
        if (!this.trap.focusFirstTabbableElement()) this.painel.focus({ preventScroll: true });
      }
    }
  }

  private desativar(): void {
    if (!this.trap) return;
    this.trap.destroy();
    this.trap = undefined;
    const origem = this.origem;
    this.origem = undefined;
    if (origem?.isConnected && !origem.closest('[inert], [hidden], [aria-hidden="true"]')) {
      origem.focus({ preventScroll: true });
      if (this.doc.activeElement === origem) return;
    }
    this.painel.closest('main')?.querySelector<HTMLElement>('[data-reserva-drawer-return]')
      ?.focus({ preventScroll: true });
  }

  private modalInterno(): Element | null {
    return this.painel.querySelector('[role="dialog"][aria-modal="true"]');
  }

  protected aoPressionarEscape(evento: Event): void {
    if (!this.aberto() || evento.defaultPrevented ||
        (evento instanceof KeyboardEvent && evento.repeat) || this.modalInterno()) return;

    // Um menu ou dialog aberto via CDK tem sua própria ação para Escape.
    const alvo = evento.target;
    if (alvo instanceof Element && alvo.closest('.cdk-overlay-pane')) return;

    evento.preventDefault();
    this.drawerFechou.emit();
  }
}
