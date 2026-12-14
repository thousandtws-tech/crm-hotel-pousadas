// Lógica e estado de pdv — separada da camada de UI (pdv.component.ts).
// O componente herda os membros; templates e comportamento não mudam.
import { afterNextRender, computed, DestroyRef, effect, ElementRef, inject, Injector, signal, OnInit, Directive, untracked } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { FormControl, FormGroup, Validators } from '@angular/forms';
import { ActivatedRoute, NavigationEnd, Router } from '@angular/router';
import { filter, forkJoin } from 'rxjs';
import { ComunicacaoApi } from '@core/api/comunicacao.api';
import { PdvApi } from '@core/api/pdv.api';
import { num } from '@core/utils/num.utils';
import { Page } from '@core/models/comum.models';
import { ContaFinanceira } from '@core/models/financeiro.models';
import { Funcionario } from '@core/models/funcionarios.models';
import { FormaPagamento } from '@core/models/pagamentos.models';
import {
  ComandaItemView,
  ComandaView,
  ComissaoResumo,
  ComissaoView,
  EstadiaPdvView,
  GarcomView,
  ItemVendaView,
  MesaView,
} from '@core/models/pdv.models';
import { NotifyService } from '@core/services/notify.service';
import { RealtimeService } from '@core/services/realtime.service';
import type { Signal } from '@angular/core';
import type { ColDef } from 'ag-grid-community';
import {
  AcaoDef,
  AcoesCell,
  fmtDataHoraGrid,
  StatusChipCell,
  TextoSubCell,
} from '@shared/data-grid/grid-cells';

const BRL = new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' });
const fmt = (v: string | number | null | undefined) => BRL.format(num(v));
const buscaNormalizada = (v: string) => v.normalize('NFD').replace(/\p{M}/gu, '').trim().toLowerCase();

type Aba = 'mesas' | 'comandas' | 'garcons';

/** Rótulo humano da comanda — mesa, quarto ou balcão. */
function rotuloComanda(c: ComandaView): string {
  if (c.tipo === 'mesa') return `Mesa ${c.mesa_numero ?? '?'}`;
  if (c.tipo === 'quarto') return `Quarto ${c.quarto_numero ?? '?'}`;
  return c.rotulo ?? 'Balcão';
}

@Directive()
export abstract class PdvStore implements OnInit {
  declare protected readonly modalVoltar: Signal<ElementRef<HTMLButtonElement> | undefined>;
  private readonly comunicacaoApi = inject(ComunicacaoApi);
  private readonly pdvApi = inject(PdvApi);
  private readonly notify = inject(NotifyService);
  private readonly rt = inject(RealtimeService);
  private readonly router = inject(Router);
  private readonly route = inject(ActivatedRoute);
  private readonly injector = inject(Injector);
  private readonly destroyRef = inject(DestroyRef);

  readonly num = num;
  readonly fmt = fmt;
  readonly rotulo = rotuloComanda;

  rotuloItem(status: string): string {
    return status === 'em_preparo' ? 'em preparo' : status;
  }

  readonly abas: { id: Aba; rotulo: string; icone: string }[] = [
    { id: 'mesas', rotulo: 'Atendimento', icone: 'table_restaurant' },
    { id: 'comandas', rotulo: 'Comandas', icone: 'assignment' },
    { id: 'garcons', rotulo: 'Equipe', icone: 'group' },
  ];
  readonly tipos = [
    { id: 'mesa' as const, rotulo: 'Mesa', icone: 'table_restaurant' },
    { id: 'quarto' as const, rotulo: 'Quarto', icone: 'hotel' },
    { id: 'balcao' as const, rotulo: 'Balcão', icone: 'storefront' },
  ];

  readonly aba = signal<Aba>('mesas');
  readonly estacao = signal(this.estacaoDaRota());
  readonly carregandoPainel = signal(false);
  readonly erroPainel = signal(false);
  readonly carregandoComanda = signal(false);
  readonly salvando = signal(false);
  private painelIniciado = false;
  private seqComanda = 0;
  private seqLista = 0;
  private seqAbertas = 0;
  private seqEstadias = 0;
  readonly erroComandas = signal(false);
  readonly carregandoComandas = signal(false);
  readonly erroEstadias = signal(false);
  readonly carregandoEstadias = signal(false);

