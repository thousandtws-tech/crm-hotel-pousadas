// UI de comunicacao — template, estilos e bindings. A lógica vive em comunicacao.store.ts.
import { Component, inject } from '@angular/core';
import { DatePipe } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { MatIconModule } from '@angular/material/icon';
import { Atendimento } from '@core/models/comunicacao.models';
import { ComunicacaoStore } from './comunicacao.store';
import { RespostaRapidaInputComponent } from './resposta-rapida-input.component';
import { DataGridComponent } from '@shared/data-grid/data-grid.component';

@Component({
  selector: 'app-comunicacao',
  imports: [
    FormsModule,
    DatePipe,
    MatIconModule,
    RespostaRapidaInputComponent,
    DataGridComponent,
  ],
  providers: [ComunicacaoStore],
  templateUrl: './comunicacao.component.html',
  styleUrls: ['./comunicacao.component.css'],
})
export class ComunicacaoComponent {
  protected readonly store = inject(ComunicacaoStore);}
