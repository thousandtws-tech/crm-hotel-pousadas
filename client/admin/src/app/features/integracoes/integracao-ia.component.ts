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

@Component({
  selector: 'app-integracao-ia',
  imports: [ReactiveFormsModule, RouterLink, MatIconModule, DecimalPipe, DataGridComponent],
  templateUrl: './integracao-ia.component.html',
  styleUrl: './integracao-ia.component.css',
})
export class IntegracaoIaComponent extends IntegracaoIaStore {}
