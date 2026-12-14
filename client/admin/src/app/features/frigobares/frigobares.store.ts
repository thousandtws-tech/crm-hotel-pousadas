// Lógica e estado de frigobares — separada da camada de UI (frigobares.component.ts).
// O componente herda os membros; templates e comportamento não mudam.
import { computed, inject, signal, OnInit, effect, Directive, DestroyRef } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { FormBuilder, FormControl, Validators } from '@angular/forms';
import { EstoqueApi } from '@core/api/estoque.api';
import { FrigobaresApi } from '@core/api/frigobares.api';
import { num } from '@core/utils/num.utils';
import { Acomodacao } from '@core/models/catalogo.models';
import { CategoriaEstoque, ItemEstoque } from '@core/models/estoque.models';
import { Frigobar, ItemFrigobarView } from '@core/models/frigobares.models';
import type { ColDef } from 'ag-grid-community';
import { AcaoDef, AcoesCell, StatusChipCell, TextoSubCell } from '@shared/data-grid/grid-cells';
import { ConfirmService } from '@core/services/confirm.service';
import { NotifyService } from '@core/services/notify.service';
import { RealtimeService } from '@core/services/realtime.service';
import { AuthStore } from '@core/services/auth.store';
import { TourService } from '@core/services/tour.service';
import { finalize, Observable } from 'rxjs';

@Directive()
export abstract class FrigobaresStore implements OnInit {
  private readonly rt = inject(RealtimeService);
  private readonly destroyRef = inject(DestroyRef);
  private pedidoItens = 0;

  private normalizarBusca(texto: string): string {
    return texto
      .trim()
      .toLowerCase()
      .normalize('NFD')
      .replace(/\p{Diacritic}/gu, '');
  }

  constructor() {
    let ultimo = -1;
    effect(() => {
      const v = this.rt.mudanca('frigobar', 'item_frigobar');
      if (ultimo < 0) {
        ultimo = v;
        return;
      }
      if (v !== ultimo) {
        ultimo = v;
        this.carregar();
        const d = this.detalhe();
        if (d) this.carregarItens(d.id);
      }
    });
    this.busca.valueChanges
      .pipe(takeUntilDestroyed())
      .subscribe((v) => this.termo.set(this.normalizarBusca(v)));
  }

  private readonly estoqueApi = inject(EstoqueApi);
  private readonly frigobaresApi = inject(FrigobaresApi);
  private readonly notify = inject(NotifyService);
  private readonly tour = inject(TourService);
  private readonly confirm = inject(ConfirmService);
  private readonly fb = inject(FormBuilder);
  protected readonly auth = inject(AuthStore);

  protected readonly frigobares = signal<Frigobar[]>([]);
  protected readonly acomodacoes = signal<Acomodacao[]>([]);
  protected readonly categorias = signal<CategoriaEstoque[]>([]);
  protected readonly itensEstoque = signal<ItemEstoque[]>([]);
  protected readonly itens = signal<ItemFrigobarView[]>([]);
  protected readonly detalhe = signal<Frigobar | null>(null);
  protected readonly carregando = signal(true);
  protected readonly erroLista = signal(false);
  protected readonly carregandoItens = signal(false);
  protected readonly erroItens = signal(false);
  protected readonly repondo = signal(false);
  protected readonly editandoItens = signal<ReadonlySet<number>>(new Set());
  protected readonly busca = new FormControl('', { nonNullable: true });
  /** Termo da busca já normalizado — alimenta o filtro instantâneo. */
  protected readonly termo = signal('');
  protected readonly apenasAtivos = signal(false);
  protected readonly num = num;

  // drawer criar/editar
  protected readonly drawerAberto = signal(false);
  protected readonly editando = signal<Frigobar | null>(null);
  /** Marca a 1ª tentativa de salvar — exibe os erros inline daí em diante. */
  protected readonly tentouSalvar = signal(false);

  protected readonly form = this.fb.nonNullable.group({
    modelo: [''],
    patrimonio: [''],
    idacomodacao: [null as number | null, Validators.required],
  });

  // adicionar item (modal de detalhe)
  protected readonly categoriaSel = signal<number | ''>('');
  protected readonly itemSel = signal<number | null>(null);
  protected readonly qtdSel = signal(1);
  protected readonly saldoProduto = computed(
    () => this.itensEstoque().find((i) => i.id === this.itemSel())?.quantidade ?? null,
  );
  protected readonly podeRepor = computed(
    () =>
      !!this.itemSel() && Number.isInteger(this.qtdSel()) && this.qtdSel() > 0 && !this.repondo(),
  );

