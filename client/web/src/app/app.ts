import { isPlatformBrowser } from '@angular/common';
import { Component, PLATFORM_ID, computed, inject, signal } from '@angular/core';
import { NavigationEnd, Router, RouterOutlet } from '@angular/router';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { SwUpdate } from '@angular/service-worker';
import { filter } from 'rxjs';
import { IdentidadeVisualService } from './core/services/identidade-visual.service';

@Component({
  imports: [RouterOutlet],
  selector: 'app-root',
  styleUrl: './app.css',
  templateUrl: './app.html',
})
export class App {
  // Deploy novo pronto no SW — aviso não-bloqueante; o usuário decide
  // quando atualizar (nunca no meio de uma reserva ou pagamento).
  protected readonly atualizacao = signal(false);
  private readonly rota = signal(inject(Router).url);
  private readonly recuperacao = signal(false);
  protected readonly podeMostrarAtualizacao = computed(() => !protegerFluxoReserva(this.rota()));
  private readonly swUpdate = inject(SwUpdate);

  constructor() {
    inject(IdentidadeVisualService);
    if (!isPlatformBrowser(inject(PLATFORM_ID))) return;

    inject(Router).events.pipe(
      filter((e) => e instanceof NavigationEnd),
      takeUntilDestroyed(),
    ).subscribe((e) => this.rota.set(e.urlAfterRedirects));

    this.swUpdate.versionUpdates
      .pipe(filter((e) => e.type === 'VERSION_READY'), takeUntilDestroyed())
      .subscribe(() => this.atualizacao.set(true));

    // Não descarte uma reserva em preenchimento mesmo com um SW irrecuperável.
    this.swUpdate.unrecoverable.pipe(takeUntilDestroyed()).subscribe(() => {
      this.recuperacao.set(true);
      this.atualizacao.set(true);
    });
  }

  protected async atualizar() {
    if (!this.podeMostrarAtualizacao()) return;
    if (!this.recuperacao()) {
      try { await this.swUpdate.activateUpdate(); }
      catch { return; }
    }
    if (this.podeMostrarAtualizacao()) document.location.reload();
  }
}

export function protegerFluxoReserva(url: string): boolean {
  return /^\/(?:reservar|embed\/reservar|pagar|reserva\/pagamento)(?:[/?#;]|$)/.test(url);
}