  /* workspace (aba mesas) */
  readonly tiposAtend = [
    { id: 'mesa' as const, rotulo: 'Mesas' },
    { id: 'quarto' as const, rotulo: 'Quartos' },
    { id: 'balcao' as const, rotulo: 'Balcão' },
  ];
  readonly tipoAtend = signal<'mesa' | 'quarto' | 'balcao'>('mesa');
  readonly buscaAtend = signal('');
  readonly buscaProd = signal('');
  readonly filtroLista = signal<'todas' | 'livre' | 'ocupada'>('todas');
  readonly catProd = signal<string | null>(null);
  readonly comandasAbertas = signal<ComandaView[]>([]);
  readonly selecao = signal<{
    tipo: 'mesa' | 'quarto' | 'balcao';
    id: number | null;
    rotulo: string;
  } | null>(null);

  readonly mesas = signal<MesaView[]>([]);
  readonly comandas = signal<ComandaView[]>([]);
  readonly comanda = signal<ComandaView | null>(null);
  readonly itens = signal<ComandaItemView[]>([]);
  readonly itensVenda = signal<ItemVendaView[]>([]);
  readonly garcons = signal<GarcomView[]>([]);
  readonly funcionarios = signal<Funcionario[]>([]);
  readonly reservasEstadia = signal<EstadiaPdvView[]>([]);
  readonly contas = signal<ContaFinanceira[]>([]);
  readonly formas = signal<FormaPagamento[]>([]);
  readonly comissoes = signal<ComissaoView[]>([]);

  // -- AG Grid -----------------------------------------------------------------
  readonly colunasComandas: ColDef<ComandaView>[] = [
    { headerName: 'Nº', field: 'id', width: 80, type: 'rightAligned' },
    {
      headerName: 'Comanda',
      flex: 1.5,
      minWidth: 170,
      cellRenderer: TextoSubCell,
      cellRendererParams: {
        titulo: (c: ComandaView) => rotuloComanda(c),
        sub: (c: ComandaView) => c.cliente_nome ?? '',
      },
    },
    {
      headerName: 'Garçom',
      field: 'garcom_nome',
      flex: 1,
      minWidth: 130,
      valueFormatter: (p) => p.data?.garcom_nome ?? '—',
    },
    {
      headerName: 'Abertura',
      field: 'aberto_em',
      width: 150,
      valueFormatter: (p) => fmtDataHoraGrid(p.data?.aberto_em),
    },
    { headerName: 'Itens', field: 'itens_pendentes', width: 90, type: 'rightAligned' },
    {
      headerName: 'Total',
      field: 'total',
      width: 120,
      type: 'rightAligned',
      valueFormatter: (p) =>
        p.data ? fmt(p.data.status === 'fechada' ? p.data.total : p.data.total_itens) : '',
    },
    {
      headerName: 'Status',
      field: 'status',
      width: 115,
      cellRenderer: StatusChipCell,
      cellRendererParams: {
        rotulo: (c: ComandaView) => c.status,
        tom: (c: ComandaView) =>
          c.status === 'fechada' ? 'ok' : c.status === 'cancelada' ? 'neutro' : 'info',
      },
    },
  ];

  readonly colunasGarcons: ColDef<GarcomView>[] = [
    { headerName: 'Garçom', field: 'funcionario_nome', flex: 1.6, minWidth: 170 },
    {
      headerName: 'Comissão',
      field: 'percentual',
      width: 110,
      type: 'rightAligned',
      valueFormatter: (p) => `${p.data?.percentual ?? 0}%`,
    },
    {
      headerName: 'Status',
      field: 'ativo',
      width: 105,
      cellRenderer: StatusChipCell,
      cellRendererParams: {
        rotulo: (g: GarcomView) => (g.ativo ? 'Ativo' : 'Inativo'),
        tom: (g: GarcomView) => (g.ativo ? 'ok' : 'neutro'),
        onClick: (g: GarcomView) => this.toggleGarcom(g),
      },
    },
  ];

  readonly colunasComissoes: ColDef<ComissaoView>[] = [
    { headerName: 'Garçom', field: 'garcom_nome', flex: 1.3, minWidth: 150 },
    { headerName: 'Comanda', field: 'comanda_descricao', flex: 1.4, minWidth: 170 },
    {
      headerName: '%',
      field: 'percentual',
      width: 80,
      type: 'rightAligned',
      valueFormatter: (p) => `${p.data?.percentual ?? 0}%`,
    },
    {
      headerName: 'Base',
      field: 'base',
      width: 110,
      type: 'rightAligned',
      valueFormatter: (p) => fmt(p.data?.base),
    },
    {
      headerName: 'Valor',
      field: 'valor',
      width: 110,
      type: 'rightAligned',
      valueFormatter: (p) => fmt(p.data?.valor),
    },
    {
      headerName: 'Status',
      field: 'status',
      width: 105,
      cellRenderer: StatusChipCell,
      cellRendererParams: {
        rotulo: (c: ComissaoView) => c.status,
        tom: (c: ComissaoView) => (c.status === 'paga' ? 'ok' : 'aviso'),
      },
    },
    {
      headerName: 'Ação',
      width: 90,
      sortable: false,
      filter: false,
      resizable: false,
      cellRenderer: AcoesCell,
      cellRendererParams: {
        acoes: (c: ComissaoView): AcaoDef<ComissaoView>[] =>
          c.status === 'pendente'
            ? [
                {
                  icone: 'payments',
                  titulo: 'Pagar comissão',
                  classe: 'ok',
                  onClick: (x) => this.iniciarPagamento(x.id),
                },
              ]
            : [],
      },
    },
  ];
  readonly resumoComissoes = signal<ComissaoResumo[]>([]);

