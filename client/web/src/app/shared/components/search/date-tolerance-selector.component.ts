import { Component, computed, input, model } from '@angular/core';
import { ToleranceDays } from '../../../core/models/search.models';
import { TOLERANCIAS } from '../../../core/services/search-periods';

interface Opcao {
  valor: ToleranceDays;
  rotulo: string;
}

@Component({
  selector: 'app-tolerance-selector',
  template: `
    <fieldset>
      <legend class="sr-only">Margem de dias ao redor das datas</legend>
      <div class="flex flex-wrap gap-2" role="radiogroup" aria-label="Margem de dias ao redor das datas">
        @for (op of opcoes; track op.valor) {
          <button
            type="button"
            role="radio"
            [attr.aria-checked]="tolerance() === op.valor"
            class="px-4 py-1.5 rounded-lg text-sm transition-colors"
            [class]="tolerance() === op.valor
              ? 'border-2 border-[var(--color-ocean-deep)] bg-white text-[var(--color-ocean-deep)] font-semibold'
              : 'border border-[#DCE6EA] text-[var(--color-ocean-deep)] hover:border-[var(--color-ocean-deep)]'"
            (click)="tolerance.set(op.valor)"
          >{{ op.rotulo }}</button>
        }
      </div>
      @if (ajuda()) {
        <p class="mt-2 text-xs text-[#536B73]" aria-live="polite">{{ ajuda() }}</p>
      }
    </fieldset>
  `,
})
export class DateToleranceSelectorComponent {
  public readonly tolerance = model.required<ToleranceDays>();
  /** Noites do intervalo-base — alimenta a ajuda contextual. */
  public readonly noites = input<number | null>(null);

  public readonly opcoes: Opcao[] = TOLERANCIAS.map((v) => ({
    valor: v,
    rotulo: v === 0 ? 'Datas exatas' : `± ${v} ${v === 1 ? 'dia' : 'dias'}`,
  }));

  public readonly ajuda = computed<string | null>(() => {
    const t = this.tolerance();
    if (t === 0) return null;
    const n = this.noites();
    const trechoNoites = n ? `, mantendo ${n} ${n === 1 ? 'noite' : 'noites'}` : '';
    return `Buscaremos também entradas até ${t} ${t === 1 ? 'dia' : 'dias'} antes ou depois${trechoNoites}.`;
  });
}
