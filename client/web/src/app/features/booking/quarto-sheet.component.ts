import { Component, inject, signal } from '@angular/core';
import { MAT_BOTTOM_SHEET_DATA, MatBottomSheetRef } from '@angular/material/bottom-sheet';
import { MAT_DIALOG_DATA, MatDialogRef } from '@angular/material/dialog';
import { Accommodation } from '../../core/models/accommodation.model';
import { IconComponent } from '../../shared/components/icons/icon.component';

export interface QuartoSheetData {
  acc: Accommodation;
  /** Total da estadia em centavos — null cai no priceLabel ("a partir de"). */
  total: number | null;
  disponivel: boolean;
  selecionado: boolean;
}

type QuartoResult = 'escolher';

/** Detalhe do quarto — renderizado como MatBottomSheet no mobile
 *  (arrasta pra baixo pra fechar) ou MatDialog centralizado no desktop.
 *  Galeria com setas/miniaturas, CTA fixo no rodapé. */
@Component({
  selector: 'app-quarto-sheet',
  imports: [IconComponent],
  host: {
    '(keydown.arrowleft)': 'nav(-1)',
    '(keydown.arrowright)': 'nav(1)',
  },
  template: `
    <!-- alça de arraste (affordance do swipe-to-close — só no bottom sheet) -->
    @if (ehSheet) {
      <div class="flex justify-center pt-2 pb-1" aria-hidden="true">
        <span class="w-9 h-1 rounded-full bg-[#DCE6EA]"></span>
      </div>
    }

    <!-- galeria -->
    <div class="relative bg-[#032B38] aspect-[16/10] shrink-0 mx-3 rounded-xl overflow-hidden">
      @if (d.acc.images.length) {
        <img
          [src]="d.acc.images[fotoIdx()]"
          [alt]="d.acc.name + ' — foto ' + (fotoIdx() + 1)"
          class="w-full h-full object-cover"
        />
      }
      <button
        type="button"
        class="absolute top-3 left-3 w-9 h-9 rounded-full bg-white/95 text-[#054054] flex items-center justify-center shadow hover:bg-white cursor-pointer"
        aria-label="Fechar detalhes do quarto"
        (click)="fechar()"
      >
        <app-icon name="x" [size]="16"></app-icon>
      </button>
      @if (d.acc.images.length > 1) {
        <button
          type="button"
          class="absolute left-3 top-1/2 -translate-y-1/2 w-9 h-9 rounded-full bg-white/95 text-[#054054] flex items-center justify-center shadow hover:bg-white cursor-pointer"
          aria-label="Foto anterior"
          (click)="nav(-1)"
        >
          <app-icon name="chevron-left" [size]="16"></app-icon>
        </button>
        <button
          type="button"
          class="absolute right-3 top-1/2 -translate-y-1/2 w-9 h-9 rounded-full bg-white/95 text-[#054054] flex items-center justify-center shadow hover:bg-white cursor-pointer"
          aria-label="Próxima foto"
          (click)="nav(1)"
        >
          <app-icon name="chevron-right" [size]="16"></app-icon>
        </button>
        <span class="absolute bottom-3 right-3 px-2 py-0.5 rounded-full bg-[#032B38]/80 text-white text-[11px] font-medium tabular-nums">
          {{ fotoIdx() + 1 }} / {{ d.acc.images.length }}
        </span>
      }
    </div>

    @if (d.acc.images.length > 1) {
      <div class="flex gap-2 px-5 sm:px-7 pt-3 overflow-x-auto shrink-0">
        @for (img of d.acc.images; track img; let i = $index) {
          <button
            type="button"
            class="w-16 h-11 shrink-0 rounded-md overflow-hidden border transition-opacity cursor-pointer"
            [class]="i === fotoIdx() ? 'border-[#054054] opacity-100 ring-1 ring-[#054054]' : 'border-transparent opacity-60 hover:opacity-100'"
            [attr.aria-label]="'Ver foto ' + (i + 1)"
            (click)="fotoIdx.set(i)"
          >
            <img [src]="img" [alt]="d.acc.name + ' miniatura ' + (i + 1)" class="w-full h-full object-cover" />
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
        <div class="grid grid-cols-1 sm:grid-cols-2 gap-y-2 gap-x-6 mb-4">
          @for (am of d.acc.amenities; track am.id) {
            <span class="flex items-center gap-3 py-1.5 text-sm text-[#054054] border-b border-[#DCE6EA]">
              <span class="w-1.5 h-1.5 rounded-full bg-[#DDA554]"></span>
              {{ am.name }}
            </span>
          }
        </div>
      }
    </div>

    <!-- rodapé de ação -->
    <div class="sticky bottom-0 border-t border-[#DCE6EA] bg-white px-5 sm:px-7 py-4 flex items-center justify-between gap-4">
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
  private readonly bottomRef = inject<MatBottomSheetRef<QuartoSheetComponent, QuartoResult>>(
    MatBottomSheetRef,
    { optional: true },
  );
  private readonly dialogRef = inject<MatDialogRef<QuartoSheetComponent, QuartoResult>>(
    MatDialogRef,
    { optional: true },
  );
  protected readonly d =
    inject<QuartoSheetData>(MAT_BOTTOM_SHEET_DATA, { optional: true }) ??
    inject<QuartoSheetData>(MAT_DIALOG_DATA);
  /** true quando aberto como bottom sheet (mobile) — mostra a alça de arraste. */
  protected readonly ehSheet = this.bottomRef !== null;
  protected readonly fotoIdx = signal(0);

  protected fechar(): void {
    if (this.bottomRef) this.bottomRef.dismiss();
    else this.dialogRef?.close();
  }

  protected escolher(): void {
    if (this.bottomRef) this.bottomRef.dismiss('escolher');
    else this.dialogRef?.close('escolher');
  }

  protected nav(dir: 1 | -1): void {
    const n = this.d.acc.images.length;
    if (n < 2) return;
    this.fotoIdx.update((i) => (i + dir + n) % n);
  }

  protected brl(centavos: number): string {
    return (centavos / 100).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });
  }
}