  readonly POR_PAGINA = 15;
  readonly novaMesa = signal(false);
  readonly abrindo = signal(false);
  readonly fechando = signal(false);
  readonly modo = signal<'pagar' | 'faturar'>('pagar');
  readonly pagando = signal<number | null>(null);
  readonly cancelando = signal<'item' | 'comanda' | null>(null);
  readonly cancelandoItem = signal<number | null>(null);
  readonly comandasPage = signal(1);
  readonly comandasTotal = signal(0);
  readonly comissoesPage = signal(1);
  readonly comissoesTotal = signal(0);

  readonly mesasAtivas = computed(() => this.mesas().filter((m) => m.ativo));
  readonly mesasInativas = computed(() => this.mesas().filter((m) => !m.ativo));
  readonly comandasTotalPaginas = computed(() =>
    Math.max(1, Math.ceil(this.comandasTotal() / this.POR_PAGINA)),
  );
  readonly comissoesTotalPaginas = computed(() =>
    Math.max(1, Math.ceil(this.comissoesTotal() / this.POR_PAGINA)),
  );

  readonly mesasLivres = computed(() => this.mesasAtivas().filter((m) => m.idcomanda === null));
  readonly garconsAtivos = computed(() => this.garcons().filter((g) => g.ativo));

  /* workspace — listas filtradas */
  private readonly qAtend = () => buscaNormalizada(this.buscaAtend());
  readonly mesasVisiveis = computed(() => {
    const q = this.qAtend();
    const f = this.filtroLista();
    return this.mesasAtivas().filter((m) => {
      if (f === 'livre' && m.idcomanda !== null) return false;
      if (f === 'ocupada' && m.idcomanda === null) return false;
      return !q || String(m.numero).toLowerCase().includes(q);
    });
  });
  readonly quartosVisiveis = computed(() => {
    const q = this.qAtend();
    const f = this.filtroLista();
    return this.reservasEstadia().filter((r) => {
      const consumo = this.quartoTemConsumo(r);
      if (f === 'livre' && consumo) return false;
      if (f === 'ocupada' && !consumo) return false;
      return (
        !q ||
        this.numeroQuarto(r).includes(q) ||
        buscaNormalizada(r.acomodacao_nome ?? '').includes(q) ||
        buscaNormalizada(r.cliente_nome ?? '').includes(q)
      );
    });
  });
  readonly balcaoVisiveis = computed(() => {
    const q = this.qAtend();
    return this.comandasAbertas().filter(
      (c) => c.tipo === 'balcao' && (!q || buscaNormalizada(c.rotulo ?? 'balcão').includes(q)),
    );
  });
  readonly categorias = computed(() => {
    const set = new Set<string>();
    for (const i of this.itensVenda()) if (i.categoria_nome) set.add(i.categoria_nome);
    return [...set].sort();
  });
  readonly itensFiltrados = computed(() => {
    const cat = this.catProd();
    const q = this.buscaProd().trim().toLowerCase();
    return this.itensVenda().filter(
      (i) => (!cat || i.categoria_nome === cat) && (!q || i.nome.toLowerCase().includes(q)),
    );
  });

  readonly mesaForm = new FormGroup({
    numero: new FormControl('', { nonNullable: true, validators: [Validators.required] }),
    lugares: new FormControl(4, { nonNullable: true, validators: [Validators.min(1)] }),
  });
  readonly abrirForm = new FormGroup({
    tipo: new FormControl<'mesa' | 'quarto' | 'balcao'>('balcao', { nonNullable: true }),
    idmesa: new FormControl<number | null>(null),
    idreserva: new FormControl<number | null>(null),
    idgarcom: new FormControl<number | null>(null),
    rotulo: new FormControl('', { nonNullable: true }),
  });
  readonly fecharForm = new FormGroup({
    idconta_financeira: new FormControl<number | null>(null),
    idforma_pagamento: new FormControl<number | null>(null),
    desconto: new FormControl<number | null>(null),
  });
  readonly garcomForm = new FormGroup({
    idfuncionario: new FormControl<number | null>(null, { validators: [Validators.required] }),
    percentual: new FormControl<number | null>(null, {
      validators: [Validators.required, Validators.min(0), Validators.max(100)],
    }),
  });
  readonly pagarForm = new FormGroup({
    idconta_financeira: new FormControl<number | null>(null, { validators: [Validators.required] }),
    idforma_pagamento: new FormControl<number | null>(null),
  });
  readonly filtroStatus = new FormControl<string | null>('aberta');
  readonly cancelForm = new FormGroup({
    motivo: new FormControl('', { nonNullable: true, validators: [Validators.required] }),
  });

