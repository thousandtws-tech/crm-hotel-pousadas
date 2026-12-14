import { Component, afterNextRender, ElementRef, inject, DestroyRef, OnInit, signal, computed, effect } from '@angular/core';
import { ActivatedRoute, Router, RouterLink } from '@angular/router';
import { FormsModule } from '@angular/forms';
import { MatDatepickerModule } from '@angular/material/datepicker';
import { MatSelectModule } from '@angular/material/select';
import { MatButtonModule } from '@angular/material/button';
import { AccommodationService } from '../../core/services/accommodation.service';
import { Accommodation } from '../../core/models/accommodation.model';
import { BookingService } from '../../core/services/booking.service';
import { SeoService } from '../../core/services/seo.service';
import { IconComponent } from '../../shared/components/icons/icon.component';
import { LightboxComponent } from '../../shared/components/lightbox/lightbox.component';
import { GalleryItem } from '../../core/models/gallery-item.model';
import { HOTEL_CONFIG } from '../../core/config/hotel-config';
import { MotionService } from '../../core/services/motion.service';

@Component({
  selector: 'app-accommodation-detail',
  imports: [RouterLink, FormsModule, MatDatepickerModule, MatSelectModule, MatButtonModule, IconComponent, LightboxComponent],
  template: `
    @if (accommodation(); as acc) {
      <!-- Room Hero Section -->
      <section class="detail-hero relative pt-28 pb-12 sm:pt-32 sm:pb-14 lg:pt-36 lg:pb-16 bg-[var(--color-ocean-dark)] text-white overflow-hidden">
        <div class="absolute inset-0 z-0">
          <img
            [src]="activeHeroImage()"
            [alt]="acc.name + ' (imagem ilustrativa)'"
            class="detail-hero-img w-full h-full object-cover object-center filter brightness-[0.6] transition duration-700"
          />
          <div class="absolute inset-0 bg-gradient-to-t from-[var(--color-ocean-dark)] via-[var(--color-ocean-dark)]/45 to-transparent"></div>
        </div>

        <div class="detail-hero-content relative z-10 container-editorial flex flex-col items-start">
          <a
            routerLink="/acomodacoes"
            class="inline-flex items-center gap-2 text-xs text-white/70 hover:text-white mb-4 transition-colors"
          >
            <app-icon name="chevron-left" [size]="14"></app-icon>
            <span>Todas as acomodações</span>
          </a>

          <h1 class="type-hero mb-3">
            {{ acc.name }}
          </h1>

          <p class="font-serif text-lg sm:text-xl text-white/85 max-w-2xl">
            "{{ acc.subtitle }}"
          </p>
        </div>
      </section>

      <!-- Main Content and Booking Section -->
      <section class="py-12 sm:py-16 lg:py-20 bg-white">
        <div class="container-editorial">
          <div class="grid grid-cols-1 lg:grid-cols-12 gap-8 lg:gap-12 items-start">
            
            <!-- Left Column: Details & Gallery (Col 1-8) -->
            <div class="lg:col-span-8 flex flex-col">
              
              <!-- Quick Key Specs -->
              <div class="grid grid-cols-1 sm:grid-cols-3 gap-4 sm:gap-6 py-4 sm:py-5 border-y border-[#DCE6EA] mb-8 sm:mb-10">
                <div>
                  <span class="type-caption block text-[#536B73] mb-1">Capacidade</span>
                  <span class="text-sm font-medium text-[var(--color-ocean-deep)]">Até {{ acc.guests }} hóspedes</span>
                </div>
                <div>
                  <span class="type-caption block text-[#536B73] mb-1">Configuração</span>
                  <span class="text-sm font-medium text-[var(--color-ocean-deep)]">{{ acc.beds }}</span>
                </div>
                <div>
                  <span class="type-caption block text-[#536B73] mb-1">Característica</span>
                  <span class="text-sm font-medium text-[var(--color-ocean-deep)]">{{ acc.view }}</span>
                </div>
              </div>

              <!-- Interactive Photo Gallery -->
              <div class="mb-8 sm:mb-10">
                <span class="type-eyebrow text-[#8A5A1E] block mb-3">Imagens de Referência</span>
                
                <!-- Main Featured Photo -->
                <div class="editorial-image-container aspect-[16/10] mb-3 shadow-sm">
                  <button
                    type="button"
                    class="block w-full h-full cursor-zoom-in group"
                    title="Clique para ampliar"
                    [attr.aria-label]="'Ampliar foto de ' + acc.name"
                    (click)="openLightbox(acc.images.indexOf(activeHeroImage()))"
                  >
                    <img
                      [src]="activeHeroImage()"
                      [alt]="acc.name + ' (imagem ilustrativa)'"
                      class="w-full h-full object-cover transition-transform duration-500"
                    />
                  </button>
                </div>

                <!-- Thumbnails -->
                <div class="grid grid-cols-4 gap-3">
                  @for (img of acc.images; track img; let idx = $index) {
                    <button
                      type="button"
                      (click)="activeHeroImage.set(img)"
                      class="relative aspect-[16/10] overflow-hidden border transition duration-200 focus:outline-none cursor-pointer"
                      [class]="activeHeroImage() === img ? 'border-[var(--color-ocean-deep)] opacity-100 ring-1 ring-[var(--color-ocean-deep)]' : 'border-[#DCE6EA] opacity-60 hover:opacity-100'"
                      [attr.aria-label]="'Ver foto ' + (idx + 1)"
                    >
                      <img [src]="img" [alt]="acc.name + ' miniatura ' + (idx + 1)" class="w-full h-full object-cover" />
                    </button>
                  }
                </div>

                <!-- Videos (publicados via CMS) -->
                @if (acc.videos?.length) {
                  <div class="mt-4 space-y-3">
                    @for (vid of acc.videos; track vid) {
                      <div class="editorial-image-container aspect-video shadow-sm">
                        <video
                          [src]="vid"
                          controls
                          playsinline
                          class="w-full h-full object-cover"
                        ></video>
                      </div>
                    }
                  </div>
                }
              </div>

              <!-- Editorial Narrative Description -->
              <div class="mb-8 sm:mb-10 pb-8 sm:pb-10 border-b border-[#DCE6EA]">
                <h2 class="font-serif text-2xl sm:text-3xl text-[var(--color-ocean-deep)] mb-4">Sobre a acomodação</h2>
                <div class="space-y-4 type-body text-base">
                  <p>{{ acc.description }}</p>
                </div>

                @if (acc.editorialQuote) {
                  <blockquote class="pl-6 border-l-2 border-[var(--color-gold)] font-serif text-lg text-[var(--color-ocean-deep)] my-6">
                    “{{ acc.editorialQuote }}”
                  </blockquote>
                }
              </div>

              <!-- Amenities List -->
              <div class="mb-8 sm:mb-10">
                <h2 class="font-serif text-2xl sm:text-3xl text-[var(--color-ocean-deep)] mb-4">Comodidades da Categoria</h2>
                <div class="grid grid-cols-1 sm:grid-cols-2 gap-y-3 gap-x-8 text-sm text-[var(--color-ocean-deep)]">
                  @for (amenity of acc.amenities; track amenity.id) {
                    <div class="flex items-center gap-3 py-2 border-b border-[#DCE6EA]">
                      <span class="w-1.5 h-1.5 rounded-full bg-[var(--color-gold)]"></span>
                      <span class="font-normal">{{ amenity.name }}</span>
                    </div>
                  }
                </div>
              </div>

            </div>

            <!-- Right Column: Sticky Booking Widget (Col 9-12) -->
            <aside class="lg:col-span-4 sticky top-24 z-20" aria-label="Consulta de Disponibilidade da Acomodação">
              <div class="bg-white p-5 sm:p-7 border border-[#DCE6EA] shadow-raised">
                
                <div class="flex items-baseline justify-between mb-5 pb-5 border-b border-[#DCE6EA]">
                  <div>
                    <span class="type-caption block text-[#536B73]">Tarifas para o período</span>
                    <span class="font-serif text-2xl text-[var(--color-ocean-deep)] font-bold">
                      {{ acc.priceLabel }}
                    </span>
                  </div>
                </div>

                <!-- Form Fields — caixa unificada estilo Airbnb (Material oficial) -->
                <form (submit)="onBookSuite()" class="book-widget mb-5">
                  <div class="rounded-xl border border-[#DCE6EA] bg-white overflow-hidden mb-2">
                    <div class="grid grid-cols-2">
                      <div class="px-3.5 py-2.5 border-r border-[#DCE6EA] cursor-pointer" (click)="ciPicker.open()">
                        <span class="block text-[10px] font-semibold uppercase tracking-[0.08em] text-[var(--color-ocean-deep)]">Check-in</span>
                        <input
                          class="w-full text-sm text-[var(--color-ocean-dark)] placeholder-[#8A9AA1] bg-transparent outline-none cursor-pointer"
                          [matDatepicker]="ciPicker"
                          [min]="minDate"
                          [ngModel]="checkInDate()"
                          (ngModelChange)="onCheckInDate($event)"
                          (focus)="ciPicker.open()"
                          name="checkIn"
                          placeholder="dd/mm/aaaa"
                          autocomplete="off"
                          aria-label="Data de check-in"
                        />
                        <mat-datepicker #ciPicker panelClass="booking-datepicker-panel"></mat-datepicker>
                      </div>
                      <div class="px-3.5 py-2.5 cursor-pointer" (click)="coPicker.open()">
                        <span class="block text-[10px] font-semibold uppercase tracking-[0.08em] text-[var(--color-ocean-deep)]">Check-out</span>
                        <input
                          class="w-full text-sm text-[var(--color-ocean-dark)] placeholder-[#8A9AA1] bg-transparent outline-none cursor-pointer"
                          [matDatepicker]="coPicker"
                          [min]="minCheckOutDate()"
                          [ngModel]="checkOutDate()"
                          (ngModelChange)="checkOutDate.set($event)"
                          (focus)="coPicker.open()"
                          name="checkOut"
                          placeholder="dd/mm/aaaa"
                          autocomplete="off"
                          aria-label="Data de check-out"
                        />
                        <mat-datepicker #coPicker panelClass="booking-datepicker-panel"></mat-datepicker>
                      </div>
                    </div>
                    <div class="px-3.5 py-2.5 border-t border-[#DCE6EA]">
                      <span class="block text-[10px] font-semibold uppercase tracking-[0.08em] text-[var(--color-ocean-deep)]">Hóspedes</span>
                      <mat-select
                        [(ngModel)]="guests"
                        name="guests"
                        class="w-full text-sm"
                        aria-label="Número de hóspedes"
                      >
                        @for (n of guestOptions(); track n) {
                          <mat-option [value]="n">{{ n }} {{ n === 1 ? 'hóspede' : 'hóspedes' }}</mat-option>
                        }
                      </mat-select>
                    </div>
                  </div>

                  <p class="text-[11px] text-[#536B73] mb-4 px-1">Entrada a partir das {{ hotelConfig.checkInLabel }} · Saída até as {{ hotelConfig.checkOutLabel }}</p>

                  <!-- Summary Calc -->
                  <div class="py-3 border-y border-[#DCE6EA] flex justify-between items-center text-xs text-[#536B73] mb-4">
                    <span>Período selecionado</span>
                    <span class="font-serif text-base text-[var(--color-ocean-deep)] font-bold">
                      @if (datesValid()) {
                        {{ nights() }} {{ nights() === 1 ? 'diária' : 'diárias' }}
                      } @else {
                        Informe as datas
                      }
                    </span>
                  </div>

                  @if (dateError()) {
                    <p class="p-3 bg-[#FFF8F6] border border-[#C65D47] text-xs text-[#9E3B26] mb-4" role="alert">
                      {{ dateError() }}
                    </p>
                  }

                  <button
                    mat-flat-button
                    type="submit"
                    [disabled]="!datesValid()"
                    class="book-submit w-full cursor-pointer disabled:opacity-60 disabled:cursor-not-allowed"
                  >
                    Reservar
                  </button>
                  <p class="text-center text-[11px] text-[#536B73] mt-2.5">
                    Nenhuma cobrança agora — o valor exato é calculado na próxima etapa.
                  </p>
                </form>

                <!-- Direct Phone Alternative -->
                <div class="text-center pt-2">
                  <a
                    [href]="'tel:' + hotelConfig.phoneHref"
                    class="btn-secondary w-full"
                  >
                    <span>Ligar: {{ hotelConfig.phone }}</span>
                  </a>
                </div>

              </div>
            </aside>

          </div>
        </div>
      </section>
    } @else if (accommodationService.loading()) {
      <section class="py-44 text-center bg-white" aria-busy="true" aria-label="Carregando acomodação">
        <div class="max-w-md mx-auto px-6 space-y-4">
          <div class="h-8 w-2/3 mx-auto bg-[#EEF3F5] animate-pulse rounded"></div>
          <div class="h-4 w-full bg-[#EEF3F5] animate-pulse rounded"></div>
        </div>
      </section>
    } @else {
      <!-- Fallback when accommodation is not found -->
      <section class="py-44 text-center bg-white">
        <div class="max-w-md mx-auto px-6">
          <h1 class="font-serif text-3xl text-[var(--color-ocean-deep)] mb-4">Acomodação não encontrada</h1>
          <p class="type-body mb-8">A categoria solicitada não foi localizada. Consulte todas as opções de acomodações disponíveis na pousada.</p>
          <a routerLink="/acomodacoes" class="btn-primary">
            Conheça nossas acomodações
          </a>
        </div>
      </section>
    }

    <!-- Lightbox: preview em tela cheia das fotos do quarto -->
    @if (lightboxItem(); as item) {
      <app-lightbox
        [item]="item"
        [hasPrev]="lightboxIdx() > 0"
        [hasNext]="lightboxIdx() < ((accommodation()?.images.length ?? 1) - 1)"
        (onClose)="closeLightbox()"
        (onPrev)="prevImage()"
        (onNext)="nextImage()"
      ></app-lightbox>
    }
  `
})
export class AccommodationDetailComponent implements OnInit {
  public readonly hotelConfig = HOTEL_CONFIG;
  private readonly route = inject(ActivatedRoute);
  private readonly router = inject(Router);
  private readonly accommodationService = inject(AccommodationService);
  private readonly bookingService = inject(BookingService);
  private readonly seoService = inject(SeoService);
  private readonly el = inject(ElementRef);
  private readonly destroyRef = inject(DestroyRef);
  private readonly motion = inject(MotionService);

