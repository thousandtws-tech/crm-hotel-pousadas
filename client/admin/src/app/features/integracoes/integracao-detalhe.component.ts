// UI de integracao-detalhe — template, estilos e bindings. A lógica vive em integracao-detalhe.store.ts.
import { DatePipe } from '@angular/common';
import { Component, inject, input } from '@angular/core';
import { ReactiveFormsModule } from '@angular/forms';
import { MatIconModule } from '@angular/material/icon';
import { DataGridComponent } from '@shared/data-grid/data-grid.component';
import { RouterLink } from '@angular/router';
import { estadoDe, rotuloAmbiente, rotuloProvedor } from './integracoes.const';
import { IntegracaoDetalheStore } from './integracao-detalhe.store';

@Component({
  selector: 'app-integracao-detalhe',
  imports: [ReactiveFormsModule, RouterLink, MatIconModule, DatePipe, DataGridComponent],
  providers: [IntegracaoDetalheStore],
  templateUrl: './integracao-detalhe.component.html',
  styleUrl: './integracao-detalhe.component.css',
})
export class IntegracaoDetalheComponent {
  protected readonly store = inject(IntegracaoDetalheStore);
  readonly provedor = input<import("@core/models").ProvedorPagamento, string>("stripe", {
    transform: (v) => (["stripe","cielo","pagseguro","mercadopago"].includes(v) ? v : "stripe") as import("@core/models").ProvedorPagamento,
  });
  readonly ambiente = input<import("@core/models").AmbienteIntegracao, string>("producao", {
    transform: (v) => (v === "teste" ? "teste" : "producao"),
  });

  constructor() {
    this.store.vincularRefs({ provedor: this.provedor, ambiente: this.ambiente });
  }}
