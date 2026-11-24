// UI de orçamentos — template, estilos e bindings. A lógica vive em orcamentos.store.ts.
import { Component } from '@angular/core';
import { MatIconModule } from '@angular/material/icon';
import { DateInputComponent } from '@shared/components/date-input/date-input.component';
import {
  ButtonLoadingDirective,
  LoaderComponent,
  PullToRefreshDirective,
} from '@shared/loaders';
import { OrcamentosStore } from './orcamentos.store';

@Component({
  selector: 'app-orcamentos',
  imports: [MatIconModule, DateInputComponent, LoaderComponent, ButtonLoadingDirective, PullToRefreshDirective],
  templateUrl: './orcamentos.component.html',
  styleUrl: './orcamentos.component.css',
})
export class OrcamentosComponent extends OrcamentosStore {}