  /** Foco inicial ao abrir fechamento/cancelamento — padrão do ConfirmDialog. */

  constructor() {
    effect(() => {
      if (this.fechando() || this.cancelando()) {
        this.modalVoltar()?.nativeElement.focus();
      }
    });
    // deltas das triggers PDV → recarrega a aba ativa (mesas/comandas/comissões)
    let ultimo = -1;
    effect(() => {
      const v = this.rt.mudanca(
        'pdv_mesa',
        'pdv_comanda',
        'pdv_comanda_item',
        'pdv_garcom',
        'pdv_comissao',
        'reserva',
        'consumo',
        'item_consumido',
      );
      if (ultimo < 0) {
        ultimo = v;
        return;
      }
      if (v !== ultimo) {
        ultimo = v;
        untracked(() => {
          if (!this.estacao() && this.painelIniciado) this.atualizarAba();
        });
      }
    });
  }

  ngOnInit(): void {
    this.sincronizarEstacao();
    this.router.events.pipe(
      filter((e) => e instanceof NavigationEnd),
      takeUntilDestroyed(this.destroyRef),
    ).subscribe(() => this.sincronizarEstacao());
    this.filtroStatus.valueChanges.pipe(takeUntilDestroyed(this.destroyRef)).subscribe(() => {
      this.comandasPage.set(1);
      this.carregarComandas();
    });
  }

  private estacaoDaRota(): 'cozinha' | 'cafe' | null {
    const rota = this.route.snapshot.firstChild?.routeConfig?.path;
    return rota === 'cozinha' || rota === 'cafe' ? rota : null;
  }

  private sincronizarEstacao(): void {
    const anterior = this.estacao();
    const atual = this.estacaoDaRota();
    this.estacao.set(atual);
    if (atual) return;
    if (!this.painelIniciado) this.carregarPainel();
    else if (anterior) this.atualizarAba();
  }

  carregarPainel(): void {
    if (this.carregandoPainel()) return;
    this.carregandoPainel.set(true);
    this.erroPainel.set(false);
    const seq = ++this.seqLista;
    const seqAbertas = ++this.seqAbertas;
    const seqEstadias = ++this.seqEstadias;
    // Boot consolidado — 9 leituras em 1 request. Refreshes pós-ação
    // continuam nas chamadas direcionadas (carregarComandas & cia).
    this.pdvApi
      .painelPdv({
        status: this.filtroStatus.value,
        page: 1,
        porPagina: this.POR_PAGINA,
      })
      .subscribe({
        next: (p) => {
          this.mesas.set(p.mesas);
          if (seq === this.seqLista) {
            this.comandas.set(p.comandas.items);
            this.comandasTotal.set(p.comandas.total);
          }
          if (seqAbertas === this.seqAbertas) this.comandasAbertas.set(p.comandas_abertas);
          this.garcons.set(p.garcons);
          this.itensVenda.set(p.itens_venda);
          this.contas.set(p.contas.filter((x) => x.ativo));
          this.formas.set(p.formas.filter((x) => x.ativo));
          this.funcionarios.set(p.funcionarios);
          if (seqEstadias === this.seqEstadias) this.reservasEstadia.set(p.reservas_estadia);
          this.painelIniciado = true;
          this.carregandoPainel.set(false);
          if (this.aba() === 'garcons') this.carregarComissoes();
        },
        error: () => {
          this.carregandoPainel.set(false);
          this.erroPainel.set(true);
        },
      });
  }

  mudarAba(a: Aba): void {
    const mudou = this.aba() !== a;
    this.aba.set(a);
    if (this.estacao()) {
      void this.router.navigate(['/pdv']);
    } else if (mudou && this.painelIniciado) {
      this.atualizarAba();
    }
  }

  private atualizarAba(): void {
    switch (this.aba()) {
      case 'mesas':
        if (this.comanda()) this.recarregarComanda(false);
        else this.atualizarAtendimentos(this.tipoAtend());
        break;
      case 'comandas':
        this.carregarComandas();
        break;
      case 'garcons':
        this.carregarComissoes();
        break;
    }
  }

