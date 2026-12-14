// UI de integracao-infobip — template, estilos e bindings. A lógica vive em integracao-infobip.store.ts.
import { DatePipe } from '@angular/common';
import { Component } from '@angular/core';
import { ReactiveFormsModule } from '@angular/forms';
import { MatIconModule } from '@angular/material/icon';
import { DataGridComponent } from '@shared/data-grid/data-grid.component';
import { RouterLink } from '@angular/router';
import { IntegracaoInfobipStore } from './integracao-infobip.store';

import { IntegracaoNavegacaoComponent } from './integracao-navegacao.component';

@Component({
  selector: 'app-integracao-infobip',
  imports: [
    IntegracaoNavegacaoComponent,
    ReactiveFormsModule,
    RouterLink,
    MatIconModule,
    DatePipe,
    DataGridComponent,
  ],
  templateUrl: './integracao-infobip.component.html',
  styleUrls: ['./integracao-infobip.component.css', './integracao-workspace.css'],
})
export class IntegracaoInfobipComponent extends IntegracaoInfobipStore {
  protected readonly secoes = [
    { id: 'credenciais', rotulo: 'Credenciais', icone: 'key' },
    { id: 'canal', rotulo: 'Configuração do canal', icone: 'tune' },
    { id: 'entregas', rotulo: 'Relatórios de entrega (DLR)', icone: 'fact_check' },
    { id: 'teste', rotulo: 'SMS de teste', icone: 'send' },
    { id: 'operacao', rotulo: 'Operação', icone: 'settings' },
    { id: 'eventos', rotulo: 'Eventos de webhook', icone: 'history' },
  ];
}
