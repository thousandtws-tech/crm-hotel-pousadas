// UI de insumos — template, estilos e bindings. A lógica vive em insumos.store.ts.
import { Component, inject } from '@angular/core';
import { ReactiveFormsModule } from '@angular/forms';
import { MatIconModule } from '@angular/material/icon';
import { DateInputComponent } from '@shared/components/date-input/date-input.component';
import { RouterLink } from '@angular/router';
import { InsumosStore } from './insumos.store';

@Component({
  selector: 'app-insumos',
  imports: [ReactiveFormsModule, MatIconModule, RouterLink, DateInputComponent],
  providers: [InsumosStore],
  templateUrl: './insumos.component.html',
  styleUrl: './insumos.component.css',
})
export class InsumosComponent {
  protected readonly store = inject(InsumosStore);}
