// UI de date-input — template, estilos e bindings. A lógica vive em date-input.store.ts.
import { Component, forwardRef, inject, input, output } from '@angular/core';
import {
  ControlValueAccessor,
  NG_VALUE_ACCESSOR,
  ReactiveFormsModule,
} from '@angular/forms';
import { DateAdapter, MAT_DATE_FORMATS, MAT_DATE_LOCALE } from '@angular/material/core';
import { MatDatepickerModule } from '@angular/material/datepicker';
import { MatIconModule } from '@angular/material/icon';
import { BrDateAdapter, BR_FORMATS, DateInputStore } from './date-input.store';

@Component({
  selector: 'app-date',
  imports: [ReactiveFormsModule, MatDatepickerModule, MatIconModule],
  providers: [
    DateInputStore,
    { provide: NG_VALUE_ACCESSOR, useExisting: forwardRef(() => DateInputComponent), multi: true },
    { provide: MAT_DATE_LOCALE, useValue: 'pt-BR' },
    { provide: DateAdapter, useClass: BrDateAdapter },
    { provide: MAT_DATE_FORMATS, useValue: BR_FORMATS },
  ],
  templateUrl: './date-input.component.html',
  styleUrl: './date-input.component.css',
})
export class DateInputComponent implements ControlValueAccessor {
  protected readonly store = inject(DateInputStore);
  readonly value = input<string | null>(null);
  readonly min = input<string | null>(null);
  readonly max = input<string | null>(null);
  readonly rotulo = input<string | null>(null);
  readonly alterar = output<string>();

  constructor() {
    this.store.vincular({
      value: this.value,
      min: this.min,
      max: this.max,
      alterar: this.alterar,
    });
  }

  writeValue(v: string | null): void {
    this.store.writeValue(v);
  }
  registerOnChange(fn: (v: string | null) => void): void {
    this.store.registerOnChange(fn);
  }
  registerOnTouched(fn: () => void): void {
    this.store.registerOnTouched(fn);
  }
  setDisabledState(d: boolean): void {
    this.store.setDisabledState(d);
  }
}
