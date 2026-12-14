// Página dedicada dos provedores de IA (openai/anthropic/xai) —
// credenciais write-only, config não-secreta, teste ao vivo, Model
// Registry sincronizado e consumo do provedor.
import { Component } from '@angular/core';
import { DecimalPipe } from '@angular/common';
import { ReactiveFormsModule } from '@angular/forms';
import { RouterLink } from '@angular/router';
import { MatIconModule } from '@angular/material/icon';
import { DataGridComponent } from '@shared/data-grid/data-grid.component';
import { IntegracaoIaStore } from './integracao-ia.store';

import { IntegracaoNavegacaoComponent } from './integracao-navegacao.component';

@Component({
  selector: 'app-integracao-ia',
  imports: [
    IntegracaoNavegacaoComponent,
    ReactiveFormsModule,
    RouterLink,
    MatIconModule,
    DecimalPipe,
    DataGridComponent,
  ],
  templateUrl: './integracao-ia.component.html',
  styleUrls: ['./integracao-ia.component.css', './integracao-workspace.css'],
})
export class IntegracaoIaComponent extends IntegracaoIaStore {
  protected readonly secoes = [
    { id: 'credenciais', rotulo: 'Credenciais e configuração', icone: 'key' },
    { id: 'modelos', rotulo: 'Modelos disponíveis', icone: 'view_list' },
    { id: 'consumo', rotulo: 'Consumo dos últimos 30 dias', icone: 'insights' },
  ];
}
