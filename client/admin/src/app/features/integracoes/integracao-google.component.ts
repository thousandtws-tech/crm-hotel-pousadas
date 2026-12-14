// Google Integration Hub — catálogo dos 16 conectores (3 abas),
// credenciais OAuth e fluxo de consentimento incremental.
import { Component } from '@angular/core';
import { ReactiveFormsModule } from '@angular/forms';
import { RouterLink } from '@angular/router';
import { MatIconModule } from '@angular/material/icon';
import { DatePipe } from '@angular/common';
import { IntegracaoGoogleStore } from './integracao-google.store';

import { IntegracaoNavegacaoComponent } from './integracao-navegacao.component';

@Component({
  selector: 'app-integracao-google',
  imports: [IntegracaoNavegacaoComponent, ReactiveFormsModule, RouterLink, MatIconModule, DatePipe],
  templateUrl: './integracao-google.component.html',
  styleUrls: ['./integracao-google.component.css', './integracao-workspace.css'],
})
export class IntegracaoGoogleComponent extends IntegracaoGoogleStore {
  protected readonly secoes = [
    { id: 'conta', rotulo: 'Conta Google', icone: 'account_circle' },
    { id: 'credenciais', rotulo: 'Credenciais OAuth e Maps', icone: 'key' },
    { id: 'conectores', rotulo: 'Conectores', icone: 'grid_view' },
    { id: 'operacao', rotulo: 'Operação', icone: 'tune' },
  ];
}
