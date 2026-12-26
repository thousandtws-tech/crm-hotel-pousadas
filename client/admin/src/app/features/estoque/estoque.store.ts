// Lógica e estado de estoque — separada da camada de UI (estoque.component.ts).
// O componente herda os membros; templates e comportamento não mudam.
import { inject, signal, computed, OnInit, effect, Directive, DestroyRef } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { EMPTY, expand, reduce } from 'rxjs';
import { relatorioEstoque } from './relatorio-estoque';
import { ExportacaoService } from '@core/services/exportacao.service';
import { FormBuilder, FormControl, Validators } from '@angular/forms';
import { EstoqueApi } from '@core/api/estoque.api';
import { ImpressorasApi } from '@core/api/impressoras.api';
import { num } from '@core/utils/num.utils';
import { Impressora } from '@core/models/estabelecimento.models';
import {
  CategoriaEstoque,
  ItemEstoque,
  ItemEstoqueInput,
  MovimentacaoInput,
  MovimentoView,
} from '@core/models/estoque.models';
import { NotifyService } from '@core/services/notify.service';
import { ConfirmService } from '@core/services/confirm.service';
import { RealtimeService } from '@core/services/realtime.service';
import { TourService } from '@core/services/tour.service';
import type { ColDef } from 'ag-grid-community';
import {
  AcaoDef,
  AcoesCell,
  fmtDataHoraGrid,
  StatusChipCell,
  TextoSubCell,
} from '@shared/data-grid/grid-cells';

// -- página ---------------------------------------------------------------------------

@Directive()
export abstract class EstoqueStore implements OnInit {
  private readonly rt = inject(RealtimeService);

  constructor() {
    let ultimo = -1;
    effect(() => {
      const v = this.rt.mudanca('estoque', 'movimento_estoque', 'categoria_estoque');
      if (ultimo < 0) {
        ultimo = v;
        return;
      }
      if (v !== ultimo) {
        ultimo = v;
        this.carregar();
      }
    });
    this.busca.valueChanges
      .pipe(takeUntilDestroyed())
      .subscribe((v) => this.termo.set(v.trim().toLowerCase()));
  }
  private readonly destroyRef = inject(DestroyRef);
  private readonly estoqueApi = inject(EstoqueApi);
  private readonly impressorasApi = inject(ImpressorasApi);
  private readonly notify = inject(NotifyService);
  private readonly exportacao = inject(ExportacaoService);
  protected readonly gerandoPdf = signal(false);

  protected async gerarPdf(): Promise<void> {
    const itens = this.filtrados();
    if (this.gerandoPdf() || this.carregando() || this.erroItens() || !itens.length) return;
    this.gerandoPdf.set(true);
    try {
      const cfg = relatorioEstoque(itens, this.busca.value.trim(), this.apenasAtivos());
      await this.exportacao.pdf(cfg);
    } catch {
      this.notify.erroMsg('Não foi possível gerar o PDF do estoque. Tente novamente.');
    } finally {
      this.gerandoPdf.set(false);
    }
  }
  private readonly tour = inject(TourService);
  private readonly confirm = inject(ConfirmService);
  private readonly fb = inject(FormBuilder);

  protected readonly modal = signal<'categorias' | null>(null);
  protected readonly drawerAberto = signal(false);
  protected readonly editandoItem = signal<ItemEstoque | null>(null);
  /** Marca a 1ª tentativa de salvar — exibe os erros inline daí em diante. */
  protected readonly tentouSalvar = signal(false);
  protected readonly novaCategoria = new FormControl('', [Validators.required]);
  protected readonly formItem = this.fb.nonNullable.group({
    nome: ['', Validators.required],
    idcategoria: [null as number | null],
    valor_unitario: [null as number | null],
    quantidade_inicial: [0],
    unidade: ['un'],
    estoque_minimo: [0],
    eh_insumo: [false],
  });

