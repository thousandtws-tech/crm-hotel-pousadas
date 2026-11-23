import { Component, inject, signal } from '@angular/core';
import { RouterOutlet } from '@angular/router';
import { SwUpdate } from '@angular/service-worker';
import { filter } from 'rxjs';
import { ConfirmDialogComponent } from '@shared/components/confirm-dialog/confirm-dialog.component';
import { ToastContainerComponent } from '@shared/components/toast-container/toast-container.component';

@Component({
  imports: [RouterOutlet, ToastContainerComponent, ConfirmDialogComponent],
  selector: 'app-root',
  template: `
    <router-outlet />
    <app-toasts />
    <app-confirm />
    @if (atualizacao()) {
      <div class="sw-update" role="status">
        <span>Nova versão disponível.</span>
        <div class="sw-acoes">
          <button type="button" class="att" (click)="atualizar()">Atualizar</button>
          <button type="button" class="depois" (click)="atualizacao.set(false)">Depois</button>
        </div>
      </div>
    }
  `,
  styles: `
    .sw-update {
      position: fixed;
      bottom: 20px;
      left: 50%;
      transform: translateX(-50%);
      z-index: 1000;
      display: flex;
      align-items: center;
      gap: 14px;
      padding: 10px 12px 10px 18px;
      border-radius: 999px;
      background: #101828;
      color: #fff;
      font-size: 0.85rem;
      box-shadow: 0 8px 24px rgb(16 24 40 / 30%);
    }
    .sw-acoes {
      display: flex;
      gap: 6px;

      button {
        font: inherit;
        font-size: 0.8rem;
        border-radius: 999px;
        padding: 6px 14px;
        cursor: pointer;
        border: 0;
      }
      .att { background: #fff; color: #101828; font-weight: 600; }
      .depois { background: transparent; color: rgb(255 255 255 / 70%); }
    }
  `,
})
export class App {
  // Deploy novo pronto no SW — aviso não-bloqueante; a recepção decide
  // quando atualizar (nunca no meio de um check-in ou lançamento).
  protected readonly atualizacao = signal(false);
  private readonly sw = inject(SwUpdate);

  constructor() {
    if (!this.sw.isEnabled) return;

    this.sw.versionUpdates
      .pipe(filter((e) => e.type === 'VERSION_READY'))
      .subscribe(() => this.atualizacao.set(true));

    // Cache do SW corrompido/obsoleto demais → único caso em que o
    // reload forçado ainda é o caminho certo.
    this.sw.unrecoverable.subscribe(() => document.location.reload());
  }

  protected atualizar() {
    void this.sw.activateUpdate().then(() => document.location.reload());
  }
}
