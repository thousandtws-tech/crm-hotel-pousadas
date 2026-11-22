// Lógica e estado de frigobares — separada da camada de UI (frigobares.component.ts).
// O componente herda os membros; templates e comportamento não mudam.
import { computed, inject, effect } from '@angular/core';
import { FormBuilder } from '@angular/forms';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { FormControl, Validators } from '@angular/forms';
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
import { patchState, signalStore, withComputed, withHooks, withMethods, withProps, withState } from '@ngrx/signals';

interface FrigobaresState {
  frigobares: Frigobar[];
  acomodacoes: Acomodacao[];
  categorias: CategoriaEstoque[];
  itensEstoque: ItemEstoque[];
  itens: ItemFrigobarView[];
  detalhe: Frigobar | null;
  carregando: boolean;
  termo: string;
  buscaFoco: boolean;
  apenasAtivos: boolean;
  drawerAberto: boolean;
  editando: Frigobar | null;
  tentouSalvar: boolean;
  categoriaSel: number | '';
  itemSel: number | null;
  qtdSel: number;
}

function nomeAcomodacaoM(acoms: { id: number; nome: string }[], id: number): string { return acoms.find((a) => a.id === id)?.nome ?? "#"+id; }
function numAcomodacaoM(acoms: { id: number; numero: number }[], id: number): string { const a = acoms.find((x) => x.id === id); return a ? String(a.numero) : ""; }

