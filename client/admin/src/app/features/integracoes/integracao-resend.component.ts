// UI de integracao-resend — template, estilos e bindings. A lógica vive em integracao-resend.store.ts.
import { DatePipe } from '@angular/common';
import { Component } from '@angular/core';
import { ReactiveFormsModule } from '@angular/forms';
import { MatIconModule } from '@angular/material/icon';
import { DataGridComponent } from '@shared/data-grid/data-grid.component';
import { RouterLink } from '@angular/router';
import { IntegracaoResendStore } from './integracao-resend.store';

import { IntegracaoNavegacaoComponent } from './integracao-navegacao.component';

@Component({
  selector: 'app-integracao-resend',
  imports: [
    IntegracaoNavegacaoComponent,
    ReactiveFormsModule,
    RouterLink,
    MatIconModule,
    DatePipe,
    DataGridComponent,
  ],
  templateUrl: './integracao-resend.component.html',
  styleUrls: ['./integracao-resend.component.css', './integracao-workspace.css'],
})
export class IntegracaoResendComponent extends IntegracaoResendStore {
  protected readonly secoes = [
    { id: 'credenciais', rotulo: 'Credenciais', icone: 'key' },
    { id: 'canal', rotulo: 'Configuração do canal', icone: 'tune' },
    { id: 'webhook', rotulo: 'Webhook de eventos', icone: 'webhook' },
    { id: 'dominios', rotulo: 'Domínios de envio', icone: 'language' },
    { id: 'teste', rotulo: 'E-mail de teste', icone: 'send' },
    { id: 'operacao', rotulo: 'Operação', icone: 'settings' },
    { id: 'eventos', rotulo: 'Eventos de webhook', icone: 'history' },
  ];
}
