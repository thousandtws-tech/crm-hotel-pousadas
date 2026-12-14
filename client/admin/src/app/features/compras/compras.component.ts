// UI de compras — template, estilos e bindings. A lógica vive em compras.store.ts.
import { DatePipe } from '@angular/common';
import {
  Component,
  DestroyRef,
  effect,
  inject,
  TemplateRef,
  untracked,
  viewChild,
} from '@angular/core';
import { Dialog, DialogModule, DialogRef } from '@angular/cdk/dialog';
import { Overlay } from '@angular/cdk/overlay';
import { ReactiveFormsModule } from '@angular/forms';
import { MatIconModule } from '@angular/material/icon';
import { DateInputComponent } from '@shared/components/date-input/date-input.component';
import { LoaderComponent } from '@shared/loaders';
import { ComprasStore } from './compras.store';

@Component({
  selector: 'app-compras',
  imports: [
    DialogModule,
    ReactiveFormsModule,
    MatIconModule,
    DatePipe,
    DateInputComponent,
    LoaderComponent,
  ],
  host: { '(document:keydown.escape)': 'fecharModais()' },
  templateUrl: './compras.component.html',
  styleUrl: './compras.component.css',
})
export class ComprasComponent extends ComprasStore {
  private readonly dialogo = inject(Dialog);
  private readonly overlay = inject(Overlay);
  private readonly painelPedido = viewChild<TemplateRef<unknown>>('painelPedido');
  private readonly painelFornecedor = viewChild<TemplateRef<unknown>>('painelFornecedor');
  private painel: DialogRef | null = null;

  constructor() {
    super();
    inject(DestroyRef).onDestroy(() => this.painel?.close());
    effect(() => {
      const pedido = this.novo();
      const fornecedor = this.fornecedorAberto();
      const conteudo = pedido ? this.painelPedido() : fornecedor ? this.painelFornecedor() : null;
      const salvando = this.salvandoForn() || this.criando();

      untracked(() => {
        if (!conteudo) {
          this.painel?.close();
          return;
        }
        if (this.painel) {
          this.painel.disableClose = salvando;
          return;
        }
        const painel = this.dialogo.open(conteudo, {
          width: pedido ? 'min(880px, 100vw)' : 'min(560px, 100vw)',
          maxWidth: '100vw',
          positionStrategy: this.overlay.position().global().centerHorizontally().bottom('0'),
          ariaLabelledBy: pedido ? 'np-titulo' : 'forn-titulo',
          autoFocus: pedido ? '#np-titulo' : '#forn-nome',
          disableClose: salvando,
        });
        this.painel = painel;
        painel.closed.subscribe(() => {
          this.painel = null;
          if (pedido) this.novo.set(false);
          else this.fornecedorAberto.set(false);
        });
      });
    });
  }
}