  protected readonly itensDaCategoria = computed(() =>
    this.itensEstoque().filter(
      (i) => i.ativo && (!this.categoriaSel() || i.idcategoria === this.categoriaSel()),
    ),
  );

  /** Acomodações oferecidas no drawer — ativas + a já vinculada na edição. */
  protected readonly acomodacoesSel = computed(() => {
    const atual = this.editando()?.idacomodacao;
    return this.acomodacoes().filter((a) => a.ativo || a.id === atual);
  });

  protected readonly ativos = computed(() => this.frigobares().filter((f) => f.ativo).length);

  protected readonly colunas: ColDef<Frigobar>[] = [
    {
      headerName: 'Acomodação',
      minWidth: 175,
      flex: 1.3,
      valueGetter: ({ data }) => (data ? this.rotuloAcomodacao(data.idacomodacao) : ''),
      cellRenderer: TextoSubCell,
      cellRendererParams: {
        titulo: (f: Frigobar) => this.rotuloAcomodacao(f.idacomodacao),
      },
    },
    {
      headerName: 'Frigobar',
      minWidth: 180,
      flex: 1,
      valueGetter: ({ data }) => (data ? this.identificacao(data) : ''),
      cellRenderer: TextoSubCell,
      cellRendererParams: {
        titulo: (f: Frigobar) => f.modelo || `Frigobar #${f.id}`,
        sub: (f: Frigobar) => (f.patrimonio ? `Patrimônio ${f.patrimonio}` : ''),
      },
    },
    {
      headerName: 'Status',
      field: 'ativo',
      width: 110,
      cellRenderer: StatusChipCell,
      cellRendererParams: {
        rotulo: (f: Frigobar) => (f.ativo ? 'Ativo' : 'Inativo'),
        tom: (f: Frigobar) => (f.ativo ? 'ok' : 'neutro'),
        title: (f: Frigobar) =>
          this.auth.isAdmin() ? (f.ativo ? 'Desativar frigobar' : 'Ativar frigobar') : '',
        onClick: (f: Frigobar) => {
          if (this.auth.isAdmin()) this.statusFrigobar(f, !f.ativo);
        },
      },
    },
    {
      headerName: 'Ações',
      width: 244,
      minWidth: 244,
      sortable: false,
      filter: false,
      resizable: false,
      cellRenderer: AcoesCell,
      cellRendererParams: {
        acoes: (f: Frigobar): AcaoDef<Frigobar>[] => [
          {
            icone: 'inventory_2',
            titulo: 'Itens e reposição',
            rotulo: 'Itens e reposição',
            onClick: (x) => this.ver(x),
          },
          { icone: 'edit', titulo: 'Editar frigobar', onClick: (x) => this.abrirForm(x) },
          ...(this.auth.isAdmin()
            ? [
                {
                  icone: 'delete',
                  titulo: 'Excluir frigobar',
                  classe: 'perigo',
                  onClick: (x: Frigobar) => this.excluirFrigobar(x),
                },
              ]
            : []),
        ],
      },
    },
  ];

  protected readonly filtrados = computed(() => {
    const q = this.termo();
    return this.frigobares().filter((f) => {
      if (this.apenasAtivos() && !f.ativo) return false;
      if (!q) return true;
      return [this.identificacao(f), String(f.id), this.rotuloAcomodacao(f.idacomodacao)].some(
        (valor) => this.normalizarBusca(valor).includes(q),
      );
    });
  });

  ngOnInit(): void {
    this.carregarPainel();
  }

