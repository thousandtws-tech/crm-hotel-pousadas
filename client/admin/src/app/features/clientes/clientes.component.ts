// UI de clientes — template, estilos e bindings. A lógica vive em clientes.store.ts.
import { Component } from '@angular/core';
import { ReactiveFormsModule } from '@angular/forms';
import { MatIconModule } from '@angular/material/icon';
import { MatMenuModule } from '@angular/material/menu';
import { MatDividerModule } from '@angular/material/divider';
import { MatAutocompleteModule } from '@angular/material/autocomplete';
import { Cliente } from '@core/models/clientes.models';
import { DateInputComponent } from '@shared/components/date-input/date-input.component';
import { FotoCaptureComponent } from '@shared/components/foto-capture/foto-capture.component';
import { DocumentosModalComponent } from './documentos-modal.component';
import { DataGridComponent } from '@shared/data-grid/data-grid.component';
import {
  InfiniteScrollDirective,
  LoaderComponent,
  PullToRefreshDirective,
} from '@shared/loaders';
import { ClientesStore } from './clientes.store';

@Component({
  selector: 'app-clientes',
  host: { '(document:keydown.escape)': 'onEsc()' },
  imports: [
    MatIconModule,
    MatMenuModule,
    MatDividerModule,
    MatAutocompleteModule,
    ReactiveFormsModule,
    DateInputComponent,
    FotoCaptureComponent,
    DocumentosModalComponent,
    DataGridComponent,
    InfiniteScrollDirective,
    LoaderComponent,
    PullToRefreshDirective,
  ],
  templateUrl: './clientes.component.html',
  styleUrl: './clientes.component.css',
})
export class ClientesComponent extends ClientesStore {}
