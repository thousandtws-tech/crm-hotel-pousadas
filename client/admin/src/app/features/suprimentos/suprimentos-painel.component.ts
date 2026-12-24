import { DecimalPipe, PercentPipe } from '@angular/common';
import { Component } from '@angular/core';
import { MatIconModule } from '@angular/material/icon';
import { RouterLink } from '@angular/router';
import { SuprimentosPainelStore } from './suprimentos-painel.store';

@Component({
  selector: 'app-suprimentos-painel',
  imports: [DecimalPipe, PercentPipe, MatIconModule, RouterLink],
  templateUrl: './suprimentos-painel.component.html',
  styleUrl: './suprimentos-painel.component.css',
})
export class SuprimentosPainelComponent extends SuprimentosPainelStore {}
