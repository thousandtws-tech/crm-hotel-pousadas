// UI de fin-nav — template, estilos e bindings. A lógica vive em fin-nav.store.ts.
import { Component, inject } from '@angular/core';
import { RouterLink, RouterLinkActive } from '@angular/router';
import { MatIconModule } from '@angular/material/icon';
import { FinNavStore } from './fin-nav.store';

@Component({
  selector: 'app-fin-nav',
  imports: [RouterLink, RouterLinkActive, MatIconModule],
  providers: [FinNavStore],
  templateUrl: './fin-nav.component.html',
  styleUrl: './fin-nav.component.css',
})
export class FinNavComponent {
  protected readonly store = inject(FinNavStore);
}
