// UI de pdv — template, estilos e bindings. A lógica vive em pdv.store.ts.
import { Component, ElementRef, viewChild, inject } from '@angular/core';
import { DatePipe } from '@angular/common';
import { ReactiveFormsModule } from '@angular/forms';
import { MatIconModule } from '@angular/material/icon';
import { num } from '@core/utils/num.utils';
import { PdvStore } from './pdv.store';
import { DataGridComponent } from '@shared/data-grid/data-grid.component';

@Component({
  selector: 'app-pdv',
  host: { '(document:keydown.escape)': 'store.fecharModais()' },
  imports: [DatePipe, ReactiveFormsModule, MatIconModule, DataGridComponent],
  providers: [PdvStore],
  templateUrl: './pdv.component.html',
  styleUrls: ['./pdv.component.css', './pdv.extra.css'],
})
export class PdvComponent {
  protected readonly store = inject(PdvStore);


  constructor() {
    this.store.vincular({ modalVoltar: this.modalVoltar });
  }
  protected readonly modalVoltar = viewChild<ElementRef<HTMLButtonElement>>('modalVoltar');
}
