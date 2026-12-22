// UI de clientes — template, estilos e bindings. A lógica vive em clientes.store.ts.
import { afterNextRender, Component, effect, ElementRef, inject, input, output, signal } from '@angular/core';
import { NgTemplateOutlet } from '@angular/common';
import type { Cliente } from '@core/models/clientes.models';
import { ReactiveFormsModule } from '@angular/forms';
import { MatIconModule } from '@angular/material/icon';
import { MatMenuModule } from '@angular/material/menu';
import { MatDividerModule } from '@angular/material/divider';
import { MatAutocompleteModule } from '@angular/material/autocomplete';
import { BottomSheetComponent } from '@shared/components/bottom-sheet/bottom-sheet.component';
import { DateInputComponent } from '@shared/components/date-input/date-input.component';
import { FotoCaptureComponent } from '@shared/components/foto-capture/foto-capture.component';
import { FotoClienteComponent } from '@shared/components/foto-cliente/foto-cliente.component';
import { DocumentosModalComponent } from './documentos-modal.component';
import { DataGridComponent } from '@shared/data-grid/data-grid.component';
import { AcoesLinhaComponent } from '@shared/data-grid/grid-cells';
import { LoaderComponent, PullToRefreshDirective } from '@shared/loaders';
import { NovaReservaDialogComponent } from '@shared/components/nova-reserva-dialog/nova-reserva-dialog.component';
import { ClientesStore } from './clientes.store';

@Component({
  selector: 'app-clientes',
  imports: [
    NgTemplateOutlet,
    MatIconModule,
    MatMenuModule,
    MatDividerModule,
    MatAutocompleteModule,
    ReactiveFormsModule,
    BottomSheetComponent,
    NovaReservaDialogComponent,
    DateInputComponent,
    FotoCaptureComponent,
    FotoClienteComponent,
    DocumentosModalComponent,
    DataGridComponent,
    AcoesLinhaComponent,
    LoaderComponent,
    PullToRefreshDirective,
  ],
  templateUrl: './clientes.component.html',
  styleUrl: './clientes.component.css',
})
export class ClientesComponent extends ClientesStore {
  readonly cadastroEmReserva = input(false);
  readonly buscaCadastro = input('');
  protected readonly modoProvisorio = signal(false);
  readonly cadastroCancelado = output<void>();
  readonly cadastroConcluido = output<Cliente>();
  readonly cadastroOcupado = output<boolean>();
  readonly cadastroBuscarExistente = output<string>();
  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef);

  constructor() {
    super();
    effect(() => {
      if (this.cadastroEmReserva()) this.cadastroOcupado.emit(this.salvandoCadastro());
    });
    afterNextRender(() => {
      if (this.cadastroEmReserva()) {
        this.host.nativeElement.querySelector<HTMLElement>('#cli-nome')?.focus();
      }
    });
  }

  protected override somenteCadastro(): boolean { return this.cadastroEmReserva(); }

  override ngOnInit(): void {
    super.ngOnInit();
    if (!this.cadastroEmReserva()) return;
    this.abrirForm();
    const busca = this.buscaCadastro().trim();
    if (/^\d[\d.\-]*$/.test(busca)) {
      this.form.controls.cpf.setValue(busca.replace(/\D/g, '').slice(0, 11));
    } else if (busca) {
      this.form.controls.nome.setValue(busca);
    }
  }

  protected override encaminharCadastro(cliente: Cliente): void {
    this.cadastroConcluido.emit(cliente);
  }

  protected cancelarCadastro(): void {
    if (this.salvandoCadastro()) return;
    this.fecharModal();
    if (this.cadastroEmReserva()) this.cadastroCancelado.emit();
  }
}
