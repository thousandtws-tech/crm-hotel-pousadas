// UI de kds — template, estilos e bindings. A lógica vive em kds.store.ts.
import { Component, inject } from '@angular/core';
import { DatePipe } from '@angular/common';
import { MatIconModule } from '@angular/material/icon';
import { KdsStore } from './kds.store';
import { RealtimeService } from '@core/services/realtime.service';

@Component({
  selector: 'app-kds',
  imports: [MatIconModule, DatePipe],
  providers: [KdsStore],
  templateUrl: './kds.component.html',
  styleUrl: './kds.component.css',
})
export class KdsComponent {
  protected readonly store = inject(KdsStore);
  protected readonly rt = inject(RealtimeService);}
