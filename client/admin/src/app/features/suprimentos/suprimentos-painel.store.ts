import { computed, Directive, inject, signal } from '@angular/core';
import { toObservable, toSignal } from '@angular/core/rxjs-interop';
import { catchError, forkJoin, map, of, startWith, switchMap } from 'rxjs';
import { ComprasApi } from '@core/api/compras.api';
import { EstoqueApi } from '@core/api/estoque.api';
import { RealtimeService } from '@core/services/realtime.service';

@Directive()
export abstract class SuprimentosPainelStore {
  private readonly estoqueApi = inject(EstoqueApi);
  private readonly comprasApi = inject(ComprasApi);
  private readonly rt = inject(RealtimeService);

  private readonly atualizarEstoque = signal(0);
  private readonly atualizarCompras = signal(0);
  protected readonly limite = signal(6);

  private readonly versaoEstoque = computed(
    () => this.rt.mudanca('estoque') + this.atualizarEstoque(),
  );
  private readonly versaoCompras = computed(
    () => this.rt.mudanca('compra_pedido') + this.atualizarCompras(),
  );

  protected readonly reposicao = toSignal(
    toObservable(this.versaoEstoque).pipe(
      switchMap(() =>
        this.estoqueApi.alertasEstoque().pipe(
          map((itens) => {
            const priorizados = itens
              .map((i) => ({
                ...i,
                cobertura: i.estoque_minimo > 0 ? Math.max(0, i.quantidade / i.estoque_minimo) : 0,
                falta: Math.max(0, i.estoque_minimo - i.quantidade),
              }))
              .sort((a, b) => a.cobertura - b.cobertura || a.nome.localeCompare(b.nome, 'pt-BR'));
            return {
              estado: 'pronto' as const,
              itens: priorizados,
              semSaldo: priorizados.filter((i) => i.quantidade <= 0).length,
            };
          }),
          startWith({ estado: 'carregando' } as const),
          catchError(() => of({ estado: 'erro' } as const)),
        ),
      ),
    ),
    { initialValue: { estado: 'carregando' } as const },
  );

  protected readonly compras = toSignal(
    toObservable(this.versaoCompras).pipe(
      switchMap(() =>
        forkJoin({
          pendentes: this.comprasApi.listarPedidos({ status: 'pendente', pagina: 1 }),
          parciais: this.comprasApi.listarPedidos({ status: 'parcial', pagina: 1 }),
        }).pipe(
          map(({ pendentes, parciais }) => ({
            estado: 'pronto' as const,
            total: pendentes.total + parciais.total,
            pendentes: pendentes.total,
            parciais: parciais.total,
          })),
          startWith({ estado: 'carregando' } as const),
          catchError(() => of({ estado: 'erro' } as const)),
        ),
      ),
    ),
    { initialValue: { estado: 'carregando' } as const },
  );

  protected readonly filtro = signal<'todos' | 'zero' | 'baixo'>('todos');
  protected readonly filtrados = computed(() => {
    const saldo = this.reposicao();
    const filtro = this.filtro();
    if (saldo.estado !== 'pronto') return [];
    return saldo.itens.filter(
      (item) =>
        filtro === 'todos' || (filtro === 'zero' ? item.quantidade <= 0 : item.quantidade > 0),
    );
  });

  protected selecionar(filtro: 'todos' | 'zero' | 'baixo'): void {
    this.filtro.set(filtro);
    this.limite.set(6);
  }

  protected tentarNovamente(area: 'estoque' | 'compras'): void {
    const versao = area === 'estoque' ? this.atualizarEstoque : this.atualizarCompras;
    versao.update((v) => v + 1);
  }

  protected verMais(): void {
    this.limite.update((l) => l + 6);
  }
}
