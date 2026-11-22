// UI de integracao-resend — template, estilos e bindings. A lógica vive em integracao-resend.store.ts.
import { DatePipe } from '@angular/common';
import { Component } from '@angular/core';
import { ReactiveFormsModule } from '@angular/forms';
import { MatIconModule } from '@angular/material/icon';
import { DataGridComponent } from '@shared/data-grid/data-grid.component';
import { RouterLink } from '@angular/router';
import { IntegracaoResendStore } from './integracao-resend.store';

@Component({
  selector: 'app-integracao-resend',
  imports: [ReactiveFormsModule, RouterLink, MatIconModule, DatePipe, DataGridComponent],
  templateUrl: './integracao-resend.component.html',
  styleUrl: './integracao-resend.component.css',
})
export class IntegracaoResendComponent extends IntegracaoResendStore {}
