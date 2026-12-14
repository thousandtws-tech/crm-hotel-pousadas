import { Component, afterNextRender, ElementRef, inject, DestroyRef, OnInit } from '@angular/core';
import { RouterLink } from '@angular/router';
import { AccommodationService } from '../../core/services/accommodation.service';
import { SeoService } from '../../core/services/seo.service';
import { HOTEL_CONFIG } from '../../core/config/hotel-config';
import { IconComponent } from '../../shared/components/icons/icon.component';
import { CardSlideshowComponent } from '../../shared/components/card-slideshow/card-slideshow.component';
import { MotionService } from '../../core/services/motion.service';

@Component({
  selector: 'app-accommodations-list',
  imports: [RouterLink, IconComponent, CardSlideshowComponent],
  template: `
    <!-- Header Hero -->
    <header class="suites-page-header relative pt-28 pb-12 sm:pt-32 sm:pb-14 lg:pt-36 lg:pb-16 bg-[var(--color-ocean-dark)] text-white overflow-hidden">
      <div class="absolute inset-0 z-0">
        <img
          src="https://images.unsplash.com/photo-1566665797739-1674de7a421a?auto=format&fit=crop&w=2200&q=85"
          alt="Acomodações da Pousada Espírito do Mar em Cabo Frio (imagem ilustrativa)"
          class="w-full h-full object-cover object-center filter brightness-[0.55]"
        />
        <div class="absolute inset-0 bg-gradient-to-t from-[var(--color-ocean-dark)] via-[var(--color-ocean-dark)]/50 to-transparent"></div>
      </div>

      <div class="relative z-10 container-editorial text-center flex flex-col items-center">
        <h1 class="font-serif text-4xl sm:text-6xl text-white font-bold mb-3 sm:mb-4 leading-tight">
          Nossas Acomodações
        </h1>
        <p class="text-sm sm:text-base text-white/80 font-light max-w-xl leading-relaxed">
          Quartos equipados com ar-condicionado, TV e banheiro privativo, com opções para casais, pequenas famílias e grupos no bairro Peró.
        </p>
      </div>
    </header>

    <!-- Accommodations List -->
    <section class="py-14 sm:py-18 lg:py-20 bg-white" aria-labelledby="suites-list-title">
      <div class="container-editorial">
        <h2 id="suites-list-title" class="sr-only">Lista de Acomodações</h2>

        @if (accommodationService.loading()) {
          <div class="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-5 gap-4 sm:gap-5" aria-busy="true" aria-label="Carregando acomodações">
            @for (ph of [1, 2, 3, 4, 5]; track ph) {
              <div class="bg-white border border-[#DCE6EA] rounded-xl overflow-hidden">
                <div class="aspect-[4/3] bg-[#EEF3F5] animate-pulse"></div>
                <div class="p-5 sm:p-6 space-y-3">
                  <div class="h-2.5 w-1/3 bg-[#EEF3F5] animate-pulse rounded"></div>
                  <div class="h-5 w-2/3 bg-[#EEF3F5] animate-pulse rounded"></div>
                  <div class="h-3 w-full bg-[#EEF3F5] animate-pulse rounded"></div>
                </div>
              </div>
            }
          </div>
        } @else if (accommodationService.accommodations().length === 0) {
          <div class="max-w-md mx-auto text-center py-10">
            <span class="w-12 h-12 rounded-full bg-[var(--color-ocean-tint)] text-[var(--color-ocean-deep)] flex items-center justify-center mx-auto mb-5">
              <app-icon name="bed" [size]="20"></app-icon>
            </span>
            <h2 class="font-serif text-2xl text-[var(--color-ocean-deep)] mb-3">Catálogo em atualização</h2>
            <p class="type-body text-sm text-[#536B73] mb-6">
              As categorias de acomodação estão sendo atualizadas no momento. Consulte a disponibilidade diretamente com a recepção.
            </p>
            <a [href]="'tel:' + hotelConfig.phoneHref" class="btn-primary">
              <span>Ligar: {{ hotelConfig.phone }}</span>
            </a>
          </div>
        } @else {
        <div class="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-5 gap-4 sm:gap-5">
          @for (acc of accommodationService.accommodations(); track acc.id) {
            <article class="suite-article group flex flex-col bg-white border border-[#DCE6EA] rounded-xl overflow-hidden shadow-raised hover:shadow-[0_16px_44px_rgba(5,64,84,0.12)] transition-shadow">

              <!-- Photo + capacity badge -->
              <a [routerLink]="['/acomodacoes', acc.slug]" class="block editorial-image-container aspect-[4/3] relative">
                @if (acc.coverImage) {
                  <app-card-slideshow
                    [images]="acc.images"
                    [alt]="acc.name + ' (imagem ilustrativa)'"
                    class="block w-full h-full"
                  />
                } @else {
                  <div class="w-full h-full bg-[#EEF3F5] flex items-center justify-center text-[var(--color-ocean-deep)]/30">
                    <app-icon name="bed" [size]="30"></app-icon>
                  </div>
                }
                <span class="absolute top-3 right-3 z-10 inline-flex items-center gap-1.5 bg-[var(--color-ocean-dark)]/85 backdrop-blur-sm text-white text-[11px] font-medium px-2.5 py-1 rounded-lg">
                  <app-icon name="users" [size]="11" class="text-white"></app-icon>
                  Até {{ acc.guests }} hóspedes
                </span>
              </a>

              <!-- Card body -->
              <div class="flex flex-col flex-1 p-4 xl:p-3.5">
                <span class="type-eyebrow text-[#8A5A1E] block mb-1 truncate">
                  {{ acc.view || 'Acomodação' }}
                </span>

                <h3 class="font-serif text-lg xl:text-base text-[var(--color-ocean-deep)] group-hover:text-[#8A5A1E] transition-colors mb-1.5 leading-snug truncate">
                  <a [routerLink]="['/acomodacoes', acc.slug]">
                    {{ acc.name }}
                  </a>
                </h3>

                <p class="type-body text-xs sm:text-sm line-clamp-2 mb-4 text-[#536B73] xl:hidden">
                  {{ acc.shortDescription || acc.subtitle }}
                </p>

                <!-- Meta row -->
                <div class="flex flex-wrap items-center gap-x-4 gap-y-1.5 text-xs text-[#536B73] mb-5 pb-5 border-b border-[#DCE6EA] xl:hidden">
                  <span class="inline-flex items-center gap-1.5">
                    <app-icon name="users" [size]="13" class="text-[var(--color-ocean-deep)]"></app-icon>
                    {{ acc.beds }}
                  </span>
                  <span class="inline-flex items-center gap-1.5">
                    <app-icon name="wind" [size]="13" class="text-[var(--color-ocean-deep)]"></app-icon>
                    Ar-condicionado
                  </span>
                  <span class="inline-flex items-center gap-1.5">
                    <app-icon name="bath" [size]="13" class="text-[var(--color-ocean-deep)]"></app-icon>
                    Banheiro privativo
                  </span>
                </div>

                <!-- Price + CTA -->
                <div class="flex items-center justify-between gap-3 mt-auto pt-2 xl:flex-col xl:items-stretch xl:gap-2">
                  <div class="flex flex-col min-w-0">
                    <span class="type-caption text-[#536B73] text-[11px]">Tarifa</span>
                    <span class="font-serif text-lg xl:text-base text-[var(--color-ocean-deep)] leading-tight truncate">
                      {{ acc.priceLabel }}
                    </span>
                  </div>
                  <a
                    [routerLink]="['/acomodacoes', acc.slug]"
                    class="btn-secondary !px-3 !py-2 text-[11px] shrink-0 xl:w-full xl:justify-center"
                  >
                    <span>Ver detalhes</span>
                    <app-icon name="arrow-right" [size]="11"></app-icon>
                  </a>
                </div>
              </div>

            </article>
          }
        </div>
        }

      </div>
    </section>
  `
})
export class AccommodationsListComponent implements OnInit {
  public readonly hotelConfig = HOTEL_CONFIG;
  public readonly accommodationService = inject(AccommodationService);
  private readonly seoService = inject(SeoService);
  private readonly el = inject(ElementRef);
  private readonly destroyRef = inject(DestroyRef);
  private readonly motion = inject(MotionService);

  constructor() {
    afterNextRender(() => {
      this.initAnimations();
    });
  }

  public ngOnInit(): void {
    this.seoService.updateSeo({
      title: 'Acomodações | Pousada Espírito do Mar no Peró, Cabo Frio',
      description: 'Conheça as acomodações da Pousada Espírito do Mar, no Peró, Cabo Frio: quartos duplos, triplos (incluindo unidades com varanda) e quádruplos com ar-condicionado e TV.',
      url: `${HOTEL_CONFIG.siteUrl}/acomodacoes`
    });
  }

  private initAnimations(): void {
    const root = this.el.nativeElement as HTMLElement;
    this.motion.createScope(root, () => {
      const header = root.querySelector<HTMLElement>('.suites-page-header');
      const articles = root.querySelectorAll<HTMLElement>('.suite-article');

      if (header) {
        this.motion.animateScrollReveal(header, { y: 28, duration: 0.85 });
      }

      articles.forEach((art) => {
        this.motion.animateScrollReveal(art, { y: 32, duration: 0.9, trigger: art });
      });
    }, this.destroyRef);
  }
}
