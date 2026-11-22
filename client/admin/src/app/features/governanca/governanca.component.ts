// UI de governanca — template, estilos e bindings. A lógica vive em governanca.store.ts.
import { Component, inject } from '@angular/core';
import { DatePipe } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { MatIconModule } from '@angular/material/icon';
import { GovernancaStore } from './governanca.store';
import { DataGridComponent } from '@shared/data-grid/data-grid.component';

@Component({
  selector: 'app-governanca',
  imports: [FormsModule, DatePipe, MatIconModule, DataGridComponent],
  providers: [GovernancaStore],
  templateUrl: './governanca.component.html',
  styleUrls: ['./governanca.component.css'],
})
export class GovernancaComponent {
  protected readonly store = inject(GovernancaStore);}
