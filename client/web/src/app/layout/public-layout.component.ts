import { Component, afterNextRender, inject } from '@angular/core';
import { RouterOutlet } from '@angular/router';
import { HeaderComponent } from '../shared/components/header/header.component';
import { FooterComponent } from '../shared/components/footer/footer.component';
import { WhatsappFloatComponent } from '../shared/components/whatsapp-float/whatsapp-float.component';
import { CookieConsentComponent } from '../shared/components/cookie-consent/cookie-consent.component';
import { MotionService } from '../core/services/motion.service';

@Component({
  selector: 'app-public-layout',
  imports: [RouterOutlet, HeaderComponent, FooterComponent, WhatsappFloatComponent, CookieConsentComponent],
  template: `
    <a href="#main-content" class="skip-link">Ir para o conteúdo</a>
    <div class="min-h-screen flex flex-col bg-white text-[var(--color-ocean-deep)]">
      <app-header></app-header>
      <main id="main-content" class="flex-grow" tabindex="-1">
        <router-outlet></router-outlet>
      </main>
      <app-footer></app-footer>
      <app-whatsapp-float></app-whatsapp-float>
      <app-cookie-consent></app-cookie-consent>
    </div>
  `
})
export class PublicLayoutComponent {
  private readonly motion = inject(MotionService);

  public constructor() {
    // Lenis só vive no browser — SSR nunca instancia scroll suave.
    afterNextRender(() => {
      this.motion.iniciarLenis();
      // O splash vive fora do app-root (index.html) e sai via CSS; removo o nó por higiene.
      setTimeout(() => document.getElementById('ed-splash')?.remove(), 2800);
    });
  }
}