  carregarMesas(): void {
    this.pdvApi.listarMesas().subscribe({
      next: (m) => this.mesas.set(m),
      error: () => this.notify.erro('Falha ao carregar mesas.'),
    });
  }

  carregarComandas(): void {
    const seq = ++this.seqLista;
    this.erroComandas.set(false);
    this.carregandoComandas.set(true);
    this.pdvApi
      .listarComandas({
        status: this.filtroStatus.value,
        page: this.comandasPage(),
        porPagina: this.POR_PAGINA,
      })
      .subscribe({
        next: (p) => {
          if (seq !== this.seqLista) return;
          this.comandas.set(p.items);
          this.comandasTotal.set(p.total);
          this.carregandoComandas.set(false);
        },
        error: () => {
          if (seq !== this.seqLista) return;
          this.erroComandas.set(true);
          this.carregandoComandas.set(false);
        },
      });
  }

  abrirAreaAtendimento(tipo: 'mesa' | 'quarto' | 'balcao'): void {
    if (this.salvando()) return;
    const voltando = !!this.comanda() || this.carregandoComanda();
    if (voltando) this.fecharDetalhe(false);
    if (this.aba() !== 'mesas' || this.estacao()) {
      this.mudarTipoAtend(tipo, false);
      this.mudarAba('mesas');
      return;
    }
    if (this.tipoAtend() !== tipo) this.mudarTipoAtend(tipo);
    else if (voltando) this.atualizarAtendimentos(tipo);
  }

  mudarTipoAtend(tipo: 'mesa' | 'quarto' | 'balcao', atualizar = true): void {
    if (this.tipoAtend() === tipo) return;
    this.limparSelecao();
    this.filtroLista.set('todas');
    this.tipoAtend.set(tipo);
    if (atualizar) this.atualizarAba();
  }

  carregarEstadias(concluir?: () => void): void {
    const seq = ++this.seqEstadias;
    this.erroEstadias.set(false);
    this.carregandoEstadias.set(true);
    this.pdvApi.listarEstadias().pipe(takeUntilDestroyed(this.destroyRef)).subscribe({
      next: (estadias) => {
        if (seq === this.seqEstadias) {
          this.reservasEstadia.set(estadias);
          this.carregandoEstadias.set(false);
        }
        concluir?.();
      },
      error: () => {
        if (seq === this.seqEstadias) {
          this.erroEstadias.set(true);
          this.carregandoEstadias.set(false);
        }
        concluir?.();
      },
    });
  }

  paginarComandas(p: number): void {
    this.comandasPage.set(p);
    this.carregarComandas();
  }

  paginarComissoes(p: number): void {
    this.comissoesPage.set(p);
    this.carregarComissoes();
  }

  carregarGarcons(): void {
    this.pdvApi.listarGarcons().subscribe({
      next: (g) => this.garcons.set(g),
      error: () => {},
    });
  }

  carregarComissoes(): void {
    this.comunicacaoApi
      .listarComissoes({ page: this.comissoesPage(), porPagina: this.POR_PAGINA })
      .subscribe({
        next: (p) => {
          this.comissoes.set(p.items);
          this.comissoesTotal.set(p.total);
        },
        error: () => this.notify.erro('Falha ao carregar comissões.'),
      });
    this.pdvApi.resumoComissoes().subscribe({
      next: (r) => this.resumoComissoes.set(r),
      error: () => {},
    });
  }

  // -------------------------------------------------------------------- mesas

  criarMesa(): void {
    const v = this.mesaForm.getRawValue();
    this.pdvApi.criarMesa(v.numero.trim(), v.lugares).subscribe({
      next: () => {
        this.notify.ok('Mesa criada.');
        this.mesaForm.reset({ numero: '', lugares: 4 });
        this.novaMesa.set(false);
        this.carregarMesas();
      },
      error: (e) => this.notify.erro(e?.error?.erro?.mensagem ?? 'Falha ao criar mesa.'),
    });
  }

  clicarMesa(m: MesaView): void {
    if (m.idcomanda !== null) {
      this.abrirDetalhe(m.idcomanda);
      return;
    }
    // mesa livre → abertura rápida na coluna de atendimentos
    this.selecao.set({ tipo: 'mesa', id: m.id, rotulo: String(m.numero) });
    this.abrirForm.patchValue({ tipo: 'mesa', idmesa: m.id, idreserva: null, rotulo: '' });
  }

  clicarQuarto(r: EstadiaPdvView): void {
    if (r.idcomanda_aberta != null) {
      this.abrirDetalhe(r.idcomanda_aberta);
      return;
    }
    this.selecao.set({ tipo: 'quarto', id: r.id, rotulo: this.numeroQuarto(r) });
    this.abrirForm.patchValue({ tipo: 'quarto', idreserva: r.id, idmesa: null, rotulo: '' });
  }

