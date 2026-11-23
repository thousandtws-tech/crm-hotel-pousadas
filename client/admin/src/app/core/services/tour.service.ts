import { inject, Service } from '@angular/core';
import type { Driver, DriveStep } from 'driver.js';
import { NotifyService } from './notify.service';

/**
 * Tour guiado (Driver.js) para telas do painel.
 * Passa os passos em português e o service cuida do tema, dos botões
 * e da navegação — inclusive abrir/fechar o drawer durante o tour.
 *
 * driver.js é carregado sob demanda (dynamic import) — a lib só desce
 * quando o usuário abre o primeiro tour; não pesa no bundle inicial.
 */
@Service()
export class TourService {
  private readonly notify = inject(NotifyService);
  private instancia: Driver | null = null;
  private lib: Promise<typeof import('driver.js')> | null = null;

  /**
   * @param passos passos do Driver.js (element pode ser seletor CSS)
   * @param aoDestruir chamado quando o usuário fecha o tour (Esc, ✕ ou fim)
   */
  iniciar(passos: DriveStep[], aoDestruir?: () => void): void {
    // Passos cujo elemento não está no DOM são removidos — o tour nunca
    // quebra se a tela estiver carregando ou o layout mudar.
    const faltaAlvo = (p: DriveStep): boolean =>
      typeof p.element === 'string' && document.querySelector(p.element) === null;
    const validos = passos.some(faltaAlvo) ? passos.filter((p) => !faltaAlvo(p)) : passos;
    this.lib ??= import('driver.js');
    void this.lib
      .then(({ driver }) => {
        this.instancia?.destroy();
        this.instancia = driver({
          showProgress: true,
          animate: true,
          smoothScroll: true,
          allowClose: true,
          overlayColor: '#02141b',
          overlayOpacity: 0.55,
          stagePadding: 8,
          stageRadius: 8,
          popoverOffset: 12,
          nextBtnText: 'Próximo →',
          prevBtnText: '← Anterior',
          doneBtnText: 'Concluir ✓',
          progressText: 'Passo {{current}} de {{total}}',
          steps: validos,
          onDestroyed: () => {
            this.instancia = null;
            aoDestruir?.();
          },
        });
        this.instancia.drive();
      })
      .catch(() => {
        this.lib = null; // permite nova tentativa no próximo clique
        this.notify.aviso('Não foi possível abrir o tutorial agora. Tente novamente.');
      });
  }

  /** true enquanto um tour está visível (impede o Esc fechar o drawer embaixo). */
  ativo(): boolean {
    return this.instancia !== null;
  }

  avancar(): void {
    this.instancia?.moveNext();
  }

  voltar(): void {
    this.instancia?.movePrevious();
  }

  encerrar(): void {
    this.instancia?.destroy();
  }
}
