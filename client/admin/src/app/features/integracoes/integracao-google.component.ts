// Google Integration Hub — catálogo dos 16 conectores (3 abas),
// credenciais OAuth e fluxo de consentimento incremental.
import { Component } from '@angular/core';
import { ReactiveFormsModule } from '@angular/forms';
import { RouterLink } from '@angular/router';
import { MatIconModule } from '@angular/material/icon';
import { DatePipe } from '@angular/common';
import { IntegracaoGoogleStore } from './integracao-google.store';

@Component({
  selector: 'app-integracao-google',
  imports: [ReactiveFormsModule, RouterLink, MatIconModule, DatePipe],
  templateUrl: './integracao-google.component.html',
  styleUrl: './integracao-google.component.css',
})
export class IntegracaoGoogleComponent extends IntegracaoGoogleStore {}
