// Lógica e estado de estoque — separada da camada de UI (estoque.component.ts).
// O componente herda os membros; templates e comportamento não mudam.
import { inject, computed, effect } from '@angular/core';
import { FormBuilder } from '@angular/forms';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { FormControl, Validators } from '@angular/forms';
import { EstoqueApi } from '@core/api/estoque.api';
import { ImpressorasApi } from '@core/api/impressoras.api';
import { num } from '@core/utils/num.utils';
import { Impressora } from '@core/models/estabelecimento.models';
import { CategoriaEstoque, ItemEstoque, ItemEstoqueInput, MovimentacaoInput, MovimentoView } from '@core/models/estoque.models';
import { NotifyService } from '@core/services/notify.service';
import { ConfirmService } from '@core/services/confirm.service';
import { RealtimeService } from '@core/services/realtime.service';
import { TourService } from '@core/services/tour.service';
import type { ColDef, ValueFormatterParams, ValueGetterParams } from 'ag-grid-community';
import { AcaoDef, AcoesCell, fmtDataHoraGrid, StatusChipCell, TextoSubCell } from '@shared/data-grid/grid-cells';

// -- página ---------------------------------------------------------------------------
import { patchState, signalStore, withComputed, withHooks, withMethods, withProps, withState } from '@ngrx/signals';

interface EstoqueState {
  modal: 'categorias' | null;
  drawerAberto: boolean;
  editandoItem: ItemEstoque | null;
  tentouSalvar: boolean;
  itens: ItemEstoque[];
  categorias: CategoriaEstoque[];
  impressoras: Impressora[];
  movimentos: MovimentoView[];
  entradaAdd: Record<number, number>;
  saidaAdd: Record<number, number>;
  saidaMotivo: Record<number, string>;
  carregando: boolean;
  termo: string;
  buscaFoco: boolean;
  apenasAtivos: boolean;
}

function categoriaNomeM(cats: { id: number; nome: string }[], id: number | null): string { return cats.find((c) => c.id === id)?.nome ?? "Sem categoria"; }
function correspondeTermoM(termo: string, cats: { id: number; nome: string }[], i: ItemEstoque): boolean { if (!termo) return true; return i.nome.toLowerCase().includes(termo) || categoriaNomeM(cats, i.idcategoria).toLowerCase().includes(termo); }

