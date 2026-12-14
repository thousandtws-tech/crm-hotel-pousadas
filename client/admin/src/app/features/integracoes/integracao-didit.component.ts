// UI de integracao-didit — template, estilos e bindings. A lógica vive em integracao-didit.store.ts.
import { Component } from '@angular/core';
import { RouterLink } from '@angular/router';
import { ReactiveFormsModule } from '@angular/forms';
import { MatIconModule } from '@angular/material/icon';
import { estadoDe } from './integracoes.const';
import { IntegracaoDiditStore } from './integracao-didit.store';

import { IntegracaoNavegacaoComponent } from './integracao-navegacao.component';

@Component({
  selector: 'app-integracao-didit',
  imports: [IntegracaoNavegacaoComponent, RouterLink, ReactiveFormsModule, MatIconModule],
  templateUrl: './integracao-didit.component.html',
  styleUrls: ['./integracao-didit.component.css', './integracao-workspace.css'],
})
export class IntegracaoDiditComponent extends IntegracaoDiditStore {
  protected readonly secoes = [
    { id: 'credenciais', rotulo: 'Credenciais', icone: 'key' },
    { id: 'operacao', rotulo: 'Operação', icone: 'tune' },
    { id: 'verificacao', rotulo: 'Verificação de identidade', icone: 'badge' },
    { id: 'webhook', rotulo: 'Webhook', icone: 'webhook' },
    { id: 'ajuda', rotulo: 'Como funciona', icone: 'help_outline' },
  ];
}
