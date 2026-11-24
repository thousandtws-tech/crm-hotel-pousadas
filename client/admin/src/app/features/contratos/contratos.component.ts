// UI de contratos — template, estilos e bindings. A lógica vive em contratos.store.ts.
import { Component } from '@angular/core';
import { ReactiveFormsModule } from '@angular/forms';
import { MatIconModule } from '@angular/material/icon';
import { DataGridComponent } from '@shared/data-grid/data-grid.component';
import { LoaderComponent } from '@shared/loaders';
import { ContratosStore } from './contratos.store';

@Component({
  selector: 'app-contratos',
  imports: [ReactiveFormsModule, MatIconModule, DataGridComponent, LoaderComponent],
  templateUrl: './contratos.component.html',
  styleUrl: './contratos.component.css',
})
export class ContratosComponent extends ContratosStore {}