  constructor() {
    afterNextRender(() => {
      this.initAnimations();
    });

    // Quando o item resolve (fetch inicial ou troca de slug), prepara hero+SEO.
    let seoSlug: string | null = null;
    effect(() => {
      const item = this.accommodation();
      if (item && item.slug !== seoSlug) {
        seoSlug = item.slug;
        this.activeHeroImage.set(item.coverImage);
        this.seoService.updateSeo({
          title: `${item.name} | Pousada Espírito do Mar, Cabo Frio`,
          description: `${item.shortDescription} Hospedagem no bairro Peró, em Cabo Frio. Consulte a disponibilidade.`,
          image: item.coverImage,
          url: `${HOTEL_CONFIG.siteUrl}/acomodacoes/${item.slug}`
        });
      }
    });
  }

  private initAnimations(): void {
    const root = this.el.nativeElement as HTMLElement;
    this.motion.createScope(root, () => {
      const heroContent = root.querySelector<HTMLElement>('.detail-hero-content');
      const heroImg = root.querySelector<HTMLElement>('.detail-hero-img');

      if (heroImg) {
        this.motion.animateScrollReveal(heroImg, { y: 0, duration: 1.2 });
      }

      if (heroContent) {
        this.motion.animateScrollReveal(heroContent, { y: 28, duration: 0.85 });
      }
    }, this.destroyRef);
  }

