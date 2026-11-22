// UI de frigobares — template, estilos e bindings. A lógica vive em frigobares.store.ts.
import { Component, inject } from '@angular/core';
import { ReactiveFormsModule } from '@angular/forms';
import { DecimalPipe } from '@angular/common';
import { MatIconModule } from '@angular/material/icon';
import { DataGridComponent } from '@shared/data-grid/data-grid.component';
import { MatSelectModule } from '@angular/material/select';
import { MatFormFieldModule } from '@angular/material/form-field';
import { num } from '@core/utils/num.utils';
import { Frigobar } from '@core/models/frigobares.models';
import { FrigobaresStore } from './frigobares.store';

@Component({
  selector: 'app-frigobares',
  host: { '(document:keydown.escape)': 'store.onEsc()' },
  imports: [DecimalPipe, ReactiveFormsModule, MatIconModule, MatSelectModule, MatFormFieldModule, DataGridComponent],
  providers: [FrigobaresStore],
  templateUrl: './frigobares.component.html',
  styleUrl: './frigobares.component.css',
})
export class FrigobaresComponent {
  protected readonly store = inject(FrigobaresStore);}
