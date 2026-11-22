// Campo de data dd/mm/aaaa com calendário Material — NgRx SignalStore.
// Digitação com máscara; ícone abre o popup. Integra com reactive forms
// (CVA — o componente delega os 4 métodos) e aceita uso simples via
// [value]/(alterar). Valor: ISO "yyyy-mm-dd" ou null.
import { Injectable, computed, effect } from '@angular/core';
import { FormControl } from '@angular/forms';
import { MatDateFormats, NativeDateAdapter } from '@angular/material/core';
import type { InputSignal, OutputEmitterRef } from '@angular/core';
import { patchState, signalStore, withMethods, withProps, withState } from '@ngrx/signals';

const pad = (n: number): string => (n < 10 ? `0${n}` : `${n}`);

/** ISO "yyyy-mm-dd" → Date local (sem fuso: evita o dia "voltar" um). */
function isoParaDate(iso: string | null | undefined): Date | null {
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(iso ?? '');
  return m ? new Date(+m[1], +m[2] - 1, +m[3]) : null;
}

function dateParaIso(d: Date | null): string | null {
  return d ? `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}` : null;
}

/** Adapter nativo com parse/format brasileiro dd/mm/aaaa. */
@Injectable()
export class BrDateAdapter extends NativeDateAdapter {
  override parse(value: unknown): Date | null {
    if (value instanceof Date) return value;
    const d = String(value ?? '').replace(/\D/g, '');
    if (d.length !== 8) return null;
    const day = +d.slice(0, 2);
    const month = +d.slice(2, 4);
    const year = +d.slice(4);
    const dt = new Date(year, month - 1, day);
    return dt.getFullYear() === year && dt.getMonth() === month - 1 && dt.getDate() === day
      ? dt
      : this.invalid();
  }

  override format(date: Date, displayFormat: object): string {
    if ((displayFormat as { br?: boolean }).br) {
      return `${pad(date.getDate())}/${pad(date.getMonth() + 1)}/${date.getFullYear()}`;
    }
    return super.format(date, displayFormat);
  }

  override getFirstDayOfWeek(): number {
    return 0;
  }
}

export const BR_FORMATS: MatDateFormats = {
  parse: { dateInput: { br: true } },
  display: {
    dateInput: { br: true },
    monthYearLabel: { year: 'numeric', month: 'short' },
    dateA11yLabel: { year: 'numeric', month: 'long', day: 'numeric' },
    monthYearA11yLabel: { year: 'numeric', month: 'long' },
  },
};

export interface DateInputRefs {
  value: InputSignal<string | null>;
  min: InputSignal<string | null>;
  max: InputSignal<string | null>;
  alterar: OutputEmitterRef<string>;
}

export const DateInputStore = signalStore(
  withState<{ desabilitado: boolean }>({ desabilitado: false }),

  withProps(() => ({
    ctrl: new FormControl<Date | null>(null),
    minDate: computed(() => null as Date | null),
    maxDate: computed(() => null as Date | null),
  })),

  withMethods((store) => {
    let onTouched: () => void = () => {};

    /** Datas inválidas (digitação incompleta) viram null para o form. */
    const iso = (d: Date | null): string | null =>
      d && !isNaN(d.getTime()) ? dateParaIso(d) : null;

    return {
      /** Liga os signals do componente ao store — chamar no construtor. */
      vincular(r: DateInputRefs): void {
        // Valor externo (input/CVA) → controle.
        effect(() => this.writeValue(r.value()));
        // Controle → output.
        store.ctrl.valueChanges.subscribe((d) => r.alterar.emit(iso(d) ?? ''));
        store.minDate = computed(() => isoParaDate(r.min()));
        store.maxDate = computed(() => isoParaDate(r.max()));
      },

      writeValue(v: string | null): void {
        if (v !== iso(store.ctrl.value)) store.ctrl.setValue(isoParaDate(v), { emitEvent: false });
      },
      registerOnChange(fn: (v: string | null) => void): void {
        store.ctrl.valueChanges.subscribe((d) => fn(iso(d)));
      },
      registerOnTouched(fn: () => void): void {
        onTouched = fn;
      },
      setDisabledState(d: boolean): void {
        patchState(store, { desabilitado: d });
        if (d) store.ctrl.disable({ emitEvent: false });
        else store.ctrl.enable({ emitEvent: false });
      },

      /** Máscara dd/mm/aaaa durante a digitação; o parse é do BrDateAdapter. */
      mascarar(e: Event): void {
        const el = e.target as HTMLInputElement;
        const d = el.value.replace(/\D/g, '').slice(0, 8);
        const m =
          d.length > 4
            ? `${d.slice(0, 2)}/${d.slice(2, 4)}/${d.slice(4)}`
            : d.length > 2
              ? `${d.slice(0, 2)}/${d.slice(2)}`
              : d;
        if (el.value !== m) el.value = m;
      },

      toque(): void {
        onTouched();
      },
    };
  }),
);