  numeroQuarto(r: EstadiaPdvView): string {
    return String(r.quarto_numero ?? r.acomodacao_numero ?? '—');
  }

  quartoTemConsumo(r: EstadiaPdvView): boolean {
    return r.consumo_lancado;
  }

  statusQuarto(r: EstadiaPdvView): string {
    if (this.quartoTemConsumo(r)) return 'Com consumo';
    return r.idcomanda_aberta != null ? 'Comanda aberta' : 'Em estadia';
  }

  resumoQuarto(r: EstadiaPdvView): string {
    return [
      `Quarto ${this.numeroQuarto(r)} — ${this.statusQuarto(r)}`,
      r.cliente_nome,
      r.consumo_lancado ? `Na conta: ${fmt(r.valor_lancado)}` : '',
      r.itens_abertos > 0 ? `Na comanda: ${fmt(r.valor_aberto)}` : '',
    ].filter(Boolean).join(', ');
  }

  novoBalcao(): void {
    this.tipoAtend.set('balcao');
    this.selecao.set({ tipo: 'balcao', id: null, rotulo: '' });
    this.abrirForm.patchValue({ tipo: 'balcao', idmesa: null, idreserva: null, rotulo: '' });
    this.focarDepoisDeRenderizar('pdv-balcao-nome');
  }

  private focarDepoisDeRenderizar(id: string): void {
    afterNextRender(() => document.getElementById(id)?.focus({ preventScroll: true }), {
      injector: this.injector,
    });
  }

  irParaComanda(): void {
    const painel = document.getElementById('pdv-comanda');
    painel?.focus({ preventScroll: true });
    painel?.scrollIntoView({ block: 'start' });
  }

  limparSelecao(): void {
    this.selecao.set(null);
    this.abrirForm.reset({
      tipo: 'balcao',
      idmesa: null,
      idreserva: null,
      idgarcom: null,
      rotulo: '',
    });
  }

  selecionada(idcomanda: number | null, idmesa: number): boolean {
    const sel = this.selecao();
    if (sel?.tipo === 'mesa' && sel.id === idmesa) return true;
    const com = this.comanda();
    return com !== null && idcomanda !== null && com.id === idcomanda;
  }

  eyebrowComanda(c: ComandaView): string {
    return c.tipo === 'mesa'
      ? 'Comanda da mesa'
      : c.tipo === 'quarto'
        ? 'Comanda do quarto'
        : 'Comanda do balcão';
  }

  rotuloStatus(s: string): string {
    return s === 'aberta' ? 'Aberta' : s === 'fechada' ? 'Fechada' : 'Cancelada';
  }

  /** Esc fecha qualquer modal aberto (fechamento/cancelamento). */
  fecharModais(): void {
    this.fechando.set(false);
    this.cancelando.set(null);
  }

  // ----------------------------------------------------------------- comandas

  setTipo(t: 'mesa' | 'quarto' | 'balcao'): void {
    this.abrirForm.patchValue({ tipo: t, idmesa: null, idreserva: null });
  }

  abrirValido(): boolean {
    const v = this.abrirForm.getRawValue();
    if (v.tipo === 'mesa') return v.idmesa !== null;
    if (v.tipo === 'quarto') return v.idreserva !== null;
    return v.rotulo.trim().length > 0;
  }

  abrirComanda(): void {
    if (this.salvando() || !this.abrirValido()) return;
    const v = this.abrirForm.getRawValue();
    this.salvando.set(true);
    this.pdvApi
      .abrirComanda({
        tipo: v.tipo,
        idmesa: v.idmesa,
        idreserva: v.tipo === 'quarto' ? v.idreserva : null,
        idgarcom: v.idgarcom,
        rotulo: v.rotulo.trim() || null,
      })
      .subscribe({
        next: (c) => {
          this.salvando.set(false);
          this.notify.ok(`Comanda Nº${c.id} aberta.`);
          this.abrindo.set(false);
          this.selecao.set(null);
          this.abrirForm.reset({
            tipo: 'balcao',
            idmesa: null,
            idreserva: null,
            idgarcom: null,
            rotulo: '',
          });
          this.atualizarAtendimentos(v.tipo);
          this.abrirDetalhe(c.id);
        },
        error: (e) => {
          this.salvando.set(false);
          this.notify.erro(e?.error?.erro?.mensagem ?? 'Falha ao abrir comanda.');
        },
      });
  }

