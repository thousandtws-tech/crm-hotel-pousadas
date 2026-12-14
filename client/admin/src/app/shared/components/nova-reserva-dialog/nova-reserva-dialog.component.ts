// UI de nova-reserva-dialog — template, estilos e bindings. A lógica vive em nova-reserva-dialog.store.ts.
import { afterNextRender, Component, inject, Injector, input, output, signal, TemplateRef } from '@angular/core';
import { ReactiveFormsModule } from '@angular/forms';
import { DecimalPipe, NgTemplateOutlet } from '@angular/common';
import { MatIconModule } from '@angular/material/icon';
import type { Cliente } from '@core/models/clientes.models';
import { num } from '@core/utils/num.utils';
import { DateInputComponent } from '@shared/components/date-input/date-input.component';
import { BottomSheetComponent } from '@shared/components/bottom-sheet/bottom-sheet.component';
import { NovaReservaDialogStore } from './nova-reserva-dialog.store';

@Component({
  selector: 'app-nova-reserva-dialog',
  imports: [ReactiveFormsModule, DecimalPipe, MatIconModule, DateInputComponent, NgTemplateOutlet, BottomSheetComponent],
  templateUrl: './nova-reserva-dialog.component.html',
  styleUrl: './nova-reserva-dialog.component.css',
})
export class NovaReservaDialogComponent extends NovaReservaDialogStore {
  readonly emBottomSheet = input(false);
  readonly cadastroEmReserva = input<TemplateRef<unknown> | null>(null);
  protected readonly cadastroVisivel = signal(false);
  protected readonly cadastroOcupado = signal(false);
  protected readonly buscaCadastro = signal('');
  private readonly injector = inject(Injector);

  override abrirNovoCliente(): void {
    if (!this.cadastroEmReserva()) {
      super.abrirNovoCliente();
      return;
    }
    this.buscaCadastro.set(this.buscaCliente.value);
    this.cadastroVisivel.set(true);
  }

  protected readonly confirmarCadastro = (cliente: Cliente): void => {
    this.selecionarCliente(cliente);
    this.voltarDoCadastro();
  };

  protected readonly cancelarCadastro = (): void => this.voltarDoCadastro();

  protected readonly buscarCadastroExistente = (cpf: string): void => {
    this.voltarDoCadastro();
    this.buscaCliente.setValue(cpf);
  };

  protected readonly ocuparCadastro = (ocupado: boolean): void => this.cadastroOcupado.set(ocupado);

  private voltarDoCadastro(): void {
    this.cadastroOcupado.set(false);
    this.cadastroVisivel.set(false);
    afterNextRender(() => {
      document.querySelector<HTMLElement>('#res-cli, #nova-reserva-form .nr-sec button')?.focus();
    }, { injector: this.injector });
  }
  override readonly clienteInicial = input<Cliente | null>(null);
  override readonly fechar = output<void>();
  override readonly criada = output<void>();
  override readonly preseed = input<{
    idacomodacao: number;
    entrada: string;
    saida: string;
  } | null>(null);
}