  private readonly slug = signal<string | null>(null);
  // Derivado do estado do serviço: deltas do CMS (SSE) atualizam a página
  // sem recarregar — getBySlug reavalia a cada refetch.
  public readonly accommodation = computed<Accommodation | undefined>(() => {
    const s = this.slug();
    return s ? this.accommodationService.getBySlug(s) : undefined;
  });
  public readonly activeHeroImage = signal<string>('');

  public readonly lightboxIdx = signal<number>(-1);
  public readonly lightboxItem = computed<GalleryItem | null>(() => {
    const acc = this.accommodation();
    const i = this.lightboxIdx();
    if (!acc || i < 0 || i >= acc.images.length) return null;
    return {
      id: `${acc.slug}-${i}`,
      title: acc.name,
      category: 'suites',
      categoryLabel: 'Galeria da acomodação',
      imageUrl: acc.images[i],
      caption: acc.subtitle,
      aspectRatio: 'landscape'
    };
  });

  public readonly checkInDate = signal<Date | null>(this.isoToDate(this.bookingService.filter().checkIn));
  public readonly checkOutDate = signal<Date | null>(this.isoToDate(this.bookingService.filter().checkOut));
  public readonly guests = signal<number>(this.bookingService.filter().guests);

  public readonly minDate = (() => {
    const d = new Date();
    d.setHours(0, 0, 0, 0);
    return d;
  })();

