// UI de caixa — template, estilos e bindings. A lógica vive em caixa.store.ts.
import { Component } from '@angular/core';
import { DatePipe } from '@angular/common';
import { DataGridComponent } from '@shared/data-grid/data-grid.component';
import { ReactiveFormsModule } from '@angular/forms';
import { MatIconModule } from '@angular/material/icon';
import { num } from '@core/utils/num.utils';
import { FinNavComponent } from './fin-nav.component';
import { RouterLink } from '@angular/router';
import { DecimalPipe } from '@angular/common';
import { InfiniteScrollDirective, LoaderComponent } from '@shared/loaders';
import { FinCaixaStore } from './caixa.store';

@Component({
  selector: 'app-fin-caixa',
  imports: [
    FinNavComponent,
    DatePipe,
    DecimalPipe,
    ReactiveFormsModule,
    MatIconModule,
    RouterLink,
    DataGridComponent,
    InfiniteScrollDirective,
    LoaderComponent,
  ],
  templateUrl: './caixa.component.html',
  styleUrl: './caixa.component.css',
})
export class FinCaixaComponent extends FinCaixaStore {}
