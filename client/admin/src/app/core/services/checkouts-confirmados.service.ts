import { Service, computed, inject, signal } from '@angular/core';
import { Subject } from 'rxjs';
import { AuthStore } from './auth.store';
import { Reserva } from '@core/models/reservas.models';

@Service()
export class CheckoutsConfirmadosService {
  private readonly auth = inject(AuthStore);
  private readonly recentes = signal<{ usuario: number; ids: ReadonlySet<number> } | null>(null);
  private readonly eventos = new Subject<void>();
  readonly confirmado$ = this.eventos.asObservable();
  readonly ids = computed<ReadonlySet<number>>(() => {
    const sessao = this.recentes();
    return sessao && sessao.usuario === this.auth.user()?.id ? sessao.ids : new Set<number>();
  });

  confirmar(reserva: Reserva | undefined, id: number, usuario: number | undefined): void {
    if (!reserva || reserva.id !== id || reserva.status !== 'f' ||
        usuario === undefined || usuario !== this.auth.user()?.id) return;
    const ids = new Set([...this.ids(), id]);
    if (ids.size > 100) ids.delete(ids.values().next().value!);
    this.recentes.set({ usuario, ids });
    this.eventos.next();
  }
}
