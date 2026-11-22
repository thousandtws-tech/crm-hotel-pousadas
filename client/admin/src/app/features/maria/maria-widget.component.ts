// UI de maria-widget — template, estilos e bindings. A lógica vive em maria-widget.store.ts.
import { Component, CUSTOM_ELEMENTS_SCHEMA, inject } from '@angular/core';
import { MatIconModule } from '@angular/material/icon';
import { MariaWidgetStore } from './maria-widget.store';

@Component({
  selector: 'app-maria',
  imports: [MatIconModule],
  providers: [MariaWidgetStore],
  schemas: [CUSTOM_ELEMENTS_SCHEMA],
  templateUrl: './maria-widget.component.html',
  styleUrl: './maria-widget.component.css',
})
export class MariaWidgetComponent {
  protected readonly store = inject(MariaWidgetStore);
}
