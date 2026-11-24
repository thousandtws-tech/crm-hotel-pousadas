import {
  Directive,
  ElementRef,
  NgZone,
  OnDestroy,
  booleanAttribute,
  inject,
  input,
  output,
} from '@angular/core';

const LIMIAR = 72; // px puxados para disparar
const MAX = 110;

/**
 * Pull-to-refresh (gesto de puxar no topo, padrão mobile):
 * `<section appPullToRefresh [ptrDesativado]="carregando()" (ptr)="recarregar()">`
 *
 * Só reage a toque (pointerType touch) com o scroll no topo — mouse e
 * desktop não são afetados. O indicador é um elemento fixo criado pela
 * diretiva (`.app-ptr-ind`, estilos em styles.css).
 */
@Directive({ selector: '[appPullToRefresh]' })
export class PullToRefreshDirective implements OnDestroy {
  /** Desliga o gesto (ex.: já está recarregando). */
  readonly ptrDesativado = input(false, { transform: booleanAttribute });
  /** Disparado ao soltar após ultrapassar o limiar. */
  readonly ptr = output<void>();

  private readonly el = inject(ElementRef<HTMLElement>);
  private readonly zone = inject(NgZone);
  private indicador: HTMLElement | null = null;
  private inicioY = 0;
  private puxando = false;
  private dist = 0;
  private removendo: ReturnType<typeof setTimeout> | null = null;

  constructor() {
    // Listeners fora do Angular: gesto de alta frequência não pode
    // disparar CD a cada touchmove.
    this.zone.runOutsideAngular(() => {
      const h = this.el.nativeElement;
      h.addEventListener('touchstart', this.onStart, { passive: true });
      h.addEventListener('touchmove', this.onMove, { passive: false });
      h.addEventListener('touchend', this.onEnd, { passive: true });
      h.addEventListener('touchcancel', this.onEnd, { passive: true });
    });
  }

  ngOnDestroy(): void {
    const h = this.el.nativeElement;
    h.removeEventListener('touchstart', this.onStart);
    h.removeEventListener('touchmove', this.onMove);
    h.removeEventListener('touchend', this.onEnd);
    h.removeEventListener('touchcancel', this.onEnd);
    this.removerIndicador();
    if (this.removendo) clearTimeout(this.removendo);
  }

  private noTopo(): boolean {
    // Sobe até o ancestral rolável (a página rola na janela; dentro de
    // drawer/modal quem rola é o container, não o host).
    let el: HTMLElement | null = this.el.nativeElement;
    while (el) {
      const ov = getComputedStyle(el).overflowY;
      if ((ov === 'auto' || ov === 'scroll') && el.scrollHeight > el.clientHeight + 4) {
        return el.scrollTop <= 0;
      }
      el = el.parentElement;
    }
    return window.scrollY <= 0;
  }

  private onStart = (e: TouchEvent): void => {
    if (this.ptrDesativado() || !this.noTopo()) return;
    this.inicioY = e.touches[0].clientY;
    this.puxando = true;
    this.dist = 0;
  };

  private onMove = (e: TouchEvent): void => {
    if (!this.puxando || this.ptrDesativado()) return;
    const delta = e.touches[0].clientY - this.inicioY;
    if (delta <= 0 || !this.noTopo()) {
      this.dist = 0;
      this.indicador?.style.setProperty('--ptr-y', '0px');
      return;
    }
    // Resistência progressiva — puxar fica "pesado" depois do limiar.
    this.dist = Math.min(MAX, delta * 0.5);
    if (e.cancelable) e.preventDefault();
    this.garantirIndicador().style.setProperty('--ptr-y', `${this.dist}px`);
    this.indicador?.classList.toggle('pronto', this.dist >= LIMIAR);
  };

  private onEnd = (): void => {
    if (!this.puxando) return;
    this.puxando = false;
    const disparou = this.dist >= LIMIAR;
    this.dist = 0;
    if (this.indicador) {
      this.indicador.style.setProperty('--ptr-y', '0px');
      this.indicador.classList.remove('pronto');
      this.removendo = setTimeout(() => this.removerIndicador(), 260);
    }
    if (disparou && !this.ptrDesativado()) {
      this.zone.run(() => this.ptr.emit());
    }
  };

  private garantirIndicador(): HTMLElement {
    if (this.indicador) return this.indicador;
    if (this.removendo) clearTimeout(this.removendo);
    const d = document.createElement('div');
    d.className = 'app-ptr-ind';
    d.setAttribute('aria-hidden', 'true');
    d.innerHTML = '<span class="app-ptr-anel"></span>';
    document.body.appendChild(d);
    this.indicador = d;
    return d;
  }

  private removerIndicador(): void {
    this.indicador?.remove();
    this.indicador = null;
  }
}
