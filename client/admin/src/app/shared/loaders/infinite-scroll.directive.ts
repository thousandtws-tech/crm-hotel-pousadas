import {
  Directive,
  ElementRef,
  OnDestroy,
  booleanAttribute,
  effect,
  inject,
  input,
  output,
} from '@angular/core';

/**
 * Sentinela de scroll infinito — coloque um elemento no fim da lista:
 * `<div appInfiniteScroll [infinitoDesativado]="fim()" (pertoDoFim)="carregarMais()"></div>`
 * Emite quando o elemento entra na viewport (com folga de rootMargin).
 * Padrão de uso: junto a `<app-loader>` e ao estado `carregandoMais`.
 */
@Directive({ selector: '[appInfiniteScroll]' })
export class InfiniteScrollDirective implements OnDestroy {
  /** true pausa a observação (fim da lista, erro, já carregando). */
  readonly infinitoDesativado = input(false, { transform: booleanAttribute });
  /** Folga da viewport para antecipar o disparo (px ou %). */
  readonly margem = input('240px');
  readonly pertoDoFim = output<void>();

  private readonly el = inject(ElementRef<HTMLElement>);
  private observer: IntersectionObserver | null = null;
  private armado = true;

  constructor() {
    // Rearma quando o consumidor volta a habilitar — evita rajada de
    // emissões enquanto a página seguinte ainda não chegou.
    effect(() => {
      if (!this.infinitoDesativado()) this.armado = true;
    });
    if (typeof IntersectionObserver === 'undefined') return;
    this.observer = new IntersectionObserver(
      (entradas) => {
        if (
          !this.armado ||
          this.infinitoDesativado() ||
          !entradas.some((e) => e.isIntersecting)
        ) {
          return;
        }
        this.armado = false;
        this.pertoDoFim.emit();
      },
      { root: null, rootMargin: this.margem(), threshold: 0 },
    );
    this.observer.observe(this.el.nativeElement);
  }

  ngOnDestroy(): void {
    this.observer?.disconnect();
    this.observer = null;
  }
}
