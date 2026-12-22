// UI de pdv — template, estilos e bindings. A lógica vive em pdv.store.ts.
import { Component, computed, ElementRef, viewChild } from '@angular/core';
import { DatePipe } from '@angular/common';
import { ReactiveFormsModule } from '@angular/forms';
import { MatIconModule } from '@angular/material/icon';
import { RouterLink, RouterLinkActive, RouterOutlet } from '@angular/router';
import { PdvStore } from './pdv.store';
import { DataGridComponent } from '@shared/data-grid/data-grid.component';

import { InfinitepayComponent } from '../../modules/infinitepay.component';
@Component({
  selector: 'app-pdv',
  host: { '(document:keydown.escape)': 'fecharModais()' },
  imports: [InfinitepayComponent, DatePipe, ReactiveFormsModule, MatIconModule, RouterLink, RouterLinkActive, RouterOutlet, DataGridComponent],
  templateUrl: './pdv.component.html',
  styleUrls: ['./pdv.component.css', './pdv.extra.css'],
})
export class PdvComponent extends PdvStore {
  protected readonly contagemMesas = computed(() => {
    const mesas = this.mesasAtivas();
    const ocupadas = mesas.filter((m) => m.idcomanda !== null).length;
    return { livres: mesas.length - ocupadas, ocupadas };
  });

  protected override readonly modalVoltar = viewChild<ElementRef<HTMLButtonElement>>('modalVoltar');
}
