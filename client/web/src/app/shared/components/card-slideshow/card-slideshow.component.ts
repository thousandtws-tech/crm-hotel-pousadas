import { Component, DestroyRef, inject, input, signal } from '@angular/core';

/**
 * Slideshow editorial de card — estilo "Editorial Slider": no hover o
 * card atravessa as fotos da acomodação com crossfade suave + ken-burns
 * (zoom contínuo), com marcador de segmentos no canto. Sem hover, fica na
 * capa. Prefers-reduced-motion: nunca cicla — mostra a capa parada.
 */
@Component({
  selector: 'app-card-slideshow',
  template: `
    @for (img of images(); track img; let i = $index) {
      <img
        [src]="img"
        [alt]="i === 0 ? alt() : ''"
        loading="lazy"
        class="slide"
        [class.ativo]="i === idx()"
      />
    }
    @if (images().length > 1) {
      <span class="segs" aria-hidden="true">
        @for (img of images(); track img; let i = $index) {
          <i [class.on]="i === idx()"></i>
        }
      </span>
    }
  `,
  styles: `
    :host {
      display: block;
      position: relative;
      width: 100%;
      height: 100%;
      overflow: hidden;
    }
    .slide {
      position: absolute;
      inset: 0;
      width: 100%;
      height: 100%;
      object-fit: cover;
      opacity: 0;
      transform: scale(1.02);
      transition:
        opacity 620ms ease,
        transform 1800ms cubic-bezier(0.22, 0.61, 0.36, 1);
      will-change: opacity, transform;
    }
    .slide.ativo {
      opacity: 1;
      transform: scale(1.08);
    }
    .segs {
      position: absolute;
      top: 8px;
      left: 10px;
      z-index: 2;
      display: flex;
      gap: 4px;
    }
    .segs i {
      width: 16px;
      height: 2px;
      border-radius: 2px;
      background: rgba(255, 255, 255, 0.45);
      transition: background 0.3s ease;
    }
    .segs i.on {
      background: #fff;
    }
  `,
  host: {
    '(mouseenter)': 'play()',
    '(mouseleave)': 'stop()',
    '(focusin)': 'play()',
    '(focusout)': 'stop()',
  },
})
export class CardSlideshowComponent {
  public readonly images = input.required<string[]>();
  public readonly alt = input('');

  protected readonly idx = signal(0);
  private timer: ReturnType<typeof setInterval> | null = null;
  private readonly destroyRef = inject(DestroyRef);

  public constructor() {
    this.destroyRef.onDestroy(() => this.parar());
  }

  protected play(): void {
    if (this.images().length < 2) return;
    if (typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches) {
      return;
    }
    this.parar();
    this.timer = setInterval(() => {
      this.idx.update((i) => (i + 1) % this.images().length);
    }, 1400);
  }

  protected stop(): void {
    this.parar();
    this.idx.set(0);
  }

  private parar(): void {
    if (this.timer !== null) {
      clearInterval(this.timer);
      this.timer = null;
    }
  }
}
