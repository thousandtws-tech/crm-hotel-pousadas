import { isPlatformBrowser } from '@angular/common';
import { Component, PLATFORM_ID, inject, signal } from '@angular/core';
import { RouterOutlet } from '@angular/router';
import { SwUpdate } from '@angular/service-worker';
import { filter } from 'rxjs';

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
  private readonly swUpdate = inject(SwUpdate);

  constructor() {
    if (!isPlatformBrowser(inject(PLATFORM_ID))) return;

    this.swUpdate.versionUpdates
      .pipe(filter((e) => e.type === 'VERSION_READY'))
      .subscribe(() => this.atualizacao.set(true));

    // Cache do SW corrompido/obsoleto demais → único caso em que o
    // reload forçado ainda é o caminho certo.
    this.swUpdate.unrecoverable.subscribe(() => document.location.reload());
  }

  protected atualizar() {
    void this.swUpdate.activateUpdate().then(() => document.location.reload());
  }
}
