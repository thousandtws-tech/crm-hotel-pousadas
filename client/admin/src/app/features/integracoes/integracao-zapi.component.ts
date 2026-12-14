// UI de integracao-zapi — template, estilos e bindings. A lógica vive em integracao-zapi.store.ts.
import { DatePipe } from '@angular/common';
import { Component } from '@angular/core';
import { ReactiveFormsModule } from '@angular/forms';
import { MatIconModule } from '@angular/material/icon';
import { DataGridComponent } from '@shared/data-grid/data-grid.component';
import { RouterLink } from '@angular/router';
import { estadoDe } from './integracoes.const';
import { IntegracaoZapiStore } from './integracao-zapi.store';

import { IntegracaoNavegacaoComponent } from './integracao-navegacao.component';

@Component({
  selector: 'app-integracao-zapi',
  imports: [
    IntegracaoNavegacaoComponent,
    ReactiveFormsModule,
    RouterLink,
    MatIconModule,
    DatePipe,
    DataGridComponent,
  ],
  templateUrl: './integracao-zapi.component.html',
  styleUrls: ['./integracao-zapi.component.css', './integracao-workspace.css'],
})
export class IntegracaoZapiComponent extends IntegracaoZapiStore {
  protected readonly secoes = [
    { id: 'credenciais', rotulo: 'Credenciais', icone: 'key' },
    { id: 'sessao', rotulo: 'Sessão WhatsApp', icone: 'qr_code_2' },
    { id: 'webhook', rotulo: 'Webhooks', icone: 'webhook' },
    { id: 'teste', rotulo: 'Mensagem de teste', icone: 'send' },
    { id: 'operacao', rotulo: 'Operação', icone: 'settings' },
    { id: 'eventos', rotulo: 'Eventos de webhook', icone: 'history' },
  ];
}