export const EstoqueStore = signalStore(
  withState<EstoqueState>({
    modal: null,
    drawerAberto: false,
    editandoItem: null,
    tentouSalvar: false,
    itens: [],
    categorias: [],
    impressoras: [],
    movimentos: [],
    entradaAdd: {},
    saidaAdd: {},
    saidaMotivo: {},
    carregando: true,
    termo: '',
    buscaFoco: false,
    apenasAtivos: false,
  }),
  withProps(() => {
      const fb = inject(FormBuilder);
    return {
      novaCategoria: new FormControl('', [Validators.required]),
      formItem: fb.nonNullable.group({
    nome: ['', Validators.required],
    idcategoria: [null as number | null],
    valor_unitario: [null as number | null],
    quantidade_inicial: [0],
    unidade: ['un'],
    estoque_minimo: [0],
    eh_insumo: [false],
  }),
      busca: new FormControl('', { nonNullable: true }),
      skel: [1, 2, 3, 4, 5],
      UNIDADES: ['un', 'kg', 'g', 'L', 'ml', 'cx', 'pct', 'lata', 'fardo'],
      num: num,
      colunasItens: undefined as unknown as ColDef<ItemEstoque>[] /* lateInit */,
      colunasMov: ([
    {
      headerName: 'Quando',
      field: 'criado_em',
      width: 140,
      valueFormatter: (p: ValueFormatterParams) => fmtDataHoraGrid(p.data?.criado_em),
    },
    { headerName: 'Item', field: 'item_nome', flex: 1.6, minWidth: 170 },
    {
      headerName: 'Tipo',
      field: 'tipo',
      width: 105,
      valueFormatter: (p: ValueFormatterParams) => (p.value === 'entrada' ? 'Entrada' : 'Saída'),
    },
    { headerName: 'Qtd', field: 'quantidade', width: 90, type: 'rightAligned' },
    { headerName: 'Funcionário', field: 'funcionario', flex: 1, minWidth: 140 },
    { headerName: 'Motivo', field: 'motivo', flex: 1.4, minWidth: 150 },
  ]) as ColDef<MovimentoView>[],
    };
  }),
  withComputed((store) => ({
    semEstoque: computed(
    () => store.itens().filter((i) => i.ativo && i.quantidade === 0).length,
  ),
  })),
  withComputed((store) => ({
    filtrados: computed(() =>
    store.itens().filter((i) => (!store.apenasAtivos() || i.ativo) && correspondeTermoM(store.termo(), store.categorias(), i)),
  ),
  })),
  withComputed((store) => ({
    filtradosAtivos: computed(() =>
    store.itens().filter((i) => i.ativo && correspondeTermoM(store.termo(), store.categorias(), i)),
  ),
  })),
  withComputed((store) => ({
    filtradosComSaldo: computed(() =>
    store.itens().filter((i) => i.ativo && i.quantidade > 0 && correspondeTermoM(store.termo(), store.categorias(), i)),
  ),
  })),
  withComputed((store) => ({
    entradasPendentes: computed(() => {
    const qs = Object.values(store.entradaAdd()).filter((q) => q > 0);
    return { itens: qs.length, total: qs.reduce((a, b) => a + b, 0) };
  }),
  })),
  withComputed((store) => ({
    saidasPendentes: computed(() => {
    const qs = Object.values(store.saidaAdd()).filter((q) => q > 0);
    return { itens: qs.length, total: qs.reduce((a, b) => a + b, 0) };
  }),
  })),
  withMethods(
    (store,
      rt = inject(RealtimeService),
      estoqueApi = inject(EstoqueApi),
      impressorasApi = inject(ImpressorasApi),
      notify = inject(NotifyService),
      tour = inject(TourService),
      confirm = inject(ConfirmService),
      fb = inject(FormBuilder),
    ) => {
      return {
        definirBuscaFoco(v: boolean): void {
                patchState(store, { buscaFoco: v });
              },
        alternarApenasAtivos(): void {
                patchState(store, { apenasAtivos: !store.apenasAtivos() });
              },

        /** Busca instantânea por nome do item ou da categoria. */
        correspondeTermo(i: ItemEstoque): boolean {
            const q = store.termo();
            if (!q) return true;
            return (
              i.nome.toLowerCase().includes(q) ||
              this.categoriaNome(i.idcategoria).toLowerCase().includes(q)
            );
          },
        carregar(): void {
            estoqueApi.listarItens(1, 200).subscribe({
              next: (p) => {
                patchState(store, { itens: p.items });
                patchState(store, { carregando: false });
              },
              error: (e) => {
                patchState(store, { carregando: false });
                notify.erro(e);
              },
            });
            estoqueApi.listarCategorias().subscribe({
              next: (c) => patchState(store, { categorias: c }),
              error: () => undefined,
            });
            impressorasApi.listarImpressoras().subscribe({
              next: (p) => patchState(store, { impressoras: p }),
              error: () => undefined,
            });
            estoqueApi.listarMovimentos(1, 50).subscribe({
              next: (p) => patchState(store, { movimentos: p.items }),
              error: () => undefined,
            });
          },
        categoriaNome(id: number | null): string {
            return store.categorias().find((c) => c.id === id)?.nome ?? 'Sem categoria';
          },
        setEntrada(id: number, e: Event): void {
            const v = Number((e.target as HTMLInputElement).value);
            patchState(store, { entradaAdd: ((m) => ({ ...m, [id]: v > 0 ? v : 0 }))(store.entradaAdd()) });
          },
        setSaida(id: number, e: Event): void {
            const v = Number((e.target as HTMLInputElement).value);
            patchState(store, { saidaAdd: ((m) => ({ ...m, [id]: v > 0 ? v : 0 }))(store.saidaAdd()) });
          },
        setMotivo(id: number, e: Event): void {
            const v = (e.target as HTMLInputElement).value;
            patchState(store, { saidaMotivo: ((m) => ({ ...m, [id]: v }))(store.saidaMotivo()) });
          },
        salvarEntrada(): void {
            const movs: MovimentacaoInput[] = Object.entries(store.entradaAdd())
              .filter(([, q]) => q > 0)
              .map(([id, q]) => ({
                iditem: Number(id),
                tipo: 'entrada' as const,
                quantidade: q,
                motivo: 'Entrada de estoque',
              }));
            if (!movs.length) {
              notify.erroMsg('Informe a quantidade a adicionar em ao menos um item.');
              return;
            }
            this.enviarMovimentos(movs, 'Entrada registrada.');
          },
        salvarSaida(): void {
            const motivos = store.saidaMotivo();
            const movs: MovimentacaoInput[] = Object.entries(store.saidaAdd())
              .filter(([, q]) => q > 0)
              .map(([id, q]) => ({
                iditem: Number(id),
                tipo: 'saida' as const,
                quantidade: q,
                motivo: motivos[Number(id)] || undefined,
              }));
            if (!movs.length) {
              notify.erroMsg('Informe a quantidade a retirar em ao menos um item.');
              return;
            }
            this.enviarMovimentos(movs, 'Saída registrada.');
          },
        enviarMovimentos(movs: MovimentacaoInput[], msg: string): void {
            estoqueApi.movimentar(movs).subscribe({
              next: () => {
                notify.ok(msg);
                patchState(store, { entradaAdd: {} });
                patchState(store, { saidaAdd: {} });
                patchState(store, { saidaMotivo: {} });
                this.carregar();
              },
              error: (e) => notify.erro(e),
            });
          },
        onEsc(): void {
            if (tour.ativo()) return;
            if (store.drawerAberto()) this.fecharDrawer();
            else if (store.modal()) this.fecharModal();
          },
        fecharDrawer(): void {
            patchState(store, { drawerAberto: false });
            patchState(store, { editandoItem: null });
            document.body.style.overflow = '';
          },
        fecharModal(): void {
            patchState(store, { modal: null });
          },
        invalido(ctrl: string): boolean {
            const c = store.formItem.get(ctrl);
            return !!c && c.invalid && (c.touched || store.tentouSalvar());
          },
        abrirItem(item?: ItemEstoque): void {
            patchState(store, { editandoItem: item ?? null });
            patchState(store, { tentouSalvar: false });
            if (item) {
              store.formItem.patchValue({
                nome: item.nome,
                idcategoria: item.idcategoria,
                valor_unitario: item.valor_unitario !== null ? Number(item.valor_unitario) : null,
                quantidade_inicial: 0,
                unidade: item.unidade || 'un',
                estoque_minimo: item.estoque_minimo || 0,
                eh_insumo: item.eh_insumo,
              });
            } else {
              store.formItem.reset({
                nome: '',
                idcategoria: null,
                valor_unitario: null,
                quantidade_inicial: 0,
                unidade: 'un',
                estoque_minimo: 0,
                eh_insumo: false,
              });
            }
            patchState(store, { drawerAberto: true });
            document.body.style.overflow = 'hidden';
            setTimeout(() => document.getElementById('it-nome')?.focus(), 260);
          },
        salvarItem(): void {
            if (store.formItem.invalid) {
              patchState(store, { tentouSalvar: true });
              notify.aviso('Revise os campos destacados.');
              setTimeout(
                () => document.querySelector('.drawer .inval')?.scrollIntoView({ block: 'center' }),
                60,
              );
              return;
            }
            const v = store.formItem.getRawValue();
            const input: ItemEstoqueInput = {
              nome: v.nome,
              idcategoria: v.idcategoria,
              valor_unitario: v.valor_unitario,
              quantidade_inicial: v.quantidade_inicial || undefined,
              unidade: v.unidade || 'un',
              estoque_minimo: v.estoque_minimo || 0,
              eh_insumo: v.eh_insumo,
              version: store.editandoItem()?.version,
            };
            const item = store.editandoItem();
            const op = item
              ? estoqueApi.atualizarItem(item.id, input)
              : estoqueApi.criarItem(input);
            op.subscribe({
              next: () => {
                notify.ok(item ? 'Item atualizado.' : 'Item cadastrado.');
                this.fecharDrawer();
                this.carregar();
              },
              error: (e) => notify.erro(e),
            });
          },
        abrirCategorias(): void {
            patchState(store, { modal: 'categorias' });
          },
        criarCategoriaModal(): void {
            const nome = store.novaCategoria.value?.trim();
            if (!nome) return;
            estoqueApi.criarCategoria(nome).subscribe({
              next: () => {
                store.novaCategoria.reset();
                this.carregar();
              },
              error: (e) => notify.erro(e),
            });
          },
        /** Roteamento KOT — envia tickets de produção da categoria à impressora. */
        rotearCategoria(c: CategoriaEstoque, impressoraId: number | null): void {
            estoqueApi.rotaCategoria(c.id, impressoraId).subscribe({
              next: () => {
                this.carregar();
                notify.ok(impressoraId ? 'Categoria roteada.' : 'Roteamento removido.');
              },
              error: (e) => notify.erro(e),
            });
          },
        statusItem(i: ItemEstoque, ativo: boolean): void {
            estoqueApi.statusItem(i.id, ativo).subscribe({
              next: () => this.carregar(),
              error: (e) => notify.erro(e),
            });
          },
        imprimirEtiqueta(i: ItemEstoque): void {
            impressorasApi.etiquetaItem(i.id).subscribe({
              next: () => notify.ok(`Etiqueta de "${i.nome}" enviada.`),
              error: (e) => notify.erro(e),
            });
          },
        async excluirItem(i: ItemEstoque): Promise<void> {
            const ok = await confirm.perguntar(
              `Excluir o item ${i.nome}? Todo o histórico de movimentações será apagado.`,
              { titulo: 'Excluir item', confirmar: 'Excluir' },
            );
            if (!ok) return;
            estoqueApi.excluirItem(i.id).subscribe({
              next: (r) => {
                notify.ok(r.mensagem);
                this.carregar();
              },
              error: (e) => notify.erro(e),
            });
          },
        statusCategoria(c: CategoriaEstoque, ativo: boolean): void {
            estoqueApi.statusCategoria(c.id, ativo).subscribe({
              next: () => this.carregar(),
              error: (e) => notify.erro(e),
            });
          },
        async excluirCategoria(c: CategoriaEstoque): Promise<void> {
            const ok = await confirm.perguntar(`Excluir a categoria ${c.nome}?`, {
              titulo: 'Excluir categoria',
              confirmar: 'Excluir',
            });
            if (!ok) return;
            estoqueApi.excluirCategoria(c.id).subscribe({
              next: () => {
                notify.ok('Categoria excluída.');
                this.carregar();
              },
              error: (e) => notify.erro(e),
            });
          },
        /** Tour guiado da tela (driver.js) — abre até o drawer de cadastro. */
        iniciarTour(): void {
            tour.iniciar(
              [
                {
                  popover: {
                    title: 'Bem-vindo à tela de Estoque!',
                    description:
                      'Este tour rápido mostra cada parte da tela. Avance com <b>Próximo</b> ' +
                      'e feche a qualquer momento no ✕ ou pela tecla Esc.',
                  },
                },
                {
                  element: '#tour-busca',
                  popover: {
                    title: 'Busca rápida',
                    description:
                      'Filtre por <b>nome do item</b> ou <b>categoria</b> — vale para a ' +
                      'lista e também para as abas de Entrada e Saída.',
                    side: 'bottom',
                  },
                },
                {
                  element: '#tour-ativos',
                  popover: {
                    title: 'Somente ativos',
                    description:
                      'Ligado, a aba Itens mostra apenas itens ativos. Desligado, ' + 'aparecem todos.',
                    side: 'bottom',
                  },
                },
                {
                  element: '#tour-categorias',
                  popover: {
                    title: 'Categorias e impressoras',
                    description:
                      'Aqui você cria as <b>categorias</b> e escolhe para qual ' +
                      '<b>impressora</b> sai o ticket de produção de cada uma.',
                    side: 'bottom',
                  },
                },
                {
                  element: '#tour-novo',
                  popover: {
                    title: 'Novo item',
                    description:
                      'Clique aqui para cadastrar um produto. Um painel abre à direita ' +
                      '— vou abrir para você ver!',
                    side: 'bottom',
                    onNextClick: () => {
                      this.abrirItem();
                      setTimeout(() => tour.avancar(), 420);
                    },
                  },
                },
                {
                  element: '.drawer',
                  popover: {
                    title: 'Painel de cadastro',
                    description:
                      'Informe o <b>nome</b>, a categoria, o valor unitário e a ' +
                      'quantidade inicial. Conclua em <b>Cadastrar item</b> no rodapé.',
                    side: 'left',
                    onNextClick: () => {
                      this.fecharDrawer();
                      setTimeout(() => tour.avancar(), 120);
                    },
                    onPrevClick: () => {
                      this.fecharDrawer();
                      tour.voltar();
                    },
                  },
                },
                {
                  element: '#tour-abas',
                  popover: {
                    title: 'Abas de trabalho',
                    description:
                      '<b>Itens</b> lista tudo · <b>Entrada</b> soma ao estoque · ' +
                      '<b>Saída</b> retira com motivo · <b>Movimentações</b> mostra o histórico.',
                    side: 'bottom',
                  },
                },
                {
                  element: '#tour-tabela',
                  popover: {
                    title: 'Lista de itens',
                    description:
                      'Cada linha mostra nome, categoria, quantidade (o selo ' +
                      '<b>sem estoque</b> avisa quando zera), preço e status.',
                    side: 'top',
                  },
                },
                {
                  element: 'tr.est-row .st-chip',
                  skipMissingElement: true,
                  popover: {
                    title: 'Ativar / desativar',
                    description:
                      'Clique no selo para mudar o status entre <b>Ativo</b> e ' +
                      '<b>Inativo</b>. Itens inativos somem das Entradas e Saídas.',
                    side: 'top',
                  },
                },
                {
                  element: 'tr.est-row .est-acoes',
                  skipMissingElement: true,
                  popover: {
                    title: 'Ações do item',
                    description:
                      '<b>Etiqueta</b> imprime a etiqueta · <b>lápis</b> edita os dados · ' +
                      '<b>lixeira</b> exclui o item — sempre com confirmação.',
                    side: 'left',
                  },
                },
                {
                  popover: {
                    title: 'Pronto!',
                    description:
                      'Você já conhece a tela de Estoque. Para rever, clique em ' +
                      '<b>Tutorial</b> no topo a qualquer momento.',
                  },
                },
              ],
              () => {
                if (store.drawerAberto()) this.fecharDrawer();
              },
            );
          },
      };
    },
  ),
  withHooks({
    onInit(store,
        rt = inject(RealtimeService)) {
      
      // -- AG Grid -----------------------------------------------------------------
      store.colunasItens = [
    { headerName: 'Item', field: 'nome', flex: 1.8, minWidth: 180 },
    {
      headerName: 'Categoria',
      flex: 1,
      minWidth: 130,
      valueGetter: (p: ValueGetterParams) => store.categoriaNome(p.data?.idcategoria ?? null),    },
    {
      headerName: 'Quantidade',
      field: 'quantidade',
      width: 130,
      type: 'rightAligned',
      cellRenderer: TextoSubCell,
      cellRendererParams: {
        titulo: (i: ItemEstoque) => `${i.quantidade} ${i.unidade}`,
        sub: (i: ItemEstoque) => (i.quantidade === 0 ? 'sem estoque' : ''),
      },
    },
    {
      headerName: 'Preço unitário',
      field: 'valor_unitario',
      width: 140,
      type: 'rightAligned',
      valueFormatter: (p: ValueFormatterParams) =>
        p.data?.valor_unitario != null
          ? `R$ ${num(p.data.valor_unitario).toLocaleString('pt-BR', { minimumFractionDigits: 2 })}`
          : '—',
    },
    {
      headerName: 'Status',
      field: 'ativo',
      width: 110,
      cellRenderer: StatusChipCell,
      cellRendererParams: {
        rotulo: (i: ItemEstoque) => (i.ativo ? 'Ativo' : 'Inativo'),
        tom: (i: ItemEstoque) => (i.ativo ? 'ok' : 'neutro'),
        onClick: (i: ItemEstoque) => store.statusItem(i, !i.ativo),
      },
    },
    {
      headerName: 'Ações',
      width: 130,
      sortable: false,
      filter: false,
      resizable: false,
      cellRenderer: AcoesCell,
      cellRendererParams: {
        acoes: (): AcaoDef<ItemEstoque>[] => [
          { icone: 'sell', titulo: 'Imprimir etiqueta', onClick: (i) => store.imprimirEtiqueta(i) },
          { icone: 'edit', titulo: 'Editar', onClick: (i) => store.abrirItem(i) },
          {
            icone: 'delete',
            titulo: 'Excluir',
            classe: 'perigo',
            onClick: (i) => store.excluirItem(i),
          },
        ],
      },
    },
  ];
      let ultimo = -1;
          effect(() => {
            const v = rt.mudanca('estoque', 'movimento_estoque', 'categoria_estoque');
            if (ultimo < 0) {
              ultimo = v;
              return;
            }
            if (v !== ultimo) {
              ultimo = v;
              store.carregar();
            }
          });
          store.busca.valueChanges
            .pipe(takeUntilDestroyed())
            .subscribe((v) => patchState(store, { termo: v.trim().toLowerCase() }));
      store.carregar();
    },
  }),
);
export type EstoqueStore = InstanceType<typeof EstoqueStore>;