  abrirDetalhe(id: number): void {
    this.aba.set('mesas');
    this.selecao.set(null);
    this.comanda.set(null);
    this.itens.set([]);
    this.carregandoComanda.set(true);
    const seq = ++this.seqComanda;
    forkJoin({ comanda: this.pdvApi.buscarComanda(id), itens: this.pdvApi.itensComanda(id) }).subscribe({
      next: ({ comanda: c, itens }) => {
        if (seq !== this.seqComanda) return;
        this.tipoAtend.set(c.tipo);
        this.comanda.set(c);
        this.itens.set(itens);
        this.carregandoComanda.set(false);
        this.fechando.set(false);
        this.cancelando.set(null);
        this.focarDepoisDeRenderizar('busca-prod');
      },
      error: (e) => {
        if (seq !== this.seqComanda) return;
        this.carregandoComanda.set(false);
        this.notify.erro(e?.error?.erro?.mensagem ?? 'Não foi possível carregar a comanda.');
      },
    });
  }

  fecharDetalhe(atualizarAtendimentos = true): void {
    ++this.seqComanda;
    this.carregandoComanda.set(false);
    this.comanda.set(null);
    this.itens.set([]);
    this.fechando.set(false);
    this.cancelando.set(null);
    if (atualizarAtendimentos) this.atualizarAtendimentos(this.tipoAtend());
  }

  private atualizarAtendimentos(tipo: 'mesa' | 'quarto' | 'balcao'): void {
    if (tipo === 'mesa') this.carregarMesas();
    else if (tipo === 'quarto') this.carregarEstadias();
    else this.carregarAbertas();
  }

  carregarAbertas(): void {
    const seq = ++this.seqAbertas;
    this.pdvApi.listarComandas({ status: 'aberta', page: 1, porPagina: 100 }).subscribe({
      next: (p) => { if (seq === this.seqAbertas) this.comandasAbertas.set(p.items); },
      error: () => {},
    });
  }

  private recarregarComanda(catalogo = true): void {
    const id = this.comanda()?.id;
    if (!id || this.carregandoComanda()) return;
    const seq = ++this.seqComanda;
    forkJoin({ comanda: this.pdvApi.buscarComanda(id), itens: this.pdvApi.itensComanda(id) }).subscribe({
      next: ({ comanda, itens }) => {
        if (seq !== this.seqComanda) return;
        this.comanda.set(comanda);
        this.itens.set(itens);
      },
      error: () => {},
    });
    if (catalogo) this.pdvApi.itensVenda().subscribe({ next: (i) => this.itensVenda.set(i), error: () => {} });
  }

  // -------------------------------------------------------------------- itens

  adicionarProduto(i: ItemVendaView): void {
    const com = this.comanda();
    if (!com || com.status !== 'aberta' || this.salvando()) return;
    this.salvando.set(true);
    this.pdvApi.adicionarItem(com.id, i.id, 1).subscribe({
      next: () => {
        this.salvando.set(false);
        this.recarregarComanda();
      },
      error: (e) => {
        this.salvando.set(false);
        this.notify.erro(e?.error?.erro?.mensagem ?? 'Falha ao lançar item.');
      },
    });
  }

  entregarItem(iditem: number): void {
    const com = this.comanda();
    if (!com) return;
    this.pdvApi.entregarItem(com.id, iditem).subscribe({
      next: () => this.recarregarComanda(),
      error: (e) => this.notify.erro(e?.error?.erro?.mensagem ?? 'Falha ao marcar entregue.'),
    });
  }

  iniciarCancelamento(tipo: 'item' | 'comanda', iditem?: number): void {
    this.cancelando.set(tipo);
    this.cancelandoItem.set(iditem ?? null);
    this.fechando.set(false);
    this.cancelForm.reset({ motivo: '' });
  }

  confirmarCancelamento(): void {
    const com = this.comanda();
    const tipo = this.cancelando();
    const motivo = this.cancelForm.getRawValue().motivo.trim();
    if (!com || !tipo || !motivo) return;
    this.salvando.set(true);
    const ok = (msg: string) => {
      this.salvando.set(false);
      this.cancelando.set(null);
      this.notify.ok(msg);
    };
    const erro = (e: { error?: { erro?: { mensagem?: string } } }) => {
      this.salvando.set(false);
      this.notify.erro(
        e?.error?.erro?.mensagem ?? `Falha ao cancelar ${tipo === 'item' ? 'item' : 'comanda'}.`,
      );
    };
    if (tipo === 'item') {
      this.pdvApi.cancelarItem(com.id, this.cancelandoItem()!, motivo).subscribe({
        next: () => {
          ok('Item cancelado — estoque devolvido.');
          this.recarregarComanda();
        },
        error: erro,
      });
    } else {
      this.pdvApi.cancelarComanda(com.id, motivo).subscribe({
        next: () => {
          ok('Comanda cancelada — itens devolvidos ao estoque.');
          this.fecharDetalhe();
        },
        error: erro,
      });
    }
  }