  public readonly minCheckOutDate = computed(() => {
    const base = this.checkInDate() ?? this.minDate;
    const d = new Date(base);
    d.setDate(d.getDate() + 1);
    return d;
  });

  public readonly guestOptions = computed(() => {
    const cap = this.accommodation()?.guests ?? 2;
    return Array.from({ length: cap }, (_, i) => i + 1);
  });

  public readonly datesValid = computed(() => {
    const ci = this.checkInDate();
    const co = this.checkOutDate();
    if (!ci || !co) return false;
    const start = this.startOfDay(ci).getTime();
    const end = this.startOfDay(co).getTime();
    return start >= this.minDate.getTime() && end > start;
  });

  public readonly dateError = computed(() => {
    const ci = this.checkInDate();
    const co = this.checkOutDate();
    if (!ci || !co) return 'Informe as datas de check-in e check-out.';
    const start = this.startOfDay(ci).getTime();
    const end = this.startOfDay(co).getTime();
    if (start < this.minDate.getTime()) return 'O check-in não pode ser anterior a hoje.';
    if (end <= start) return 'O check-out deve ser posterior ao check-in.';
    return '';
  });

  public readonly nights = computed(() => {
    if (!this.datesValid()) return 0;
    const start = this.startOfDay(this.checkInDate()!).getTime();
    const end = this.startOfDay(this.checkOutDate()!).getTime();
    return Math.ceil((end - start) / (1000 * 60 * 60 * 24));
  });