  protected readonly itens = signal<ItemEstoque[]>([]);
  protected readonly categorias = signal<CategoriaEstoque[]>([]);
  protected readonly impressoras = signal<Impressora[]>([]);
  protected readonly movimentos = signal<MovimentoView[]>([]);
  protected readonly entradaAdd = signal<Record<number, number>>({});
  protected readonly saidaAdd = signal<Record<number, number>>({});
  protected readonly saidaMotivo = signal<Record<number, string>>({});
  protected readonly carregando = signal(true);
  protected readonly itensProntos = signal(false);
  protected readonly erroItens = signal(false);
  protected readonly carregandoMovimentos = signal(true);
  protected readonly movimentosProntos = signal(false);
  protected readonly erroMovimentos = signal(false);
  protected readonly busca = new FormControl('', { nonNullable: true });
  /** Termo da busca já normalizado — alimenta o filtro instantâneo. */
  protected readonly termo = signal('');
  protected readonly buscaFoco = signal(false);
  protected readonly apenasAtivos = signal(false);
  /** Linhas fantasma exibidas enquanto a lista carrega. */
  protected readonly skel = [1, 2, 3, 4, 5];
  protected readonly UNIDADES = ['un', 'kg', 'g', 'L', 'ml', 'cx', 'pct', 'lata', 'fardo'];
  protected readonly num = num;