  // -------------------------------------------------------------- fechamento

  iniciarFechamento(): void {
    const c = this.comanda();
    if (!c || !this.temItensAtivos()) return;
    this.modo.set(c.tipo === 'quarto' ? 'faturar' : 'pagar');
    this.fecharForm.reset();
    this.fechando.set(true);
  }

  readonly temItensAtivos = computed(() => this.itens().some((item) => item.status !== 'cancelado'));

  fecharValido(): boolean {
    const v = this.fecharForm.getRawValue();
    if (this.modo() === 'faturar') return this.comanda()?.tipo === 'quarto' && !!this.comanda()?.idreserva;
    return v.idconta_financeira !== null && v.idforma_pagamento !== null;
  }

  fecharComanda(): void {
    const com = this.comanda();
    if (!com || this.salvando() || !this.fecharValido() || !this.temItensAtivos()) return;
    const v = this.fecharForm.getRawValue();
    const modo = this.modo();
    this.salvando.set(true);
    this.pdvApi
      .fecharComanda(com.id, {
        modo,
        desconto: v.desconto,
        idconta_financeira: v.idconta_financeira,
        idforma_pagamento: v.idforma_pagamento,
      })
      .subscribe({
        next: (c) => {
          this.notify.ok(
            modo === 'pagar'
              ? `Comanda Nº${c.id} fechada — ${fmt(c.total)} recebidos.`
              : `${fmt(c.total)} lançado na reserva Nº${c.idreserva}. O pagamento fica para o check-out.`,
          );
          if (modo === 'faturar') {
            // Aguarda o resumo consistente do quarto antes de mostrar o cartão.
            // Não soma localmente (outro terminal pode ter lançado mais itens).
            this.carregarEstadias(() => {
              this.salvando.set(false);
              if (this.comanda()?.id === c.id) this.fecharDetalhe(false);
            });
          } else {
            this.salvando.set(false);
            if (this.comanda()?.id === c.id) this.fecharDetalhe();
          }
        },
        error: (e) => {
          this.salvando.set(false);
          this.notify.erro(e?.error?.erro?.mensagem ?? 'Falha ao fechar comanda.');
        },
      });
  }

  // ----------------------------------------------------------------- garçons

  salvarGarcom(): void {
    const v = this.garcomForm.getRawValue();
    if (v.idfuncionario === null || v.percentual === null) return;
    this.pdvApi.salvarGarcom(v.idfuncionario, v.percentual, true).subscribe({
      next: () => {
        this.notify.ok('Garçom configurado.');
        this.garcomForm.reset({ idfuncionario: null, percentual: null });
        this.carregarGarcons();
      },
      error: (e) => this.notify.erro(e?.error?.erro?.mensagem ?? 'Falha ao salvar garçom.'),
    });
  }

  toggleMesa(m: MesaView): void {
    this.pdvApi.statusMesa(m.id, !m.ativo).subscribe({
      next: () => {
        this.notify.ok(`Mesa ${m.numero} ${m.ativo ? 'desativada' : 'reativada'}.`);
        this.carregarMesas();
      },
      error: (e) => this.notify.erro(e?.error?.erro?.mensagem ?? 'Falha ao atualizar mesa.'),
    });
  }

  toggleGarcom(g: GarcomView): void {
    this.pdvApi.salvarGarcom(g.idfuncionario, num(g.percentual), !g.ativo).subscribe({
      next: () => {
        this.notify.ok(`${g.funcionario_nome} ${g.ativo ? 'desativado' : 'reativado'}.`);
        this.carregarGarcons();
      },
      error: (e) => this.notify.erro(e?.error?.erro?.mensagem ?? 'Falha ao atualizar garçom.'),
    });
  }

  // ---------------------------------------------------------------- comissões

  iniciarPagamento(id: number): void {
    this.pagando.set(id);
  }

  pagarComissao(id: number): void {
    const v = this.pagarForm.getRawValue();
    if (v.idconta_financeira === null) return;
    this.salvando.set(true);
    this.pdvApi.pagarComissao(id, v.idconta_financeira, v.idforma_pagamento).subscribe({
      next: () => {
        this.salvando.set(false);
        this.notify.ok('Comissão paga — lançamento gerado no financeiro.');
        this.pagando.set(null);
        this.pagarForm.reset({ idconta_financeira: null, idforma_pagamento: null });
        this.carregarComissoes();
      },
      error: (e) => {
        this.salvando.set(false);
        this.notify.erro(e?.error?.erro?.mensagem ?? 'Falha ao pagar comissão.');
      },
    });
  }
}
