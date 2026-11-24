// UI de operadoras — template, estilos e bindings. A lógica vive em operadoras.store.ts.
import { Component } from '@angular/core';
import { ReactiveFormsModule } from '@angular/forms';
import { MatIconModule } from '@angular/material/icon';
import { DataGridComponent } from '@shared/data-grid/data-grid.component';
import { LoaderComponent } from '@shared/loaders';
import { OperadorasStore } from './operadoras.store';

@Component({
  selector: 'app-operadoras',
  imports: [ReactiveFormsModule, MatIconModule, DataGridComponent, LoaderComponent],
  templateUrl: './operadoras.component.html',
  styleUrl: './operadoras.component.css',
})
export class OperadorasComponent extends OperadorasStore {}
