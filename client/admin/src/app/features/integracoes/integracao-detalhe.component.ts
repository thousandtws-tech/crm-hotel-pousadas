// UI de integracao-detalhe — template, estilos e bindings. A lógica vive em integracao-detalhe.store.ts.
import { DatePipe } from '@angular/common';
import { Component } from '@angular/core';
import { ReactiveFormsModule } from '@angular/forms';
import { MatIconModule } from '@angular/material/icon';
import { DataGridComponent } from '@shared/data-grid/data-grid.component';
import { RouterLink } from '@angular/router';
import { estadoDe, rotuloAmbiente, rotuloProvedor } from './integracoes.const';
import { IntegracaoDetalheStore } from './integracao-detalhe.store';

import { IntegracaoNavegacaoComponent } from './integracao-navegacao.component';

@Component({
  selector: 'app-integracao-detalhe',
  imports: [
    IntegracaoNavegacaoComponent,
    ReactiveFormsModule,
    RouterLink,
    MatIconModule,
    DatePipe,
    DataGridComponent,
  ],
  templateUrl: './integracao-detalhe.component.html',
  styleUrls: ['./integracao-detalhe.component.css', './integracao-workspace.css'],
})
export class IntegracaoDetalheComponent extends IntegracaoDetalheStore {
  protected readonly secoesSerpro = [
    { id: 'credenciais', rotulo: 'Credenciais', icone: 'key' },
    { id: 'webhook', rotulo: 'Teste de conexão', icone: 'network_check' },
    { id: 'operacao', rotulo: 'Operação', icone: 'tune' },
  ];
  protected readonly secoes = [
    { id: 'credenciais', rotulo: 'Credenciais', icone: 'key' },
    { id: 'webhook', rotulo: 'Webhook e teste', icone: 'webhook' },
    { id: 'operacao', rotulo: 'Operação', icone: 'tune' },
    { id: 'eventos', rotulo: 'Eventos de webhook', icone: 'history' },
  ];
}