  /** Check-in novo que invalida o check-out avança o check-out para +1 dia. */
  public onCheckInDate(value: Date | null): void {
    this.checkInDate.set(value);
    if (!value) return;
    const co = this.checkOutDate();
    if (!co || this.startOfDay(co).getTime() <= this.startOfDay(value).getTime()) {
      const next = new Date(value);
      next.setDate(next.getDate() + 1);
      this.checkOutDate.set(next);
    }
  }

  private startOfDay(d: Date): Date {
    const out = new Date(d);
    out.setHours(0, 0, 0, 0);
    return out;
  }

  private isoToDate(iso: string | undefined | null): Date | null {
    if (!iso) return null;
    const d = new Date(`${iso}T00:00:00`);
    return Number.isNaN(d.getTime()) ? null : d;
  }

  private toIsoDate(d: Date): string {
    const y = d.getFullYear();
    const m = String(d.getMonth() + 1).padStart(2, '0');
    const day = String(d.getDate()).padStart(2, '0');
    return `${y}-${m}-${day}`;
  }

  public ngOnInit(): void {
    this.route.paramMap.subscribe((params) => {
      this.slug.set(params.get('slug'));
    });
  }

  public openLightbox(index: number): void {
    const acc = this.accommodation();
    if (!acc || index < 0 || index >= acc.images.length) return;
    this.lightboxIdx.set(index);
  }

  public closeLightbox(): void {
    this.lightboxIdx.set(-1);
  }

  public prevImage(): void {
    this.lightboxIdx.update((i) => (i > 0 ? i - 1 : i));
  }

  public nextImage(): void {
    const n = this.accommodation()?.images.length ?? 0;
    this.lightboxIdx.update((i) => (i >= 0 && i < n - 1 ? i + 1 : i));
  }

  public onBookSuite(): void {
    const acc = this.accommodation();
    if (!acc || !this.datesValid()) return;

    const checkInIso = this.toIsoDate(this.checkInDate()!);
    const checkOutIso = this.toIsoDate(this.checkOutDate()!);

    this.bookingService.updateFilter({
      checkIn: checkInIso,
      checkOut: checkOutIso,
      guests: Number(this.guests()),
      accommodationSlug: acc.slug
    });

    this.router.navigate(['/reservar'], {
      queryParams: {
        suite: acc.slug,
        checkIn: checkInIso,
        checkOut: checkOutIso,
        guests: this.guests()
      }
    });
  }
}

