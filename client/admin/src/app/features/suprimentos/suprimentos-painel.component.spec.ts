import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { of } from 'rxjs';
import { expect, it } from 'vitest';
import { ComprasApi } from '@core/api/compras.api';
import { EstoqueApi } from '@core/api/estoque.api';
import { RealtimeService } from '@core/services/realtime.service';
import { SuprimentosPainelComponent } from './suprimentos-painel.component';

async function renderizar(total: number) {
  TestBed.configureTestingModule({
    imports: [SuprimentosPainelComponent],
    providers: [
      provideRouter([]),
      { provide: RealtimeService, useValue: { mudanca: () => 0 } },
      { provide: ComprasApi, useValue: { listarPedidos: () => of({ total }) } },
      {
        provide: EstoqueApi,
        useValue: {
          alertasEstoque: () =>
            of([
              { id: 1, nome: 'Sabão', quantidade: 5, estoque_minimo: 10, unidade: 'kg' },
              { id: 2, nome: 'Água', quantidade: 0, estoque_minimo: 2, unidade: 'L' },
            ]),
        },
      },
    ],
  });
  const fixture = TestBed.createComponent(SuprimentosPainelComponent);
  fixture.detectChanges();
  await fixture.whenStable();
  fixture.detectChanges();
  return { fixture, root: fixture.nativeElement as HTMLElement };
}

it('prioriza itens sem saldo e filtra os alertas', async () => {
  const { fixture, root } = await renderizar(2);
  const nomes = () => Array.from(root.querySelectorAll('.item > strong'), (el) => el.textContent);
  expect(nomes()).toEqual(['Água', 'Sabão']);
  expect(root.querySelector('.anel strong')?.textContent).toBe('4');
  root.querySelector<HTMLButtonElement>('[data-grupo=baixo]')!.click();
  fixture.detectChanges();
  expect(nomes()).toEqual(['Sabão']);
  expect(root.querySelector<HTMLElement>('.barra i')?.style.width).toBe('50%');
  root.querySelector<HTMLButtonElement>('[data-grupo=zero]')!.click();
  fixture.detectChanges();
  expect(nomes()).toEqual(['Água']);
});

it('omite o gráfico quando não há pedidos', async () => {
  const { root } = await renderizar(0);
  expect(root.querySelector('.anel')).toBeNull();
  expect(root.textContent).toContain('Nenhuma entrega em aberto');
});
