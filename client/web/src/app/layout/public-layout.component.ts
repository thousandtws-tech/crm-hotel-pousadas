import { Component, afterNextRender, inject, signal } from '@angular/core';
import { RouterOutlet } from '@angular/router';
import { HeaderComponent } from '../shared/components/header/header.component';
import { FooterComponent } from '../shared/components/footer/footer.component';
import { WhatsappFloatComponent } from '../shared/components/whatsapp-float/whatsapp-float.component';
import { MotionService } from '../core/services/motion.service';

@Component({
  selector: 'app-public-layout',
  imports: [RouterOutlet, HeaderComponent, FooterComponent, WhatsappFloatComponent],
  template: `
    @if (splashVisivel()) {
      <div
        class="fixed inset-0 z-[200] bg-[#032B38] flex flex-col items-center justify-center transition-transform duration-[560ms] ease-[cubic-bezier(.65,0,.35,1)]"
        [class.-translate-y-full]="splashSaindo()"
        [class.pointer-events-none]="splashSaindo()"
        aria-hidden="true"
      >
        <img src="/logo-splash.svg" alt="" class="block w-[min(74vw,300px)] sm:w-[320px] h-auto" />
        <div class="splash-wordmark mt-7 text-center">
          <p class="font-serif text-2xl sm:text-3xl tracking-[0.24em] text-white">ESPÍRITO DO MAR</p>
          <p class="text-[11px] tracking-[0.34em] uppercase text-[#DDA554] mt-2.5">Pousada · Peró, Cabo Frio</p>
        </div>
      </div>
    }
    <a href="#main-content" class="skip-link">Ir para o conteúdo</a>
    <div class="min-h-screen flex flex-col bg-white text-[#054054]">
      <app-header></app-header>
      <main id="main-content" class="flex-grow" tabindex="-1">
        <router-outlet></router-outlet>
      </main>
      <app-footer></app-footer>
      <app-whatsapp-float></app-whatsapp-float>
    </div>
  `
})
export class PublicLayoutComponent {
  private readonly motion = inject(MotionService);

  /** Splash de abertura (logo se desenhando) — renderiza já no SSR. */
  public readonly splashVisivel = signal(true);
  public readonly splashSaindo = signal(false);

  public constructor() {
    afterNextRender(() => {
      this.motion.iniciarLenis();
      // prefers-reduced-motion: sem splash — conteúdo imediato.
      if (this.motion.prefersReducedMotion) {
        this.splashVisivel.set(false);
        return;
      }
      // Traço ~1.05s + preenchimento ~0.95s → cortina sobe ~2s e sai do DOM.
      setTimeout(() => this.splashSaindo.set(true), 1950);
      setTimeout(() => this.splashVisivel.set(false), 2620);
    });
  }
}
