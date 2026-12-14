// UI de integracao-spedy — template, estilos e bindings. A lógica vive em integracao-spedy.store.ts.
import { DatePipe, JsonPipe } from '@angular/common';
import { Component } from '@angular/core';
import { ReactiveFormsModule } from '@angular/forms';
import { MatIconModule } from '@angular/material/icon';
import { DataGridComponent } from '@shared/data-grid/data-grid.component';
import { RouterLink } from '@angular/router';
import { estadoDe } from './integracoes.const';
import { IntegracaoSpedyStore } from './integracao-spedy.store';

import { IntegracaoNavegacaoComponent } from './integracao-navegacao.component';

@Component({
  selector: 'app-integracao-spedy',
  imports: [
    IntegracaoNavegacaoComponent,
    ReactiveFormsModule,
    RouterLink,
    MatIconModule,
    DatePipe,
    JsonPipe,
    DataGridComponent,
  ],
  templateUrl: './integracao-spedy.component.html',
  styleUrls: ['./integracao-spedy.component.css', './integracao-workspace.css'],
})
export class IntegracaoSpedyComponent extends IntegracaoSpedyStore {
  protected readonly secoes = [
    { id: 'credenciais', rotulo: 'Credenciais', icone: 'key' },
    { id: 'empresa', rotulo: 'Empresa', icone: 'domain' },
    { id: 'municipio', rotulo: 'Município de emissão', icone: 'location_on' },
    { id: 'fiscal', rotulo: 'Parametrização fiscal', icone: 'assignment' },
    { id: 'webhook', rotulo: 'Webhook e teste', icone: 'webhook' },
    { id: 'operacao', rotulo: 'Operação', icone: 'settings' },
    { id: 'eventos', rotulo: 'Eventos de webhook', icone: 'history' },
  ];
}
