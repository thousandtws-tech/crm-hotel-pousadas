import { Service, computed, signal } from '@angular/core';

/**
 * Controla `<app-fullscreen-loader>` — overlay bloqueante para boot,
 * restauração de sessão e operações críticas. Usa contador: cada
 * mostrar() precisa de um ocultar(); chamadas aninhadas não se cancelam.
 */
@Service()
export class LoadingService {
  private readonly _pendentes = signal(0);
  readonly rotulo = signal('Carregando…');
  readonly ativo = computed(() => this._pendentes() > 0);

  mostrar(rotulo = 'Carregando…'): void {
    this.rotulo.set(rotulo);
    this._pendentes.update((n) => n + 1);
  }

  ocultar(): void {
    this._pendentes.update((n) => Math.max(0, n - 1));
  }

  /** Zera o contador — failsafe para o overlay nunca travar a tela. */
  ocultarTudo(): void {
    this._pendentes.set(0);
  }

  /** Conveniência: envolve uma promise/observable convertida. */
  async durante<T>(rotulo: string, trabalho: () => Promise<T>): Promise<T> {
    this.mostrar(rotulo);
    try {
      return await trabalho();
    } finally {
      this.ocultar();
    }
  }
}