  carregarPainel(): void {
    this.erroLista.set(false);
    this.carregando.set(true);
    this.frigobaresApi
      .painelFrigobares()
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: (p) => {
          this.frigobares.set(p.frigobares);
          this.acomodacoes.set(p.acomodacoes);
          this.itensEstoque.set(p.itens);
          this.categorias.set(p.categorias.filter((x) => x.ativo));
          this.carregando.set(false);
        },
        error: (e) => {
          this.erroLista.set(true);
          this.carregando.set(false);
          this.notify.erro(e);
        },
      });
  }

  carregar(): void {
    if (this.carregando() || this.erroLista()) return;
    this.frigobaresApi.listarFrigobares().subscribe({
      next: (f) => {
        this.frigobares.set(f);
        this.carregando.set(false);
      },
      error: (e) => {
        this.carregando.set(false);
        this.notify.erro(e);
      },
    });
  }

  rotuloAcomodacao(id: number): string {
    const a = this.acomodacoes().find((acomodacao) => acomodacao.id === id);
    return a ? `${a.nome} · Nº ${a.numero}` : `Acomodação #${id}`;
  }

  identificacao(f: Frigobar): string {
    const modelo = f.modelo || `Frigobar #${f.id}`;
    return f.patrimonio ? `${modelo} · Patrimônio ${f.patrimonio}` : modelo;
  }

  categoriaDeItem(iditem: number): string | undefined {
    const item = this.itensEstoque().find((i) => i.id === iditem);
    return this.categorias().find((c) => c.id === item?.idcategoria)?.nome;
  }

  totalItens(): number {
    return this.itens().reduce((s, i) => s + i.quantidade, 0);
  }

  numeroDe(e: Event): number {
    return Number((e.target as HTMLInputElement).value);
  }

  onEsc(): void {
    if (this.tour.ativo() || this.confirm.atual()) return;
    if (this.detalhe()) this.fecharDetalhe();
    else if (this.drawerAberto()) this.fecharDrawer();
  }

  // ---- lista / drawer --------------------------------------------------------

  abrirForm(f?: Frigobar): void {
    this.editando.set(f ?? null);
    this.tentouSalvar.set(false);
    if (f) {
      this.form.patchValue({
        modelo: f.modelo ?? '',
        patrimonio: f.patrimonio ?? '',
        idacomodacao: f.idacomodacao,
      });
    } else {
      this.form.reset({ modelo: '', patrimonio: '', idacomodacao: null });
    }
    this.drawerAberto.set(true);
    document.body.style.overflow = 'hidden';
  }

  fecharDrawer(): void {
    this.drawerAberto.set(false);
    this.editando.set(null);
    document.body.style.overflow = '';
  }

  invalido(ctrl: string): boolean {
    const c = this.form.get(ctrl);
    return !!c && c.invalid && (c.touched || this.tentouSalvar());
  }

  salvar(): void {
    if (this.form.invalid) {
      this.tentouSalvar.set(true);
      this.notify.aviso('Revise os campos destacados.');
      setTimeout(
        () => document.querySelector('.drawer .campo-mat.err')?.scrollIntoView({ block: 'center' }),
        60,
      );
      return;
    }
    const v = this.form.getRawValue();
    const editando = this.editando();
    const input = {
      modelo: v.modelo || null,
      patrimonio: v.patrimonio || null,
      idacomodacao: v.idacomodacao!,
      version: editando?.version,
    };
    const op = editando
      ? this.frigobaresApi.atualizarFrigobar(editando.id, input)
      : this.frigobaresApi.criarFrigobar(input);
    op.subscribe({
      next: () => {
        this.notify.ok(editando ? 'Frigobar atualizado.' : 'Frigobar cadastrado.');
        this.fecharDrawer();
        this.carregar();
      },
      error: (e) => this.notify.erro(e),
    });
  }

  statusFrigobar(f: Frigobar, ativo: boolean): void {
    this.frigobaresApi.statusFrigobar(f.id, ativo).subscribe({
      next: () => {
        this.notify.ok(ativo ? 'Frigobar ativado.' : 'Frigobar desativado.');
        this.carregar();
      },
      error: (e) => this.notify.erro(e),
    });
  }

  async excluirFrigobar(f: Frigobar): Promise<void> {
    const ok = await this.confirm.perguntar(
      `Excluir o frigobar Nº${f.id}${f.modelo ? ' (' + f.modelo + ')' : ''}? Todos os itens associados serão removidos.`,
      { titulo: 'Excluir frigobar', confirmar: 'Excluir' },
    );
    if (!ok) return;
    this.frigobaresApi.excluirFrigobar(f.id).subscribe({
      next: (r) => {
        this.notify.ok(r.mensagem);
        if (this.detalhe()?.id === f.id) this.fecharDetalhe();
        this.carregar();
      },
      error: (e) => this.notify.erro(e),
    });
  }

  // ---- detalhe (modal) --------------------------------------------------------

  ver(f: Frigobar): void {
    this.itens.set([]);
    this.detalhe.set({ ...f });
    this.carregarItens(f.id);
    this.categoriaSel.set('');
    this.itemSel.set(null);
    this.qtdSel.set(1);
  }

  fecharDetalhe(): void {
    this.pedidoItens++;
    this.detalhe.set(null);
  }

  carregarItens(idfrigobar: number): void {
    if (this.detalhe()?.id !== idfrigobar) return;
    const pedido = ++this.pedidoItens;
    this.carregandoItens.set(true);
    this.erroItens.set(false);
    this.frigobaresApi
      .itensFrigobar(idfrigobar)
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: (i) => {
          if (pedido !== this.pedidoItens) return;
          this.itens.set(i);
          this.carregandoItens.set(false);
        },
        error: () => {
          if (pedido !== this.pedidoItens) return;
          this.erroItens.set(true);
          this.carregandoItens.set(false);
        },
      });
  }

  repor(idfrigobar: number): void {
    const iditem = this.itemSel();
    const quantidade = this.qtdSel();
    if (!iditem || !this.podeRepor()) return;
    const detalhe = this.detalhe();
    this.repondo.set(true);
    this.frigobaresApi
      .reporItemFrigobar(idfrigobar, iditem, quantidade)
      .pipe(
        takeUntilDestroyed(this.destroyRef),
        finalize(() => this.repondo.set(false)),
      )
      .subscribe({
        next: () => {
          this.notify.ok('Reposição registrada.');
          if (this.detalhe() === detalhe) {
            this.itemSel.set(null);
            this.qtdSel.set(1);
          }
          this.carregarItens(idfrigobar);
          this.estoqueApi.listarItens(1, 200, true).subscribe({
            next: (p) => this.itensEstoque.set(p.items),
            error: () => undefined,
          });
        },
        error: (e) => this.notify.erro(e),
      });
  }

  ajustar(i: ItemFrigobarView, delta: number): void {
    const qtd = i.quantidade + delta;
    if (qtd < 0) return;
    this.alterarItem(i, this.frigobaresApi.atualizarItemFrigobar(i.id, qtd, i.version));
  }

  statusItem(i: ItemFrigobarView, ativo: boolean): void {
    this.alterarItem(i, this.frigobaresApi.statusItemFrigobar(i.id, ativo));
  }

  async removerItem(i: ItemFrigobarView): Promise<void> {
    const ok = await this.confirm.perguntar(`Remover "${i.item_nome}" do frigobar?`, {
      titulo: 'Remover item',
      confirmar: 'Remover',
    });
    if (!ok) return;
    this.alterarItem(i, this.frigobaresApi.removerItemFrigobar(i.id));
  }

  private alterarItem(i: ItemFrigobarView, operacao: Observable<unknown>): void {
    if (this.carregandoItens() || this.editandoItens().has(i.id)) return;
    this.editandoItens.update((ids) => new Set([...ids, i.id]));
    operacao
      .pipe(
        takeUntilDestroyed(this.destroyRef),
        finalize(() =>
          this.editandoItens.update((ids) => new Set([...ids].filter((id) => id !== i.id))),
        ),
      )
      .subscribe({
        next: () => this.carregarItens(i.idfrigobar),
        error: (e) => this.notify.erro(e),
      });
  }

  /** Tour guiado da tela (driver.js) — abre até o drawer de cadastro. */
  iniciarTour(): void {
    this.tour.iniciar(
      [
        {
          popover: {
            title: 'Como usar os frigobares',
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
              'Filtre por <b>modelo</b>, <b>patrimônio</b> ou <b>acomodação</b> — ' +
              'a lista filtra sozinha enquanto digita.',
            side: 'bottom',
          },
        },
        {
          element: '#tour-ativos',
          popover: {
            title: 'Somente ativos',
            description:
              'Ligado, a lista mostra apenas frigobares ativos. Desligado, ' +
              'aparecem todos — inclusive os inativos.',
            side: 'bottom',
          },
        },
        {
          element: '#tour-novo',
          popover: {
            title: 'Novo frigobar',
            description:
              'Clique aqui para cadastrar. Um painel abre à direita com o ' +
              'formulário — vou abrir para você ver!',
            side: 'bottom',
            onNextClick: () => {
              this.abrirForm();
              setTimeout(() => this.tour.avancar(), 420);
            },
          },
        },
        {
          element: '.drawer',
          popover: {
            title: 'Painel de cadastro',
            description:
              'Informe <b>modelo</b> e <b>patrimônio</b> (opcionais) e escolha a ' +
              '<b>acomodação</b> — a única obrigatória. Conclua em ' +
              '<b>Cadastrar</b> no rodapé.',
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
          element: '#tour-tabela',
          popover: {
            title: 'Itens e reposição',
            description:
              'Encontre a acomodação e selecione <b>Itens e reposição</b> para conferir ' +
              'as quantidades ou repor produtos do estoque. O consumo é lançado pela tela da reserva.',
            side: 'top',
          },
        },
      ],
      () => {
        if (this.drawerAberto()) this.fecharDrawer();
      },
    );
  }
}
