// UI de resposta-rapida-input — template, estilos e bindings.
// A lógica vive em resposta-rapida-input.store.ts.
import { Component, ElementRef, inject, input, model, viewChild } from '@angular/core';
import { RespostaRapida } from '@core/models/comunicacao.models';
import { RespostaRapidaInputStore } from './resposta-rapida-input.store';

@Component({
  selector: 'app-rr-textarea',
  providers: [RespostaRapidaInputStore],
  templateUrl: './resposta-rapida-input.component.html',
  styleUrl: './resposta-rapida-input.component.css',
})
export class RespostaRapidaInputComponent {
  protected readonly store = inject(RespostaRapidaInputStore);
  /** Texto do campo — `[(texto)]` bidirecional. */
  readonly texto = model.required<string>();
  /** Catálogo de respostas (já carregado pelo store pai). */
  readonly respostas = input<RespostaRapida[]>([]);
  readonly rows = input(4);
  readonly placeholder = input('');
  protected readonly ta = viewChild<ElementRef<HTMLTextAreaElement>>('ta');

  constructor() {
    this.store.vincular({ texto: this.texto, respostas: this.respostas, ta: this.ta });
  }
}
