// Assistente IA — chat corporativo com seleção de agente, tool calls
// visíveis na thread, central de aprovações e painel de agentes.
import { Component } from '@angular/core';
import { DatePipe, DecimalPipe } from '@angular/common';
import { ReactiveFormsModule } from '@angular/forms';
import { MatIconModule } from '@angular/material/icon';
import { IaStore } from './ia.store';

@Component({
  selector: 'app-ia',
  imports: [ReactiveFormsModule, MatIconModule, DatePipe, DecimalPipe],
  templateUrl: './ia.component.html',
  styleUrl: './ia.component.css',
})
export class IaComponent extends IaStore {}
