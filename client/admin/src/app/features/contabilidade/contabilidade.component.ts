import { CurrencyPipe, DatePipe } from '@angular/common';
import { Component } from '@angular/core';
import { MatIconModule } from '@angular/material/icon';
import { ContabilidadeStore } from './contabilidade.store';

@Component({
  selector: 'app-contabilidade',
  imports: [CurrencyPipe, DatePipe, MatIconModule],
  templateUrl: './contabilidade.component.html',
  styleUrl: './contabilidade.component.css',
})
export class ContabilidadeComponent extends ContabilidadeStore {}
