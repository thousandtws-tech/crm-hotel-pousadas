// UI de integracao-channex — template, estilos e bindings. A lógica vive em integracao-channex.store.ts.
import { DatePipe } from '@angular/common';
import { Component } from '@angular/core';
import { ReactiveFormsModule } from '@angular/forms';
import { MatIconModule } from '@angular/material/icon';
import { RouterLink } from '@angular/router';
import { estadoDe, rotuloAmbiente } from './integracoes.const';
import { IntegracaoChannexStore } from './integracao-channex.store';

import { IntegracaoNavegacaoComponent } from './integracao-navegacao.component';

@Component({
  selector: 'app-integracao-channex',
  imports: [IntegracaoNavegacaoComponent, ReactiveFormsModule, RouterLink, MatIconModule, DatePipe],
  templateUrl: './integracao-channex.component.html',
  styleUrls: ['./integracao-channex.component.css', './integracao-workspace.css'],
})
export class IntegracaoChannexComponent extends IntegracaoChannexStore {
  protected readonly secoes = [
    { id: 'credenciais', rotulo: 'Credenciais', icone: 'key' },
    { id: 'propriedade', rotulo: 'Propriedade', icone: 'domain' },
    { id: 'acomodacoes', rotulo: 'Mapeamento de acomodações', icone: 'bed' },
    { id: 'sincronizacao', rotulo: 'Sincronização', icone: 'sync' },
    { id: 'revisoes', rotulo: 'Revisões recebidas', icone: 'receipt_long' },
    { id: 'pendencias', rotulo: 'Pendências operacionais', icone: 'report_problem' },
  ];
}