export const FrigobaresStore = signalStore(
  withState<FrigobaresState>({
    frigobares: [],
    acomodacoes: [],
    categorias: [],
    itensEstoque: [],
    itens: [],
    detalhe: null,
    carregando: true,
    termo: '',
    buscaFoco: false,
    apenasAtivos: false,
    drawerAberto: false,
    editando: null,
    tentouSalvar: false,
    categoriaSel: '',
    itemSel: null,
    qtdSel: 1,
  }),
  withProps(() => {
      const fb = inject(FormBuilder);
    return {
      busca: new FormControl('', { nonNullable: true }),
      skel: [1, 2, 3, 4, 5],
      num: num,
      form: fb.nonNullable.group({
    modelo: [''],
    patrimonio: [''],
    idacomodacao: [null as number | null, Validators.required],
  }),
      colunas: undefined as unknown as ColDef<Frigobar>[] /* lateInit */,
    };
  }),
  withComputed((store) => ({
    itensDaCategoria: computed(() =>
    store.itensEstoque().filter(
      (i) => i.ativo && (!store.categoriaSel() || i.idcategoria === store.categoriaSel()),
    ),
  ),
  })),
  withComputed((store) => ({
    acomodacoesSel: computed(() => {
    const atual = store.editando()?.idacomodacao;
    return store.acomodacoes().filter((a) => a.ativo || a.id === atual);
  }),
  })),
  withComputed((store) => ({
    ativos: computed(() => store.frigobares().filter((f) => f.ativo).length),
  })),
  withComputed((store) => ({
    filtrados: computed(() => {
    const q = store.termo();
    return store.frigobares().filter((f) => {
      if (store.apenasAtivos() && !f.ativo) return false;
      if (!q) return true;
      return (
        (f.modelo ?? '').toLowerCase().includes(q) ||
        (f.patrimonio ?? '').toLowerCase().includes(q) ||
        String(f.id).includes(q) ||
        nomeAcomodacaoM(store.acomodacoes(), f.idacomodacao).toLowerCase().includes(q) ||
        numAcomodacaoM(store.acomodacoes(), f.idacomodacao).includes(q)
      );
    });
  }),
  })),
  withMethods(
    (store,
      rt = inject(RealtimeService),
      estoqueApi = inject(EstoqueApi),
      frigobaresApi = inject(FrigobaresApi),
      notify = inject(NotifyService),
      tour = inject(TourService),
      confirm = inject(ConfirmService),
      fb = inject(FormBuilder),
      auth = inject(AuthStore),
    ) => {
      return {
        definirBuscaFoco(v: boolean): void {
                patchState(store, { buscaFoco: v });
              },
        alternarApenasAtivos(): void {
                patchState(store, { apenasAtivos: !store.apenasAtivos() });
              },
        definirCategoriaSel(v: number | ''): void {
                patchState(store, { categoriaSel: v });
              },
        definirItemSel(v: number | null): void {
                patchState(store, { itemSel: v });
              },
        definirQtdSel(v: number): void {
                patchState(store, { qtdSel: v });
              },

        carregar(): void {
            frigobaresApi.listarFrigobares().subscribe({
              next: (f) => {
                patchState(store, { frigobares: f });
                patchState(store, { carregando: false });
              },
              error: (e) => {
                patchState(store, { carregando: false });
                notify.erro(e);
              },
            });
          },
        nomeAcomodacao(id: number): string {
            return store.acomodacoes().find((a) => a.id === id)?.nome ?? `#${id}`;
          },
        numAcomodacao(id: number): string {
            const a = store.acomodacoes().find((x) => x.id === id);
            return a ? String(a.numero) : '';
          },
        categoriaDeItem(iditem: number): string {
            const item = store.itensEstoque().find((i) => i.id === iditem);
            return store.categorias().find((c) => c.id === item?.idcategoria)?.nome ?? '—';
          },
        totalItens(): number {
            return store.itens().reduce((s, i) => s + i.quantidade, 0);
          },
        numeroDe(e: Event): number {
            return Number((e.target as HTMLInputElement).value);
          },
        onEsc(): void {
            if (tour.ativo()) return;
            if (store.detalhe()) this.fecharDetalhe();
            else if (store.drawerAberto()) this.fecharDrawer();
          },
        // ---- lista / drawer --------------------------------------------------------
        abrirForm(f?: Frigobar): void {
            patchState(store, { editando: f ?? null });
            patchState(store, { tentouSalvar: false });
            if (f) {
              store.form.patchValue({
                modelo: f.modelo ?? '',
                patrimonio: f.patrimonio ?? '',
                idacomodacao: f.idacomodacao,
              });
            } else {
              store.form.reset({ modelo: '', patrimonio: '', idacomodacao: null });
            }
            patchState(store, { drawerAberto: true });
            document.body.style.overflow = 'hidden';
            setTimeout(() => document.getElementById('fr-modelo')?.focus(), 260);
          },
        fecharDrawer(): void {
            patchState(store, { drawerAberto: false });
            patchState(store, { editando: null });
            document.body.style.overflow = '';
          },
        invalido(ctrl: string): boolean {
            const c = store.form.get(ctrl);
            return !!c && c.invalid && (c.touched || store.tentouSalvar());
          },
        salvar(): void {
            if (store.form.invalid) {
              patchState(store, { tentouSalvar: true });
              notify.aviso('Revise os campos destacados.');
              setTimeout(
                () => document.querySelector('.drawer .campo-mat.err')?.scrollIntoView({ block: 'center' }),
                60,
              );
              return;
            }
            const v = store.form.getRawValue();
            const editando = store.editando();
            const input = {
              modelo: v.modelo || null,
              patrimonio: v.patrimonio || null,
              idacomodacao: v.idacomodacao!,
              version: editando?.version,
            };
            const op = editando
              ? frigobaresApi.atualizarFrigobar(editando.id, input)
              : frigobaresApi.criarFrigobar(input);
            op.subscribe({
              next: () => {
                notify.ok(editando ? 'Frigobar atualizado.' : 'Frigobar cadastrado.');
                this.fecharDrawer();
                this.carregar();
              },
              error: (e) => notify.erro(e),
            });
          },
        statusFrigobar(f: Frigobar, ativo: boolean): void {
            frigobaresApi.statusFrigobar(f.id, ativo).subscribe({
              next: () => {
                notify.ok(ativo ? 'Frigobar ativado.' : 'Frigobar desativado.');
                this.carregar();
              },
              error: (e) => notify.erro(e),
            });
          },
        async excluirFrigobar(f: Frigobar): Promise<void> {
            const ok = await confirm.perguntar(
              `Excluir o frigobar Nº${f.id}${f.modelo ? ' (' + f.modelo + ')' : ''}? Todos os itens associados serão removidos.`,
              { titulo: 'Excluir frigobar', confirmar: 'Excluir' },
            );
            if (!ok) return;
            frigobaresApi.excluirFrigobar(f.id).subscribe({
              next: (r) => {
                notify.ok(r.mensagem);
                if (store.detalhe()?.id === f.id) this.fecharDetalhe();
                this.carregar();
              },
              error: (e) => notify.erro(e),
            });
          },
        // ---- detalhe (modal) --------------------------------------------------------
        ver(f: Frigobar): void {
            patchState(store, { detalhe: f });
            this.carregarItens(f.id);
            patchState(store, { categoriaSel: '' });
            patchState(store, { itemSel: null });
            patchState(store, { qtdSel: 1 });
          },
        fecharDetalhe(): void {
            patchState(store, { detalhe: null });
          },
        carregarItens(idfrigobar: number): void {
            frigobaresApi.itensFrigobar(idfrigobar).subscribe({
              next: (i) => patchState(store, { itens: i }),
              error: () => undefined,
            });
          },
        repor(idfrigobar: number): void {
            const iditem = store.itemSel();
            const quantidade = store.qtdSel();
            if (!iditem || quantidade < 1) return;
            frigobaresApi.reporItemFrigobar(idfrigobar, iditem, quantidade).subscribe({
              next: () => {
                notify.ok('Item adicionado.');
                patchState(store, { itemSel: null });
                patchState(store, { qtdSel: 1 });
                this.carregarItens(idfrigobar);
                estoqueApi.listarItens(1, 200, true).subscribe({
                  next: (p) => patchState(store, { itensEstoque: p.items }),
                  error: () => undefined,
                });
              },
              error: (e) => notify.erro(e),
            });
          },
        ajustar(i: ItemFrigobarView, delta: number): void {
            const qtd = i.quantidade + delta;
            if (qtd < 0) return;
            frigobaresApi.atualizarItemFrigobar(i.id, qtd, i.version).subscribe({
              next: () => this.carregarItens(i.idfrigobar),
              error: (e) => notify.erro(e),
            });
          },
        statusItem(i: ItemFrigobarView, ativo: boolean): void {
            frigobaresApi.statusItemFrigobar(i.id, ativo).subscribe({
              next: () => this.carregarItens(i.idfrigobar),
              error: (e) => notify.erro(e),
            });
          },
        async removerItem(i: ItemFrigobarView): Promise<void> {
            const ok = await confirm.perguntar(`Remover "${i.item_nome}" do frigobar?`, {
              titulo: 'Remover item',
              confirmar: 'Remover',
            });
            if (!ok) return;
            frigobaresApi.removerItemFrigobar(i.id).subscribe({
              next: () => this.carregarItens(i.idfrigobar),
              error: (e) => notify.erro(e),
            });
          },
        /** Tour guiado da tela (driver.js) — abre até o drawer de cadastro. */
        iniciarTour(): void {
            tour.iniciar(
              [
                {
                  popover: {
                    title: 'Bem-vindo à tela de Frigobares!',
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
                      setTimeout(() => tour.avancar(), 420);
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
                      setTimeout(() => tour.avancar(), 120);
                    },
                    onPrevClick: () => {
                      this.fecharDrawer();
                      tour.voltar();
                    },
                  },
                },
                {
                  element: '#tour-tabela',
                  popover: {
                    title: 'Lista de frigobares',
                    description:
                      'Cada linha mostra o modelo, o patrimônio e a acomodação onde o ' +
                      'frigobar está instalado.',
                    side: 'top',
                  },
                },
                {
                  element: 'tr.fr-row .fr-ver',
                  skipMissingElement: true,
                  popover: {
                    title: 'Itens e reposição',
                    description:
                      'O <b>ícone de olho</b> abre o frigobar: veja os itens, ajuste ' +
                      'quantidades com <b>−</b>/<b>+</b> e reponha produtos — a baixa ' +
                      'sai do estoque na hora.',
                    side: 'left',
                  },
                },
                {
                  element: 'tr.fr-row .st-chip',
                  skipMissingElement: true,
                  popover: {
                    title: 'Ativar / desativar',
                    description:
                      'Clique no selo para mudar o status entre <b>Ativo</b> e ' +
                      '<b>Inativo</b>. Frigobares inativos ficam fora de uso.',
                    side: 'top',
                  },
                },
                {
                  element: 'tr.fr-row .fr-acoes',
                  skipMissingElement: true,
                  popover: {
                    title: 'Ações do frigobar',
                    description:
                      '<b>Lápis</b> edita os dados · <b>olho</b> abre os itens · ' +
                      '<b>lixeira</b> exclui (remove também os itens, sempre com confirmação).',
                    side: 'left',
                  },
                },
                {
                  popover: {
                    title: 'Pronto!',
                    description:
                      'Você já conhece a tela de Frigobares. Para rever, clique em ' +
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
        auth = inject(AuthStore),
        rt = inject(RealtimeService),
        frigobaresApi = inject(FrigobaresApi),
        notify = inject(NotifyService)) {
      
      /** Filtro instantâneo: modelo, patrimônio ou acomodação (nome/número). */
      // -- AG Grid -----------------------------------------------------------------
      store.colunas = [
    {
      headerName: 'Frigobar',
      field: 'modelo',
      flex: 1.4,
      minWidth: 180,
      cellRenderer: TextoSubCell,
      cellRendererParams: {
        titulo: (f: Frigobar) => f.modelo || `Frigobar #${f.id}`,
        sub: (f: Frigobar) => (f.patrimonio ? `Patrimônio ${f.patrimonio} · ` : '') + `#${f.id}`,
      },    },
    {
      headerName: 'Acomodação',
      flex: 1.2,
      minWidth: 160,
      cellRenderer: TextoSubCell,
      cellRendererParams: {
        titulo: (f: Frigobar) => store.nomeAcomodacao(f.idacomodacao),
        sub: (f: Frigobar) => `Nº ${store.numAcomodacao(f.idacomodacao)}`,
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
        onClick: (f: Frigobar) => {
          if (auth.isAdmin()) store.statusFrigobar(f, !f.ativo);
        },
      },
    },
    {
      headerName: 'Ações',
      width: 135,
      sortable: false,
      filter: false,
      resizable: false,
      cellRenderer: AcoesCell,
      cellRendererParams: {
        acoes: (f: Frigobar): AcaoDef<Frigobar>[] => [
          { icone: 'edit', titulo: 'Editar frigobar', onClick: (x) => store.abrirForm(x) },
          { icone: 'visibility', titulo: 'Ver itens e repor', onClick: (x) => store.ver(x) },
          ...(auth.isAdmin()
            ? [
                {
                  icone: 'delete',
                  titulo: 'Excluir frigobar',
                  classe: 'perigo',
                  onClick: (x: Frigobar) => store.excluirFrigobar(x),
                },
              ]
            : []),
        ],
      },
    },
  ];
      let ultimo = -1;
          effect(() => {
            const v = rt.mudanca('frigobar', 'item_frigobar');
            if (ultimo < 0) {
              ultimo = v;
              return;
            }
            if (v !== ultimo) {
              ultimo = v;
              store.carregar();
              const d = store.detalhe();
              if (d) store.carregarItens(d.id);
            }
          });
          store.busca.valueChanges
            .pipe(takeUntilDestroyed())
            .subscribe((v) => patchState(store, { termo: v.trim().toLowerCase() }));
      // Boot consolidado — 4 leituras em 1 request.
          frigobaresApi.painelFrigobares().subscribe({
            next: (p) => {
              patchState(store, { frigobares: p.frigobares });
              patchState(store, { acomodacoes: p.acomodacoes });
              patchState(store, { itensEstoque: p.itens });
              patchState(store, { categorias: p.categorias.filter((x) => x.ativo) });
              patchState(store, { carregando: false });
            },
            error: (e) => {
              patchState(store, { carregando: false });
              notify.erro(e);
            },
          });
    },
  }),
);
export type FrigobaresStore = InstanceType<typeof FrigobaresStore>;
