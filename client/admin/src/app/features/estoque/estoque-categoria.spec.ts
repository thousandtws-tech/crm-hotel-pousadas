import { Component } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { EstoqueApi } from '@core/api/estoque.api';
import { ImpressorasApi } from '@core/api/impressoras.api';
import { ConfirmService } from '@core/services/confirm.service';
import { NotifyService } from '@core/services/notify.service';
import { RealtimeService } from '@core/services/realtime.service';
import { TourService } from '@core/services/tour.service';
import type { CategoriaEstoque, ItemEstoque } from '@core/models/estoque.models';
import { of, Subject } from 'rxjs';
import { EstoqueStore } from './estoque.store';
import { ExportacaoService } from '@core/services/exportacao.service';
import { relatorioEstoque } from './relatorio-estoque';

@Component({ template: '' })
class EstoqueTeste extends EstoqueStore {
  readonly linhas = this.filtrados;
  procurar(termo: string): void { this.busca.setValue(termo); }
}

it('exibe a categoria da linha sem esperar o cadastro de categorias e atualiza o fallback antigo', () => {
  const categorias = new Subject<CategoriaEstoque[]>();
  const base: ItemEstoque = {
    id: 1, nome: 'Café', idcategoria: 7, quantidade: 5, valor_unitario: '10.00',
    unidade: 'un', estoque_minimo: 0, eh_insumo: false, ativo: true,
    version: 1, criado_em: '', atualizado_em: '',
  };
  const itens = [
    { ...base, categoria_nome: 'Bebidas' },
    { ...base, id: 2, nome: 'Chá' },
    { ...base, id: 3, nome: 'Sabonete', idcategoria: null },
  ];

  TestBed.configureTestingModule({ providers: [
    { provide: ExportacaoService, useValue: {} },
    { provide: EstoqueApi, useValue: {
      listarItens: (page: number) => of({ items: itens.slice((page - 1) * 2, page * 2), page, per_page: 2, total: 3 }),
      listarCategorias: () => categorias,
      listarMovimentos: () => of({ items: [] }),
    } },
    { provide: ImpressorasApi, useValue: { listarImpressoras: () => of([]) } },
    { provide: ConfirmService, useValue: {} },
    { provide: NotifyService, useValue: {} },
    { provide: RealtimeService, useValue: { mudanca: () => 0 } },
    { provide: TourService, useValue: {} },
  ] });
  const fixture = TestBed.createComponent(EstoqueTeste);
  fixture.detectChanges();
  const c = fixture.componentInstance;

  expect(c.linhas().map(x => x.categoria_nome)).toEqual(['Bebidas', 'Categoria indisponível', 'Sem categoria']);
  categorias.next([{ id: 7, nome: 'Bebidas', ativo: true, version: 1, criado_em: '' }]);
  fixture.detectChanges();
  expect(c.linhas().map(x => x.categoria_nome)).toEqual(['Bebidas', 'Bebidas', 'Sem categoria']);
  c.procurar('Bebidas');
  expect(c.linhas().map(x => x.id)).toEqual([1, 2]);
  const pdf = relatorioEstoque(c.linhas(), 'Bebidas', true);
  expect(pdf.linhas).toHaveLength(2);
  expect(pdf.subtitulo).toContain('Bebidas');
  expect(pdf.resumo?.[3].valor).toBe('R$ 100,00');
  const baixo = relatorioEstoque([
    { ...base, quantidade: 0 },
    { ...base, quantidade: 1, estoque_minimo: 2, valor_unitario: '0.25' },
    { ...base, quantidade: 0, ativo: false },
  ], '', false);
  expect(baixo.resumo?.map(r => r.valor)).toEqual(['3', '1', '1', 'R$ 0,25']);
});

