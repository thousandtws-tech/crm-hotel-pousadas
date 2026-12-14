import { Component, afterNextRender, signal } from '@angular/core';
import { RouterLink } from '@angular/router';

const CONSENT_KEY = 'ed_cookie_consent_v1';
const SPLASH_MS = 2700;

type ConsentCategoria = 'preferencias' | 'analiticos' | 'marketing';

interface ConsentState {
  v: number;
  preferencias: boolean;
  analiticos: boolean;
  marketing: boolean;
  ts: number;
}

@Component({
  selector: 'app-cookie-consent',
  imports: [RouterLink],
  template: `
    @if (visivel()) {
      <div class="fixed inset-x-0 bottom-0 z-[180] p-4 pb-[calc(1rem+env(safe-area-inset-bottom))] sm:inset-x-auto sm:bottom-5 sm:left-5 sm:max-w-[430px] sm:p-0 pointer-events-none">
        <section
          role="dialog"
          aria-modal="false"
          aria-labelledby="cookie-consent-titulo"
          class="pointer-events-auto cookie-in rounded-2xl bg-white p-5 sm:p-6 shadow-[0_16px_48px_rgba(3,43,56,0.22)] ring-1 ring-[#DCE6EA]"
        >
          <h2 id="cookie-consent-titulo" class="text-[17px] font-bold leading-snug text-[var(--color-ocean-deep)]">
            Quer melhorar sua experiência?
          </h2>
          <p class="mt-2 text-[13px] leading-relaxed text-[#536B73]">
            Usamos cookies e tecnologias semelhantes para personalizar conteúdo e melhorar sua estadia digital.
            Alguns são necessários para o site funcionar e não podem ser desativados. Ao aceitar, você concorda
            com a nossa
            <a routerLink="/privacidade" class="font-semibold text-[var(--color-ocean-deep)] underline underline-offset-2">Política de Cookies e Privacidade</a>.
          </p>

          @if (gerenciando()) {
            <ul class="mt-4 space-y-4 border-t border-[#EEF3F5] pt-4">
              <li class="flex items-start justify-between gap-4">
                <div>
                  <p class="text-[13px] font-semibold text-[var(--color-ocean-deep)]">Necessários</p>
                  <p class="mt-0.5 text-[12px] leading-snug text-[#536B73]">Sessão, segurança e funcionamento do site.</p>
                </div>
                <span class="mt-0.5 shrink-0 text-[10px] font-bold uppercase tracking-wider text-[#1F8A4C]">Sempre ativos</span>
              </li>
              <li class="flex items-start justify-between gap-4">
                <div>
                  <p class="text-[13px] font-semibold text-[var(--color-ocean-deep)]">Preferências</p>
                  <p class="mt-0.5 text-[12px] leading-snug text-[#536B73]">Lembram suas escolhas, como datas e acomodações vistas.</p>
                </div>
                <label class="relative mt-0.5 inline-flex shrink-0 cursor-pointer">
                  <input type="checkbox" class="peer sr-only" [checked]="estado().preferencias" (change)="definir('preferencias', $event)" />
                  <span class="block h-6 w-11 rounded-full bg-[#DCE6EA] transition-colors peer-checked:bg-[var(--color-ocean-deep)] after:absolute after:left-0.5 after:top-0.5 after:h-5 after:w-5 after:rounded-full after:bg-white after:shadow after:transition-transform peer-checked:after:translate-x-5"></span>
                  <span class="sr-only">Cookies de preferências</span>
                </label>
              </li>
              <li class="flex items-start justify-between gap-4">
                <div>
                  <p class="text-[13px] font-semibold text-[var(--color-ocean-deep)]">Analíticos</p>
                  <p class="mt-0.5 text-[12px] leading-snug text-[#536B73]">Medem o uso do site para melhorarmos a experiência.</p>
                </div>
                <label class="relative mt-0.5 inline-flex shrink-0 cursor-pointer">
                  <input type="checkbox" class="peer sr-only" [checked]="estado().analiticos" (change)="definir('analiticos', $event)" />
                  <span class="block h-6 w-11 rounded-full bg-[#DCE6EA] transition-colors peer-checked:bg-[var(--color-ocean-deep)] after:absolute after:left-0.5 after:top-0.5 after:h-5 after:w-5 after:rounded-full after:bg-white after:shadow after:transition-transform peer-checked:after:translate-x-5"></span>
                  <span class="sr-only">Cookies analíticos</span>
                </label>
              </li>
              <li class="flex items-start justify-between gap-4">
                <div>
                  <p class="text-[13px] font-semibold text-[var(--color-ocean-deep)]">Marketing</p>
                  <p class="mt-0.5 text-[12px] leading-snug text-[#536B73]">Ofertas e comunicação personalizada da pousada.</p>
                </div>
                <label class="relative mt-0.5 inline-flex shrink-0 cursor-pointer">
                  <input type="checkbox" class="peer sr-only" [checked]="estado().marketing" (change)="definir('marketing', $event)" />
                  <span class="block h-6 w-11 rounded-full bg-[#DCE6EA] transition-colors peer-checked:bg-[var(--color-ocean-deep)] after:absolute after:left-0.5 after:top-0.5 after:h-5 after:w-5 after:rounded-full after:bg-white after:shadow after:transition-transform peer-checked:after:translate-x-5"></span>
                  <span class="sr-only">Cookies de marketing</span>
                </label>
              </li>
            </ul>
          }

          <div class="mt-5 flex flex-col gap-2.5 sm:flex-row sm:items-center sm:gap-3">
            @if (gerenciando()) {
              <button
                type="button"
                (click)="salvarPreferencias()"
                class="w-full rounded-xl bg-[var(--color-ocean-deep)] px-5 py-3 text-[13px] font-bold text-white transition-colors hover:bg-[var(--color-ocean-dark)] sm:w-auto sm:flex-1"
              >
                Salvar preferências
              </button>
            } @else {
              <button
                type="button"
                (click)="aceitarTodos()"
                class="flex-1 rounded-xl bg-[var(--color-ocean-deep)] px-5 py-3 text-[13px] font-bold text-white transition-colors hover:bg-[var(--color-ocean-dark)]"
              >
                Aceitar todos
              </button>
              <button
                type="button"
                (click)="somenteNecessario()"
                class="flex-1 rounded-xl bg-[var(--color-ocean-deep)] px-5 py-3 text-[13px] font-bold text-white transition-colors hover:bg-[var(--color-ocean-dark)]"
              >
                Somente o necessário
              </button>
              <button
                type="button"
                (click)="gerenciando.set(true)"
                class="px-1 py-1 text-[13px] font-semibold text-[var(--color-ocean-deep)] underline underline-offset-4 transition-colors hover:text-[var(--color-ocean-dark)] sm:px-2"
              >
                Gerenciar preferências
              </button>
            }
          </div>
        </section>
      </div>
    }
  `
})
export class CookieConsentComponent {
  public readonly visivel = signal(false);
  public readonly gerenciando = signal(false);
  public readonly estado = signal({ preferencias: true, analiticos: true, marketing: false });

  public constructor() {
    afterNextRender(() => {
      try {
        if (localStorage.getItem(CONSENT_KEY)) return;
      } catch {
        return;
      }
      // Aparece depois da cortina do splash — não disputa a abertura.
      setTimeout(() => this.visivel.set(true), SPLASH_MS);
    });
  }

  public aceitarTodos(): void {
    this.gravar({ preferencias: true, analiticos: true, marketing: true });
  }

  public somenteNecessario(): void {
    this.gravar({ preferencias: false, analiticos: false, marketing: false });
  }

  public salvarPreferencias(): void {
    this.gravar(this.estado());
  }

  public definir(categoria: ConsentCategoria, evento: Event): void {
    const marcado = (evento.target as HTMLInputElement).checked;
    this.estado.update((e) => ({ ...e, [categoria]: marcado }));
  }

  private gravar(categorias: { preferencias: boolean; analiticos: boolean; marketing: boolean }): void {
    const estado: ConsentState = { v: 1, ...categorias, ts: Date.now() };
    try {
      localStorage.setItem(CONSENT_KEY, JSON.stringify(estado));
    } catch {
      /* modo privado — só fecha o aviso */
    }
    this.visivel.set(false);
  }
}
