// UI de shell — template, estilos e bindings. A lógica vive em shell.store.ts.
import { Component, inject } from '@angular/core';
import { RouterLink, RouterLinkActive, RouterOutlet } from '@angular/router';
import { MatIconModule } from '@angular/material/icon';
import { MariaWidgetComponent } from '@features/maria/maria-widget.component';
import { filter } from 'rxjs';
import { ShellStore } from './shell.store';
import { AuthStore } from '@core/services/auth.store';
import { RealtimeService } from '@core/services/realtime.service';
import { NotificacoesService } from '@core/services/notificacoes.service';

@Component({
  selector: 'app-shell',
  imports: [RouterOutlet, RouterLink, RouterLinkActive, MatIconModule, MariaWidgetComponent],
  providers: [ShellStore],
  templateUrl: './shell.component.html',
  styleUrl: './shell.component.css',
})
export class ShellComponent {
  protected readonly store = inject(ShellStore);
  protected readonly auth = inject(AuthStore);
  protected readonly rt = inject(RealtimeService);
  protected readonly notifs = inject(NotificacoesService);}
