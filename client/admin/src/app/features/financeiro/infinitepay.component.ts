import { CurrencyPipe, DecimalPipe } from '@angular/common';
import { Component, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { MatIconModule } from '@angular/material/icon';
import { toObservable, toSignal } from '@angular/core/rxjs-interop';
import { catchError, map, of, startWith, switchMap } from 'rxjs';
import { InfiniteApi } from '../../modules/infinitepay.component';
import { FinNavComponent } from './fin-nav.component';

const inicial = { busca: '', inicio: '', fim: '', metodo: '', status: '' };

@Component({
  selector: 'app-fin-infinitepay',
  imports: [FinNavComponent, FormsModule, CurrencyPipe, DecimalPipe, MatIconModule],
  templateUrl: './infinitepay.component.html',
  styleUrl: './infinitepay.component.css',
})
export class FinInfinitepayComponent {
  private readonly api = inject(InfiniteApi);
  readonly data = new Intl.DateTimeFormat('pt-BR', {
    dateStyle: 'short',
    timeStyle: 'short',
    timeZone: 'America/Sao_Paulo',
  });
  filtro = { ...inicial };
  readonly consulta = signal({ ...inicial, pagina: 1 });
  readonly resultado = toSignal(
    toObservable(this.consulta).pipe(
      switchMap((q) =>
        this.api.comprovantes(q).pipe(
          map((dados) => ({ estado: 'pronto' as const, dados })),
          startWith({ estado: 'carregando' as const }),
          catchError(() => of({ estado: 'erro' as const })),
        ),
      ),
    ),
  );
  buscar() {
    if (this.filtro.fim && this.filtro.inicio > this.filtro.fim) return;
    this.consulta.set({ ...this.filtro, busca: this.filtro.busca.trim(), pagina: 1 });
  }
  limpar() {
    this.filtro = { ...inicial };
    this.buscar();
  }
  pagina(n: number) {
    this.consulta.update((q) => ({ ...q, pagina: n }));
  }
  horario(valor: string | null) {
    return valor ? this.data.format(new Date(valor)) : '—';
  }
}
