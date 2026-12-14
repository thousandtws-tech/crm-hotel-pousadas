import { DOCUMENT, DatePipe } from '@angular/common';
import { Dialog, DialogModule, DIALOG_DATA, DialogRef } from '@angular/cdk/dialog';
import { Component, DestroyRef, inject, NgZone, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { MatButtonModule } from '@angular/material/button';
import { timer } from 'rxjs';
import { AppRelease, AppUpdateService } from '@core/services/app-update.service';
import { LoadingService } from '@core/services/loading.service';
import { ProgressService } from '@core/services/progress.service';

@Component({
  imports: [MatButtonModule, DatePipe],
  template: `
    <section class="release-dialog">
      <div class="eyebrow">POUSADA ESPÍRITO DO MAR</div>
      <h2 id="update-title">{{ release.recovery ? 'Recarregar o painel?' : 'Nova versão disponível' }}</h2>
      <p id="update-description">
        {{ release.recovery
          ? 'Alguns arquivos do painel não puderam ser carregados. Quando terminar sua operação, recarregue para tentar de novo.'
          : 'O painel será recarregado para aplicar a atualização. Se estiver no meio de uma operação, deixe para depois.' }}
      </p>
      @if (release.summary && !release.recovery) { <div class="summary">{{ release.summary }}</div> }
      @if (release.version || release.builtAt) {
        <div class="meta">
          @if (release.version) { <span>Versão {{ release.version }}</span> }
          @if (release.builtAt) { <span>{{ release.builtAt | date:'dd/MM/yyyy HH:mm':'-0300' }} (Brasília)</span> }
        </div>
      }
      <div class="actions">
        <button mat-button type="button" (click)="ref.close()">Agora não</button>
        <button mat-flat-button type="button" (click)="ref.close(true)">
          {{ release.recovery ? 'Recarregar agora' : 'Atualizar agora' }}
        </button>
      </div>
    </section>
  `,
  styles: `
    .release-dialog { background: var(--mat-sys-surface, #fff); color: var(--mat-sys-on-surface, #14363f);
      border-radius: 22px; padding: clamp(19px, 5vw, 30px); box-shadow: 0 18px 56px #062b3c34; }
    .eyebrow { color: var(--mat-sys-primary, #054054); font-size: .72rem; font-weight: 700; letter-spacing: .1em; }
    h2 { margin: 8px 0 9px; font-size: clamp(1.25rem, 4.8vw, 1.65rem); }
    p { margin: 0; line-height: 1.55; color: var(--mat-sys-on-surface-variant, #3d5158); }
    .summary { margin-top: 13px; padding: 8px 11px; border-radius: 8px; background: var(--mat-sys-surface-container, #eef6f7); font-size: .85rem; }
    .meta { display: flex; flex-wrap: wrap; gap: 6px 18px; margin-top: 14px; font-size: .76rem; }
    .actions { display: flex; flex-wrap: wrap; justify-content: flex-end; gap: 8px; margin-top: 23px; }
  `,
})
export class AppUpdateDialog {
  readonly release = inject<AppRelease>(DIALOG_DATA);
  readonly ref = inject<DialogRef<boolean>>(DialogRef);
}

export function hasUnsavedWork(doc: Document): boolean {
  const focused = doc.activeElement;
  const inputType = focused?.getAttribute('type') ?? 'text';
  const editing = !!focused && (
    focused.matches('textarea:not([readonly]), select, [contenteditable="true"], [role="textbox"]')
    || (focused.matches('input:not([readonly])') &&
      !['button', 'checkbox', 'hidden', 'radio', 'reset', 'submit'].includes(inputType))
  );
  return editing || !!doc.querySelector(
    'form.ng-dirty, [data-update-block], [role="dialog"][aria-modal="true"], dialog[open], '
    + '.cdk-overlay-pane, .modal.show, .offcanvas.show, [aria-busy="true"][data-critical-operation]',
  ) || Array.from(doc.querySelectorAll<HTMLTextAreaElement>('textarea:not([readonly]):not([disabled])'))
    .some((el) => el.getClientRects().length > 0 && !!el.value.trim());
}

@Component({
  selector: 'app-release-update',
  imports: [DialogModule, MatButtonModule],
  template: `
    @if (updates.pending(); as release) {
      @if (!dialogOpen()) {
        <aside class="notice" aria-label="Atualização do painel">
          <span role="status">
            {{ bloqueada() ? 'Finalize ou feche a operação antes de atualizar.'
              : release.recovery ? 'Arquivos do painel precisam ser recarregados.' : 'Nova versão disponível.' }}
          </span>
          <button mat-button type="button" (click)="exibir(true)">
            {{ release.recovery ? 'Recarregar' : 'Ver atualização' }}
          </button>
        </aside>
      }
    }
  `,
  styles: `
    .notice { position: fixed; inset: auto 14px 14px auto; z-index: 900; max-width: min(380px, calc(100vw - 28px));
      display: flex; align-items: center; flex-wrap: wrap; gap: 4px 12px; padding: 6px 8px 6px 13px;
      border: 1px solid var(--mat-sys-outline-variant, #cadcdf); border-radius: 13px;
      background: var(--mat-sys-surface, #fff); color: var(--mat-sys-on-surface, #14363f);
      box-shadow: 0 8px 28px #062b3c2b; font-size: .83rem; }
  `,
})
export class AppUpdateComponent {
  protected readonly updates = inject(AppUpdateService);
  private readonly doc = inject(DOCUMENT);
  private readonly loading = inject(LoadingService);
  private readonly progress = inject(ProgressService);
  private readonly dialog = inject(Dialog);
  private readonly destroy = inject(DestroyRef);
  private readonly zone = inject(NgZone);
  private lastShown?: string;
  protected readonly dialogOpen = signal(false);
  protected readonly bloqueada = signal(false);

  constructor() {
    this.zone.runOutsideAngular(() => {
      timer(1_000, 1_000).pipe(takeUntilDestroyed(this.destroy)).subscribe(() => {
        if (this.updates.pending()) this.zone.run(() => this.exibir(false));
      });
    });
  }

  protected exibir(manual: boolean): void {
    const release = this.updates.pending();
    if (!release || this.dialogOpen() || (!manual && this.seen(release.id))) return;
    if (!this.canInterrupt()) {
      if (manual) this.bloqueada.set(true);
      return;
    }
    this.bloqueada.set(false);
    this.lastShown = release.id;
    try { this.doc.defaultView?.sessionStorage.setItem('pousada:last-update-offer', release.id); } catch { /* opcional */ }
    this.dialogOpen.set(true);
    this.dialog.open<boolean, AppRelease>(AppUpdateDialog, {
      data: release, width: '460px', maxWidth: 'calc(100vw - 28px)',
      ariaLabelledBy: 'update-title', ariaDescribedBy: 'update-description',
      autoFocus: 'first-tabbable', closeOnNavigation: true, restoreFocus: true,
    }).closed.pipe(takeUntilDestroyed(this.destroy)).subscribe((apply) => {
      this.dialogOpen.set(false);
      if (apply) {
        if (this.canInterrupt()) this.updates.reload();
        else this.bloqueada.set(true);
      }
    });
  }

  private canInterrupt(): boolean {
    return !this.doc.hidden && !this.loading.ativo() && !this.progress.ativa() && !hasUnsavedWork(this.doc);
  }

  private seen(id: string): boolean {
    if (this.lastShown === id) return true;
    try { return this.doc.defaultView?.sessionStorage.getItem('pousada:last-update-offer') === id; }
    catch { return false; }
  }
}
