import { Component, computed, inject, signal } from '@angular/core';
import { MAT_BOTTOM_SHEET_DATA, MatBottomSheetRef } from '@angular/material/bottom-sheet';
import { Accommodation } from '../../core/models/accommodation.model';
import { IconComponent } from '../../shared/components/icons/icon.component';

export interface QuartoSheetData {
  acc: Accommodation;
  /** Total da estadia em centavos — null cai no priceLabel ("a partir de"). */
  total: number | null;
  disponivel: boolean;
  selecionado: boolean;
}

interface MidiaQuarto {
  tipo: 'imagem' | 'video';
  url: string;
}

/** Detalhe do quarto dentro de um MatBottomSheet — padrão Airbnb:
 *  centralizado no meio no desktop, arrasta pra baixo pra fechar,
 *  stage 100% largura + mini-galeria de fotos e vídeos + informações roláveis + CTA fixo. */
@Component({
  selector: 'app-quarto-sheet',
  imports: [IconComponent],
  host: {
    class: 'flex flex-col max-h-[88dvh] w-full',
    'data-lenis-prevent': '',
    '(keydown.arrowleft)': 'nav(-1)',
    '(keydown.arrowright)': 'nav(1)',
  },
  template: `
    <!-- alça de arraste (affordance do swipe-to-close) -->
    <div class="flex justify-center pt-2.5 pb-1.5 shrink-0" aria-hidden="true">
      <span class="w-9 h-1 rounded-full bg-[#DCE6EA]"></span>
    </div>

    <!-- corpo rolável: stage 100% + mini-galeria (fotos + vídeos) + descrição + comodidades -->
    <div
      class="qt-corpo flex-1 min-h-0 overflow-y-auto overscroll-contain"
      data-lenis-prevent
      tabindex="0"
    >
      <!-- stage principal — sempre preenche 100% da largura -->
      <div class="px-3 sm:px-4">
        <div class="relative w-full h-[34vh] sm:h-[42vh] bg-[#032B38] rounded-xl overflow-hidden">
          @if (midiaAtual(); as m) {
            @if (m.tipo === 'video') {
              <video
                [src]="m.url"
                [poster]="d.acc.coverImage"
                controls
                playsinline
                preload="metadata"
                class="w-full h-full object-cover bg-black"
              ></video>
            } @else {
              <img
                [src]="m.url"
                [alt]="d.acc.name + ' — mídia ' + (midiaIdx() + 1)"
                class="w-full h-full object-cover"
              />
            }
          }
          <button
            type="button"
            class="absolute top-3 left-3 w-9 h-9 p-0 leading-none rounded-full bg-white/95 text-[#054054] inline-flex items-center justify-center shadow hover:bg-white cursor-pointer z-10"
            aria-label="Fechar detalhes do quarto"
            (click)="fechar()"
          >
            <app-icon name="x" [size]="16"></app-icon>
          </button>
          @if (midias().length > 1) {
            <button
              type="button"
              class="absolute left-3 top-1/2 -translate-y-1/2 w-9 h-9 p-0 leading-none rounded-full bg-white/95 text-[#054054] inline-flex items-center justify-center shadow hover:bg-white cursor-pointer z-10"
              aria-label="Mídia anterior"
              (click)="nav(-1)"
            >
              <app-icon name="chevron-left" [size]="16"></app-icon>
            </button>
            <button
              type="button"
              class="absolute right-3 top-1/2 -translate-y-1/2 w-9 h-9 p-0 leading-none rounded-full bg-white/95 text-[#054054] inline-flex items-center justify-center shadow hover:bg-white cursor-pointer z-10"
              aria-label="Próxima mídia"
              (click)="nav(1)"
            >
              <app-icon name="chevron-right" [size]="16"></app-icon>
            </button>
          }
          <span class="absolute bottom-3 right-3 px-2.5 py-0.5 rounded-full bg-[#032B38]/80 text-white text-[11px] font-medium tabular-nums z-10">
            {{ midiaIdx() + 1 }} / {{ midias().length }}
          </span>
        </div>
      </div>

      <!-- mini-galeria de fotos e vídeos (sempre visível quando houver mídia) -->
      @if (midias().length) {
        <div
          class="flex items-center gap-2 px-3 sm:px-4 pt-3 overflow-x-auto"
          role="region"
          aria-label="Galeria de fotos e vídeos do quarto"
        >
          @for (item of midias(); track item.url + $index; let i = $index) {
            <button
              type="button"
              class="relative w-20 h-14 shrink-0 rounded-lg overflow-hidden border transition cursor-pointer bg-[#032B38]"
              [class]="i === midiaIdx() ? 'border-[#054054] opacity-100 ring-2 ring-[#054054]' : 'border-[#DCE6EA] opacity-65 hover:opacity-100'"
              [attr.aria-label]="(item.tipo === 'video' ? 'Ver vídeo ' : 'Ver foto ') + (i + 1)"
              [attr.aria-current]="i === midiaIdx() ? 'true' : null"
              (click)="midiaIdx.set(i)"
            >
              @if (item.tipo === 'video') {
                <video
                  [src]="item.url"
                  [poster]="d.acc.coverImage"
                  muted
                  preload="metadata"
                  class="w-full h-full object-cover pointer-events-none"
                ></video>
                <span
                  class="absolute inset-0 flex items-center justify-center bg-[#032B38]/45 text-white"
                  aria-hidden="true"
                >
                  <svg width="18" height="18" viewBox="0 0 24 24" fill="currentColor">
                    <path d="M8 5v14l11-7z" />
                  </svg>
                </span>
              } @else {
                <img
                  [src]="item.url"
                  [alt]="d.acc.name + ' miniatura ' + (i + 1)"
                  class="w-full h-full object-cover"
                />
              }
            </button>
          }
        </div>
      }

      <!-- informações -->
      <div class="p-5 sm:p-7">
        <div class="flex items-start justify-between gap-4 mb-1">
          <h3 class="font-serif text-2xl text-[#054054]">{{ d.acc.name }}</h3>
          @if (d.selecionado) {
            <span class="shrink-0 px-2.5 py-1 rounded-full bg-[#054054] text-white text-[10px] font-semibold flex items-center gap-1 mt-1">
              <app-icon name="check" [size]="11"></app-icon> Selecionado
            </span>
          }
        </div>
        <p class="type-caption text-[#536B73] mb-5">
          {{ d.acc.view }} · Até {{ d.acc.guests }} hóspedes · {{ d.acc.beds }} · {{ d.acc.bathrooms }}
          {{ d.acc.bathrooms === 1 ? 'banheiro' : 'banheiros' }}
          @if (d.acc.size) { · {{ d.acc.size }} m² }
        </p>

        @if (d.acc.description) {
          <p class="type-body text-sm text-[#054054]/85 leading-relaxed mb-6">{{ d.acc.description }}</p>
        }

        @if (d.acc.amenities.length) {
          <h4 class="font-serif text-base text-[#054054] mb-3">Comodidades</h4>
          <div class="grid grid-cols-1 sm:grid-cols-2 gap-y-2 gap-x-6 mb-2">
            @for (am of d.acc.amenities; track am.id) {
              <span class="flex items-center gap-3 py-1.5 text-sm text-[#054054] border-b border-[#DCE6EA]">
                <span class="w-1.5 h-1.5 rounded-full bg-[#DDA554]"></span>
                {{ am.name }}
              </span>
            }
          </div>
        }
      </div>
    </div>

    <!-- rodapé de ação (fixo embaixo) -->
    <div class="shrink-0 border-t border-[#DCE6EA] bg-white px-5 sm:px-7 py-4 flex items-center justify-between gap-4">
      <div class="text-sm">
        @if (d.total !== null) {
          <strong class="text-[#054054] font-semibold text-base">{{ brl(d.total) }}</strong>
          <span class="type-caption text-[#536B73] block">total da estadia</span>
        } @else {
          <strong class="text-[#054054] font-semibold text-base">{{ d.acc.priceLabel }}</strong>
          <span class="type-caption text-[#536B73] block">a partir de</span>
        }
      </div>
      @if (d.disponivel) {
        <button
          type="button"
          class="btn-primary px-6 py-2.5 text-sm cursor-pointer"
          (click)="escolher()"
        >
          {{ d.selecionado ? 'Continuar' : 'Escolher e continuar' }}
        </button>
      } @else {
        <span class="px-4 py-2.5 rounded-full bg-[#EEF3F5] text-[#536B73] text-sm font-medium">
          Indisponível nestas datas
        </span>
      }
    </div>
  `,
})
export class QuartoSheetComponent {
  private readonly ref = inject<MatBottomSheetRef<QuartoSheetComponent, 'escolher'>>(
    MatBottomSheetRef,
  );
  protected readonly d = inject<QuartoSheetData>(MAT_BOTTOM_SHEET_DATA);
  protected readonly midiaIdx = signal(0);

  /** Lista unificada de mídias do quarto: todas as fotos (ou coverImage) + vídeos do CMS. */
  protected readonly midias = computed<MidiaQuarto[]>(() => {
    const imgs = this.d.acc.images.length
      ? this.d.acc.images
      : this.d.acc.coverImage
        ? [this.d.acc.coverImage]
        : [];
    const vids = this.d.acc.videos ?? [];
    return [
      ...imgs.map((url): MidiaQuarto => ({ tipo: 'imagem', url })),
      ...vids.map((url): MidiaQuarto => ({ tipo: 'video', url })),
    ];
  });

  protected readonly midiaAtual = computed<MidiaQuarto | null>(
    () => this.midias()[this.midiaIdx()] ?? null,
  );

  protected fechar(): void {
    this.ref.dismiss();
  }

  protected escolher(): void {
    this.ref.dismiss('escolher');
  }

  protected nav(dir: 1 | -1): void {
    const n = this.midias().length;
    if (n < 2) return;
    this.midiaIdx.update((i) => (i + dir + n) % n);
  }

  protected brl(centavos: number): string {
    return (centavos / 100).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });
  }
}
