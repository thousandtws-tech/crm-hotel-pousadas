import { Component, computed, input } from '@angular/core';

export type SkeletonVariante =
  | 'texto'
  | 'titulo'
  | 'circulo'
  | 'avatar'
  | 'retangulo'
  | 'card'
  | 'botao'
  | 'input'
  | 'linha';

/**
 * Placeholder com shimmer no lugar de conteúdo que ainda não chegou.
 * `linhas` repete o bloco (listas/tabelas); `card`/`linha` já trazem
 * composição própria (thumb + textos).
 */
@Component({
  selector: 'app-skeleton',
  template: `
    @for (i of repetir(); track i) {
      @switch (variante()) {
        @case ('card') {
          <div class="sk sk-card" [style.height.px]="altura()">
            <span class="sk sk-thumb"></span>
            <span class="sk-linhas">
              <span class="sk sk-texto w70"></span>
              <span class="sk sk-texto w95"></span>
              <span class="sk sk-texto w50"></span>
            </span>
          </div>
        }
        @case ('linha') {
          <div class="sk sk-linha">
            <span class="sk sk-avatar"></span>
            <span class="sk-linhas">
              <span class="sk sk-texto w70"></span>
              <span class="sk sk-texto w95"></span>
            </span>
          </div>
        }
        @default {
          <span
            class="sk sk-{{ variante() }}"
            [style.width]="largura()"
            [style.height.px]="altura()"
            [style.border-radius.%]="variante() === 'circulo' || variante() === 'avatar' ? 50 : null"
          ></span>
        }
      }
    }
  `,
  host: {
    'aria-hidden': 'true',
    '[class.sk-host]': 'true',
  },
  styleUrl: './skeleton.component.css',
})
export class SkeletonComponent {
  readonly variante = input<SkeletonVariante>('texto');
  readonly linhas = input(1);
  /** Largura CSS livre (ex.: '60%', '12rem'). Padrão por variante. */
  readonly largura = input<string | null>(null);
  /** Altura em px — sobrescreve o padrão da variante. */
  readonly altura = input<number | null>(null);

  protected readonly repetir = computed(() =>
    Array.from({ length: Math.max(1, this.linhas()) }, (_, i) => i),
  );
}
