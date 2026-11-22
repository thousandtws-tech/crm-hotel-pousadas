// UI de integracao-zapi — template, estilos e bindings. A lógica vive em integracao-zapi.store.ts.
import { DatePipe } from '@angular/common';
import { Component, inject, input } from '@angular/core';
import { ReactiveFormsModule } from '@angular/forms';
import { MatIconModule } from '@angular/material/icon';
import { DataGridComponent } from '@shared/data-grid/data-grid.component';
import { RouterLink } from '@angular/router';
import { estadoDe } from './integracoes.const';
import { IntegracaoZapiStore } from './integracao-zapi.store';

@Component({
  selector: 'app-integracao-zapi',
  imports: [ReactiveFormsModule, RouterLink, MatIconModule, DatePipe, DataGridComponent],
  providers: [IntegracaoZapiStore],
  templateUrl: './integracao-zapi.component.html',
  styleUrl: './integracao-zapi.component.css',
})
export class IntegracaoZapiComponent {
  protected readonly store = inject(IntegracaoZapiStore);
  readonly ambiente = input<import("@core/models").AmbienteIntegracao, string>("producao", {
    transform: (v) => (v === "teste" ? "teste" : "producao"),
  });

  constructor() {
    this.store.vincularRefs({ ambiente: this.ambiente });
  }}
