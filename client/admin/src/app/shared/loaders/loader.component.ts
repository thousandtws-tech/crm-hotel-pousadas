import { Component, input } from '@angular/core';

export type LoaderTipo = 'spinner' | 'pulso' | 'pontos';
export type LoaderTamanho = 'sm' | 'md' | 'lg';

/**
 * Loader inline de uso geral — três visuais:
 * - `spinner`: anel giratório (espera em listas, cards, modais)
 * - `pulso`: círculo pulsante (conexão ao vivo, estados "aguardando")
 * - `pontos`: três pontos em sequência (digitação, ações curtas)
 */
@Component({
  selector: 'app-loader',
  template: `
    <span
      class="ldr ldr-{{ tipo() }} ldr-{{ tamanho() }}"
      [class.ldr-block]="bloco()"
      role="status"
      [attr.aria-label]="rotulo()"
    >
      @switch (tipo()) {
        @case ('pulso') {
          <span class="ldr-pulso"></span>
        }
        @case ('pontos') {
          <span class="ldr-pts"><i></i><i></i><i></i></span>
        }
        @default {
          <span class="ldr-anel"></span>
        }
      }
      @if (mostrarTexto()) {
        <span class="ldr-txt">{{ rotulo() }}</span>
      }
    </span>
  `,
  styleUrl: './loader.component.css',
})
export class LoaderComponent {
  readonly tipo = input<LoaderTipo>('spinner');
  readonly tamanho = input<LoaderTamanho>('md');
  /** Texto acessível; também exibido ao lado quando mostrarTexto. */
  readonly rotulo = input('Carregando…');
  readonly mostrarTexto = input(false);
  /** Ocupa a largura toda e centraliza (bloco de espera de lista/card). */
  readonly bloco = input(true);
}
