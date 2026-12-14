import {
  afterNextRender,
  Component,
  DestroyRef,
  effect,
  inject,
  input,
  output,
  TemplateRef,
  viewChild,
} from '@angular/core';
import { Dialog, DialogModule, DialogRef } from '@angular/cdk/dialog';
import { Overlay } from '@angular/cdk/overlay';
import { MatIconModule } from '@angular/material/icon';

@Component({
  selector: 'app-bottom-sheet',
  imports: [DialogModule, MatIconModule],
  template: `
    <ng-template #conteudo>
      <section class="sheet" [class.sheet-destaque]="destaque()">
        <header class="sheet-head">
          @if (icone()) {
            <span class="sheet-icone" aria-hidden="true"
              ><mat-icon>{{ icone() }}</mat-icon></span
            >
          }
          <div class="sheet-titulo">
            <h2 tabindex="-1">{{ titulo() }}</h2>
            @if (descricao()) {
              <p>{{ descricao() }}</p>
            }
          </div>
          <button type="button" [disabled]="ocupado()" aria-label="Fechar" (click)="ref?.close()">
            <mat-icon aria-hidden="true">close</mat-icon>
          </button>
        </header>
        <div class="sheet-body"><ng-content /></div>
        <footer class="sheet-foot"><ng-content select="[sheet-actions]" /></footer>
      </section>
    </ng-template>
  `,
  styleUrl: './bottom-sheet.component.css',
})
export class BottomSheetComponent {
  readonly titulo = input.required<string>();
  readonly descricao = input('');
  readonly icone = input('');
  readonly destaque = input(false);
  readonly largo = input(false);
  readonly largura = input<number | null>(null);
  readonly focoInicial = input('first-heading');
  readonly ocupado = input(false);
  readonly devolverFoco = input<HTMLElement | true>(true);
  readonly fechou = output<void>();

  private readonly dialog = inject(Dialog);
  private readonly overlay = inject(Overlay);
  private readonly destroy = inject(DestroyRef);
  private readonly conteudo = viewChild.required<TemplateRef<unknown>>('conteudo');
  protected ref?: DialogRef;

  constructor() {
    afterNextRender(() => {
      this.ref = this.dialog.open(this.conteudo(), {
        width: `min(${this.largura() ?? (this.largo() ? 760 : 560)}px, 100vw)`,
        maxWidth: '100vw',
        ariaLabel: this.titulo(),
        autoFocus: this.focoInicial(),
        restoreFocus: this.devolverFoco(),
        disableClose: this.ocupado(),
        positionStrategy: this.overlay.position().global().centerHorizontally().bottom('0'),
      });
      this.ref.closed.subscribe(() => {
        if (!this.destroy.destroyed) this.fechou.emit();
      });
    });
    effect(() => {
      const ocupado = this.ocupado();
      if (this.ref) this.ref.disableClose = ocupado;
    });
    this.destroy.onDestroy(() => this.ref?.close());
  }
}