  // -- AG Grid -----------------------------------------------------------------
  protected readonly colunasItens: ColDef<ItemEstoque>[] = [
    { headerName: 'Item', field: 'nome', flex: 1.8, minWidth: 180 },
    {
      headerName: 'Categoria',
      flex: 1,
      minWidth: 130,
      field: 'categoria_nome',
    },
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
      valueFormatter: (p) =>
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
        onClick: (i: ItemEstoque) => this.statusItem(i, !i.ativo),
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
          { icone: 'sell', titulo: 'Imprimir etiqueta', onClick: (i) => this.imprimirEtiqueta(i) },
          { icone: 'edit', titulo: 'Editar', onClick: (i) => this.abrirItem(i) },
          {
            icone: 'delete',
            titulo: 'Excluir',
            classe: 'perigo',
            onClick: (i) => this.excluirItem(i),
          },
        ],
      },
    },
  ];

  protected readonly colunasMov: ColDef<MovimentoView>[] = [
    {
      headerName: 'Quando',
      field: 'criado_em',
      width: 140,
      valueFormatter: (p) => fmtDataHoraGrid(p.data?.criado_em),
    },
    { headerName: 'Item', field: 'item_nome', flex: 1.6, minWidth: 170 },
    {
      headerName: 'Tipo',
      field: 'tipo',
      width: 105,
      valueFormatter: (p) => (p.value === 'entrada' ? 'Entrada' : 'Saída'),
    },
    { headerName: 'Qtd', field: 'quantidade', width: 90, type: 'rightAligned' },
    { headerName: 'Funcionário', field: 'funcionario', flex: 1, minWidth: 140 },
    { headerName: 'Motivo', field: 'motivo', flex: 1.4, minWidth: 150 },
  ];

  /** Itens ativos sem saldo — selo dourado de alerta no cabeçalho. */
  protected readonly semEstoque = computed(
    () => this.itens().filter((i) => i.ativo && i.quantidade === 0).length,
  );

  /** Busca instantânea por nome do item ou da categoria. */
  private correspondeTermo(i: ItemEstoque): boolean {
    const q = this.termo();
    if (!q) return true;
    return (
      i.nome.toLowerCase().includes(q) ||
      this.categoriaNome(i).toLowerCase().includes(q)
    );
  }

  /** Aba Itens — aplica também o toggle "Somente ativos". */
  protected readonly filtrados = computed(() =>
    this.itens()
      .filter((i) => (!this.apenasAtivos() || i.ativo) && this.correspondeTermo(i))
      .map((i) => ({ ...i, categoria_nome: this.categoriaNome(i) })),
  );
  /** Aba Entrada — só itens ativos que combinam com a busca. */
  protected readonly filtradosAtivos = computed(() =>
    this.itens().filter((i) => i.ativo && this.correspondeTermo(i)),
  );
  /** Aba Saída — só itens ativos com saldo que combinam com a busca. */
  protected readonly filtradosComSaldo = computed(() =>
    this.itens().filter((i) => i.ativo && i.quantidade > 0 && this.correspondeTermo(i)),
  );

  /** Resumo da entrada pendente: quantos itens e quantas unidades serão lançados. */
  protected readonly entradasPendentes = computed(() => {
    const qs = Object.values(this.entradaAdd()).filter((q) => q > 0);
    return { itens: qs.length, total: qs.reduce((a, b) => a + b, 0) };
  });

  /** Resumo da saída pendente. */
  protected readonly saidasPendentes = computed(() => {
    const qs = Object.values(this.saidaAdd()).filter((q) => q > 0);
    return { itens: qs.length, total: qs.reduce((a, b) => a + b, 0) };
  });

  ngOnInit(): void {
    this.carregar();
  }

  private seqCarga = 0;

  carregar(): void {
    const seq = ++this.seqCarga;
    this.carregando.set(true);
    this.erroItens.set(false);
    this.estoqueApi.listarItens(1, 200).pipe(
      expand((p, indice) => {
        if (!Array.isArray(p?.items) || (p.page != null && p.page !== indice + 1)) {
          throw new Error('Página de estoque inválida');
        }
        if (seq !== this.seqCarga || !(p.page * p.per_page < p.total)) return EMPTY;
        if (!p.items.length) throw new Error('Página de estoque vazia');
        return this.estoqueApi.listarItens(p.page + 1, 200);
      }),
      reduce((itens, p) => itens.concat(p.items), [] as ItemEstoque[]),
      takeUntilDestroyed(this.destroyRef),
    ).subscribe({
      next: (itens) => {
        if (seq !== this.seqCarga) return;
        this.carregando.set(false);
        this.itens.set(itens);
        this.itensProntos.set(true);
      },
      error: () => {
        if (seq !== this.seqCarga) return;
        this.carregando.set(false);
        this.erroItens.set(true);
      },
    });
    this.estoqueApi.listarCategorias().pipe(takeUntilDestroyed(this.destroyRef)).subscribe({
      next: (c) => { if (seq === this.seqCarga) this.categorias.set(c); },
      error: () => undefined,
    });
    this.impressorasApi.listarImpressoras().pipe(takeUntilDestroyed(this.destroyRef)).subscribe({
      next: (p) => { if (seq === this.seqCarga) this.impressoras.set(p); },
      error: () => undefined,
    });
    this.carregarMovimentos();
  }

  private seqMovimentos = 0;

  carregarMovimentos(): void {
    const seq = ++this.seqMovimentos;
    this.carregandoMovimentos.set(true);
    this.erroMovimentos.set(false);
    this.estoqueApi.listarMovimentos(1, 50).pipe(takeUntilDestroyed(this.destroyRef)).subscribe({
      next: (p) => {
        if (seq !== this.seqMovimentos) return;
        this.carregandoMovimentos.set(false);
        if (!Array.isArray(p?.items)) {
          this.erroMovimentos.set(true);
          return;
        }
        this.movimentos.set(p.items);
        this.movimentosProntos.set(true);
      },
      error: () => {
        if (seq !== this.seqMovimentos) return;
        this.carregandoMovimentos.set(false);
        this.erroMovimentos.set(true);
      },
    });
  }

  categoriaNome(item: ItemEstoque): string {
    if (item.idcategoria === null) return 'Sem categoria';
    return item.categoria_nome ??
      this.categorias().find((c) => c.id === item.idcategoria)?.nome ??
      'Categoria indisponível';
  }

  setEntrada(id: number, e: Event): void {
    const v = Number((e.target as HTMLInputElement).value);
    this.entradaAdd.update((m) => ({ ...m, [id]: v > 0 ? v : 0 }));
  }

  setSaida(id: number, e: Event): void {
    const v = Number((e.target as HTMLInputElement).value);
    this.saidaAdd.update((m) => ({ ...m, [id]: v > 0 ? v : 0 }));
  }

  setMotivo(id: number, e: Event): void {
    const v = (e.target as HTMLInputElement).value;
    this.saidaMotivo.update((m) => ({ ...m, [id]: v }));
  }

  salvarEntrada(): void {
    const movs: MovimentacaoInput[] = Object.entries(this.entradaAdd())
      .filter(([, q]) => q > 0)
      .map(([id, q]) => ({
        iditem: Number(id),
        tipo: 'entrada' as const,
        quantidade: q,
        motivo: 'Entrada de estoque',
      }));
    if (!movs.length) {
      this.notify.erroMsg('Informe a quantidade a adicionar em ao menos um item.');
      return;
    }
    this.enviarMovimentos(movs, 'Entrada registrada.');
  }

  salvarSaida(): void {
    const motivos = this.saidaMotivo();
    const movs: MovimentacaoInput[] = Object.entries(this.saidaAdd())
      .filter(([, q]) => q > 0)
      .map(([id, q]) => ({
        iditem: Number(id),
        tipo: 'saida' as const,
        quantidade: q,
        motivo: motivos[Number(id)] || undefined,
      }));
    if (!movs.length) {
      this.notify.erroMsg('Informe a quantidade a retirar em ao menos um item.');
      return;
    }
    this.enviarMovimentos(movs, 'Saída registrada.');
  }

  private enviarMovimentos(movs: MovimentacaoInput[], msg: string): void {
    this.estoqueApi.movimentar(movs).subscribe({
      next: () => {
        this.notify.ok(msg);
        this.entradaAdd.set({});
        this.saidaAdd.set({});
        this.saidaMotivo.set({});
        this.carregar();
      },
      error: (e) => this.notify.erro(e),
    });
  }

  onEsc(): void {
    if (this.tour.ativo()) return;
    if (this.drawerAberto()) this.fecharDrawer();
    else if (this.modal()) this.fecharModal();
  }

  fecharDrawer(): void {
    this.drawerAberto.set(false);
    this.editandoItem.set(null);
    document.body.style.overflow = '';
  }

  fecharModal(): void {
    this.modal.set(null);
  }

  invalido(ctrl: string): boolean {
    const c = this.formItem.get(ctrl);
    return !!c && c.invalid && (c.touched || this.tentouSalvar());
  }

  abrirItem(item?: ItemEstoque): void {
    this.editandoItem.set(item ?? null);
    this.tentouSalvar.set(false);
    if (item) {
      this.formItem.patchValue({
        nome: item.nome,
        idcategoria: item.idcategoria,
        valor_unitario: item.valor_unitario !== null ? Number(item.valor_unitario) : null,
        quantidade_inicial: 0,
        unidade: item.unidade || 'un',
        estoque_minimo: item.estoque_minimo || 0,
        eh_insumo: item.eh_insumo,
      });
    } else {
      this.formItem.reset({
        nome: '',
        idcategoria: null,
        valor_unitario: null,
        quantidade_inicial: 0,
        unidade: 'un',
        estoque_minimo: 0,
        eh_insumo: false,
      });
    }
    this.drawerAberto.set(true);
    document.body.style.overflow = 'hidden';
    setTimeout(() => document.getElementById('it-nome')?.focus(), 260);
  }

  salvarItem(): void {
    if (this.formItem.invalid) {
      this.tentouSalvar.set(true);
      this.notify.aviso('Revise os campos destacados.');
      setTimeout(
        () => document.querySelector('.drawer .inval')?.scrollIntoView({ block: 'center' }),
        60,
      );
      return;
    }
    const v = this.formItem.getRawValue();
    const input: ItemEstoqueInput = {
      nome: v.nome,
      idcategoria: v.idcategoria,
      valor_unitario: v.valor_unitario,
      quantidade_inicial: v.quantidade_inicial || undefined,
      unidade: v.unidade || 'un',
      estoque_minimo: v.estoque_minimo || 0,
      eh_insumo: v.eh_insumo,
      version: this.editandoItem()?.version,
    };
    const item = this.editandoItem();
    const op = item
      ? this.estoqueApi.atualizarItem(item.id, input)
      : this.estoqueApi.criarItem(input);
    op.subscribe({
      next: () => {
        this.notify.ok(item ? 'Item atualizado.' : 'Item cadastrado.');
        this.fecharDrawer();
        this.carregar();
      },
      error: (e) => this.notify.erro(e),
    });
  }

  abrirCategorias(): void {
    this.modal.set('categorias');
  }

  criarCategoriaModal(): void {
    const nome = this.novaCategoria.value?.trim();
    if (!nome) return;
    this.estoqueApi.criarCategoria(nome).subscribe({
      next: () => {
        this.novaCategoria.reset();
        this.carregar();
      },
      error: (e) => this.notify.erro(e),
    });
  }

  /** Roteamento KOT — envia tickets de produção da categoria à impressora. */
  rotearCategoria(c: CategoriaEstoque, impressoraId: number | null): void {
    this.estoqueApi.rotaCategoria(c.id, impressoraId).subscribe({
      next: () => {
        this.carregar();
        this.notify.ok(impressoraId ? 'Categoria roteada.' : 'Roteamento removido.');
      },
      error: (e) => this.notify.erro(e),
    });
  }

  statusItem(i: ItemEstoque, ativo: boolean): void {
    this.estoqueApi.statusItem(i.id, ativo).subscribe({
      next: () => this.carregar(),
      error: (e) => this.notify.erro(e),
    });
  }

  imprimirEtiqueta(i: ItemEstoque): void {
    this.impressorasApi.etiquetaItem(i.id).subscribe({
      next: () => this.notify.ok(`Etiqueta de "${i.nome}" enviada.`),
      error: (e) => this.notify.erro(e),
    });
  }

  async excluirItem(i: ItemEstoque): Promise<void> {
    const ok = await this.confirm.perguntar(
      `Excluir o item ${i.nome}? Todo o histórico de movimentações será apagado.`,
      { titulo: 'Excluir item', confirmar: 'Excluir' },
    );
    if (!ok) return;
    this.estoqueApi.excluirItem(i.id).subscribe({
      next: (r) => {
        this.notify.ok(r.mensagem);
        this.carregar();
      },
      error: (e) => this.notify.erro(e),
    });
  }

  statusCategoria(c: CategoriaEstoque, ativo: boolean): void {
    this.estoqueApi.statusCategoria(c.id, ativo).subscribe({
      next: () => this.carregar(),
      error: (e) => this.notify.erro(e),
    });
  }

  async excluirCategoria(c: CategoriaEstoque): Promise<void> {
    const ok = await this.confirm.perguntar(`Excluir a categoria ${c.nome}?`, {
      titulo: 'Excluir categoria',
      confirmar: 'Excluir',
    });
    if (!ok) return;
    this.estoqueApi.excluirCategoria(c.id).subscribe({
      next: () => {
        this.notify.ok('Categoria excluída.');
        this.carregar();
      },
      error: (e) => this.notify.erro(e),
    });
  }

  /** Tour guiado da tela (driver.js) — abre até o drawer de cadastro. */
  iniciarTour(): void {
    this.tour.iniciar(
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
              setTimeout(() => this.tour.avancar(), 420);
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
              setTimeout(() => this.tour.avancar(), 120);
            },
            onPrevClick: () => {
              this.fecharDrawer();
              this.tour.voltar();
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
          element: '.ag-row .dg-st',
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
          element: '.ag-row .dg-acao',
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
        if (this.drawerAberto()) this.fecharDrawer();
      },
    );
  }
}
