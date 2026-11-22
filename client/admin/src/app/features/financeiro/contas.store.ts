// Lógica e estado de contas — separada da camada de UI (contas.component.ts).
// O componente herda os membros; templates e comportamento não mudam.
import { computed, effect, inject } from '@angular/core';
import { RealtimeService } from '@core/services/realtime.service';
import { FormControl, FormGroup, Validators } from '@angular/forms';
import { FinanceiroApi } from '@core/api/financeiro.api';
import { PagamentosApi } from '@core/api/pagamentos.api';
import { num } from '@core/utils/num.utils';
import { BaixaView, ContaFinanceira, LancamentoView, PlanoConta, StatusLancamento, TipoLancamento } from '@core/models/financeiro.models';
import { FormaPagamento } from '@core/models/pagamentos.models';
import { NotifyService } from '@core/services/notify.service';
import { TourService } from '@core/services/tour.service';
import type { ColDef, ValueFormatterParams, ValueGetterParams } from 'ag-grid-community';
import { AcaoDef, AcoesCell, DataAlertaCell, StatusChipCell, TextoSubCell } from '@shared/data-grid/grid-cells';

const BRL = new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' });
const fmt = (v: string | number | null | undefined) => BRL.format(num(v));

const STATUS: Record<StatusLancamento, { rotulo: string; cls: string }> = {
  aberto: { rotulo: 'Em aberto', cls: 'st-aberto' },
  parcial: { rotulo: 'Parcial', cls: 'st-parcial' },
  liquidado: { rotulo: 'Liquidado', cls: 'st-liquidado' },
  cancelado: { rotulo: 'Cancelado', cls: 'st-cancelado' },
};

type Aba = 'receber' | 'pagar';

function hojeIso(): string {
  const d = new Date();
  const p = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
}
import { patchState, signalStore, withComputed, withHooks, withMethods, withProps, withState } from '@ngrx/signals';

interface FinContasState {
  aba: Aba;
  itens: LancamentoView[];
  contas: ContaFinanceira[];
  saldos: Record<number, number>;
  plano: PlanoConta[];
  pagamentos: FormaPagamento[];
  carregando: boolean;
  salvando: boolean;
  formAberto: boolean;
  cfFormAberto: boolean;
  baixaAberta: number | null;
  baixasAbertas: number | null;
  baixas: BaixaView[];
  page: number;
  total: number;
}

const STATUS_TOM: Record<StatusLancamento, 'ok' | 'aviso' | 'erro' | 'neutro' | 'info'> = { aberto: 'aviso', parcial: 'info', liquidado: 'ok', cancelado: 'neutro' };

export const FinContasStore = signalStore(
  withState<FinContasState>({
    aba: 'receber',
    itens: [],
    contas: [],
    saldos: {},
    plano: [],
    pagamentos: [],
    carregando: true,
    salvando: false,
    formAberto: false,
    cfFormAberto: false,
    baixaAberta: null,
    baixasAbertas: null,
    baixas: [],
    page: 1,
    total: 0,
  }),
  withProps(() => ({
    STATUS: STATUS,
    fmt: fmt,
    num: num,
    statusCtrl: new FormControl<string>('', { nonNullable: true }),
    vencidosCtrl: new FormControl<boolean>(false, { nonNullable: true }),
    buscaCtrl: new FormControl<string>('', { nonNullable: true }),
    colunas: undefined as unknown as ColDef<LancamentoView>[] /* lateInit */,
    form: new FormGroup({
    tipo: new FormControl<TipoLancamento>('receber', { nonNullable: true }),
    descricao: new FormControl('', { nonNullable: true, validators: [Validators.required] }),
    favorecido: new FormControl('', { nonNullable: true }),
    valor: new FormControl<number | null>(null, {
      validators: [Validators.required, Validators.min(0.01)],
    }),
    vencimento: new FormControl(hojeIso(), {
      nonNullable: true,
      validators: [Validators.required],
    }),
    parcelas: new FormControl<number>(1, { nonNullable: true }),
    idplano_conta: new FormControl<number | null>(null),
    idconta_financeira: new FormControl<number | null>(null),
    observacao: new FormControl('', { nonNullable: true }),
  }),
    cfForm: new FormGroup({
    nome: new FormControl('', { nonNullable: true, validators: [Validators.required] }),
    tipo: new FormControl<'banco' | 'caixa' | 'aplicacao'>('banco', { nonNullable: true }),
    banco: new FormControl('', { nonNullable: true }),
    agencia: new FormControl('', { nonNullable: true }),
    conta: new FormControl('', { nonNullable: true }),
    saldo_inicial: new FormControl<number | null>(0),
  }),
    baixaForm: new FormGroup({
    idconta_financeira: new FormControl<number | null>(null, { validators: [Validators.required] }),
    valor: new FormControl<number | null>(null, {
      validators: [Validators.required, Validators.min(0.01)],
    }),
    data: new FormControl(hojeIso(), { nonNullable: true }),
    idforma_pagamento: new FormControl<number | null>(null),
    observacao: new FormControl('', { nonNullable: true }),
  }),
  })),
  withComputed((store) => ({
    totalPaginas: computed(() => Math.max(1, Math.ceil(store.total() / 20))),
  })),
  withComputed((store) => ({
    planoFiltrado: computed(() =>
    store.plano().filter((p) => p.tipo === store.form.controls.tipo.value),
  ),
  })),
  withComputed((store) => ({
    lancBaixa: computed(
    () => store.itens().find((i) => i.id === store.baixaAberta()) ?? null,
  ),
  })),
  withComputed((store) => ({
    lancBaixas: computed(
    () => store.itens().find((i) => i.id === store.baixasAbertas()) ?? null,
  ),
  })),
  withMethods(
    (store,
      rt = inject(RealtimeService),
      financeiroApi = inject(FinanceiroApi),
      pagamentosApi = inject(PagamentosApi),
      notify = inject(NotifyService),
      tour = inject(TourService),
    ) => {
      let buscaTimer: ReturnType<typeof setTimeout> | null = null;

      return {
        recarregarAuxiliares(): void {
            financeiroApi.listarContasFinanceiras(true).subscribe({
              next: (cs) => {
                patchState(store, { contas: cs });
                for (const c of cs) {
                  financeiroApi.saldoConta(c.id).subscribe({
                    next: (r) => patchState(store, { saldos: ((s) => ({ ...s, [c.id]: num(r.saldo) }))(store.saldos()) }),
                    error: () => undefined,
                  });
                }
              },
              error: (e) => notify.erro(e),
            });
            financeiroApi.listarPlanoContas(false).subscribe({
              next: (p) => patchState(store, { plano: p }),
              error: () => undefined,
            });
            pagamentosApi.listarPagamentos().subscribe({
              next: (p) => patchState(store, { pagamentos: p }),
              error: () => undefined,
            });
          },
        carregar(): void {
            patchState(store, { carregando: true });
            financeiroApi
              .listarLancamentos({
                tipo: store.aba(),
                status: (store.statusCtrl.value || null) as StatusLancamento | null,
                vencidos: store.vencidosCtrl.value,
                busca: store.buscaCtrl.value || null,
                page: store.page(),
              })
              .subscribe({
                next: (p) => {
                  patchState(store, { itens: p.items });
                  patchState(store, { total: p.total });
                  patchState(store, { carregando: false });
                },
                error: (e) => {
                  patchState(store, { carregando: false });
                  notify.erro(e);
                },
              });
          },
        mudarAba(a: Aba): void {
            patchState(store, { aba: a });
            this.pagina(1);
          },
        pagina(p: number): void {
            patchState(store, { page: p });
            this.fecharBaixa();
            patchState(store, { baixasAbertas: null });
            this.carregar();
          },
        toggleForm(): void {
            patchState(store, { formAberto: ((v) => !v)(store.formAberto()) });
          },
        toggleCfForm(): void {
            patchState(store, { cfFormAberto: ((v) => !v)(store.cfFormAberto()) });
          },
        salvar(): void {
            if (store.form.invalid) return;
            patchState(store, { salvando: true });
            const v = store.form.getRawValue();
            financeiroApi
              .criarLancamento({
                tipo: v.tipo,
                descricao: v.descricao.trim(),
                favorecido: v.favorecido.trim() || null,
                valor: Number(v.valor),
                vencimento: v.vencimento,
                parcelas: v.parcelas > 1 ? v.parcelas : null,
                idplano_conta: v.idplano_conta,
                idconta_financeira: v.idconta_financeira,
                observacao: v.observacao.trim() || null,
              })
              .subscribe({
                next: (criados) => {
                  patchState(store, { salvando: false });
                  notify.ok(
                    criados.length > 1 ? `${criados.length} parcelas criadas.` : 'Lançamento criado.',
                  );
                  store.form.reset({
                    tipo: v.tipo,
                    descricao: '',
                    favorecido: '',
                    valor: null,
                    vencimento: hojeIso(),
                    parcelas: 1,
                    idplano_conta: null,
                    idconta_financeira: null,
                    observacao: '',
                  });
                  patchState(store, { formAberto: false });
                  this.carregar();
                },
                error: (e) => {
                  patchState(store, { salvando: false });
                  notify.erro(e);
                },
              });
          },
        salvarConta(): void {
            if (store.cfForm.invalid) return;
            const v = store.cfForm.getRawValue();
            financeiroApi
              .criarContaFinanceira({
                nome: v.nome.trim(),
                tipo: v.tipo,
                banco: v.banco.trim() || null,
                agencia: v.agencia.trim() || null,
                conta: v.conta.trim() || null,
                saldo_inicial: v.saldo_inicial ?? 0,
              })
              .subscribe({
                next: () => {
                  notify.ok('Conta criada.');
                  store.cfForm.reset({
                    nome: '',
                    tipo: 'banco',
                    banco: '',
                    agencia: '',
                    conta: '',
                    saldo_inicial: 0,
                  });
                  patchState(store, { cfFormAberto: false });
                  this.recarregarAuxiliares();
                },
                error: (e) => notify.erro(e),
              });
          },
        abrirBaixa(l: LancamentoView): void {
            patchState(store, { baixasAbertas: null });
            patchState(store, { baixaAberta: l.id });
            store.baixaForm.patchValue({ valor: num(l.saldo), data: hojeIso() });
            const conta =
              store.contas().find((c) => c.ativo && c.tipo === 'banco') ??
              store.contas().find((c) => c.ativo);
            store.baixaForm.patchValue({ idconta_financeira: conta?.id ?? null });
          },
        fecharBaixa(): void {
            patchState(store, { baixaAberta: null });
          },
        confirmarBaixa(l: LancamentoView): void {
            if (store.baixaForm.invalid) return;
            const v = store.baixaForm.getRawValue();
            financeiroApi
              .baixarLancamento(l.id, {
                idconta_financeira: Number(v.idconta_financeira),
                valor: Number(v.valor),
                data: v.data || null,
                idforma_pagamento: v.idforma_pagamento,
                observacao: v.observacao.trim() || null,
              })
              .subscribe({
                next: (r) => {
                  notify.ok(
                    r.lancamento.status === 'liquidado' ? 'Título liquidado.' : 'Baixa parcial registrada.',
                  );
                  this.fecharBaixa();
                  this.carregar();
                  this.recarregarAuxiliares();
                },
                error: (e) => notify.erro(e),
              });
          },
        cancelar(l: LancamentoView): void {
            if (!confirm(`Cancelar "${l.descricao}"? As baixas serão desconsideradas.`)) return;
            financeiroApi.cancelarLancamento(l.id).subscribe({
              next: () => {
                notify.ok('Lançamento cancelado.');
                this.carregar();
              },
              error: (e) => notify.erro(e),
            });
          },
        toggleBaixas(id: number): void {
            if (store.baixasAbertas() === id) {
              patchState(store, { baixasAbertas: null });
              return;
            }
            patchState(store, { baixasAbertas: id });
            financeiroApi.listarBaixas(id).subscribe({
              next: (b) => patchState(store, { baixas: b }),
              error: (e) => notify.erro(e),
            });
          },
        iconeConta(tipo: string): string {
            return tipo === 'banco' ? 'account_balance' : tipo === 'caixa' ? 'point_of_sale' : 'savings';
          },
        iniciarTour(): void {
            tour.iniciar([
              {
                popover: {
                  title: 'Contas a pagar e receber',
                  description:
                    'A tesouraria da pousada: cada título tem vencimento, baixa ' +
                    'parcial ou total e fica amarrado a uma conta financeira.',
                },
              },
              {
                element: '#tour-novo',
                popover: {
                  title: 'Novo lançamento',
                  description:
                    'Crie títulos a pagar (fornecedor, conta de luz) ou a receber — ' +
                    'eles alimentam o <b>fluxo de caixa previsto</b> automaticamente.',
                  side: 'bottom',
                },
              },
              {
                element: '#tour-abas',
                popover: {
                  title: 'Pagar × Receber',
                  description:
                    'Alterne as visões. Vencidos acendem em vermelho na grade — ' +
                    'registre a <b>baixa</b> quando o dinheiro sair ou entrar.',
                  side: 'bottom',
                },
              },
            ]);
          },
      };
    },
  ),
  withHooks({
    onInit(store,
        rt = inject(RealtimeService)) {
      let buscaTimer: ReturnType<typeof setTimeout> | undefined;
      
      store.colunas = [
    {
      headerName: 'Descrição',
      field: 'descricao',
      flex: 2,
      minWidth: 220,
      cellRenderer: TextoSubCell,
      cellRendererParams: {
        titulo: (l: LancamentoView) => l.descricao,
        sub: (l: LancamentoView) => (l.idreserva ? `Reserva Nº${l.idreserva}` : ''),
      },    },
    {
      headerName: 'Favorecido',
      field: 'favorecido',
      flex: 1.2,
      minWidth: 150,
      valueGetter: (p: ValueGetterParams) => p.data?.favorecido ?? p.data?.cliente_nome ?? '—',
    },
    {
      headerName: 'Classificação',
      field: 'plano_conta',
      width: 160,
      cellRenderer: StatusChipCell,
      cellRendererParams: {
        rotulo: (l: LancamentoView) => l.plano_conta ?? '—',
        tom: () => 'info',
      },
    },
    {
      headerName: 'Vencimento',
      field: 'vencimento',
      width: 130,
      cellRenderer: DataAlertaCell,
      cellRendererParams: {
        data: (l: LancamentoView) => l.vencimento,
        alerta: (l: LancamentoView) => l.vencido,
      },
    },
    {
      headerName: 'Valor',
      field: 'valor',
      width: 120,
      type: 'numericColumn',
      valueFormatter: (p: ValueFormatterParams) => fmt(p.value),
    },
    {
      headerName: 'Saldo',
      field: 'saldo',
      width: 120,
      type: 'numericColumn',
      valueFormatter: (p: ValueFormatterParams) => fmt(p.value),
    },
    {
      headerName: 'Status',
      field: 'status',
      width: 115,
      cellRenderer: StatusChipCell,
      cellRendererParams: {
        rotulo: (l: LancamentoView) => STATUS[l.status].rotulo,
        tom: (l: LancamentoView) => STATUS_TOM[l.status],
      },
    },
    {
      headerName: 'Ações',
      width: 132,
      sortable: false,
      filter: false,
      resizable: false,
      cellRenderer: AcoesCell,
      cellRendererParams: {
        acoes: (l: LancamentoView): AcaoDef<LancamentoView>[] => [
          ...(l.status === 'aberto' || l.status === 'parcial'
            ? [
                {
                  icone: 'payments',
                  titulo: 'Dar baixa',
                  classe: 'ok',
                  onClick: (x: LancamentoView) => store.abrirBaixa(x),
                },
                {
                  icone: 'block',
                  titulo: 'Cancelar',
                  classe: 'perigo',
                  onClick: (x: LancamentoView) => store.cancelar(x),
                },
              ]
            : []),
          { icone: 'list', titulo: 'Ver baixas', onClick: (x) => store.toggleBaixas(x.id) },
        ],
      },
    },
  ];
      let ultimo = -1;
          effect(() => {
            const v = rt.mudanca('lancamento', 'baixa_lancamento', 'conta_financeira');
            if (ultimo < 0) {
              ultimo = v;
              return;
            }
            if (v !== ultimo) {
              ultimo = v;
              store.carregar();
            }
          });
      store.recarregarAuxiliares();
          store.carregar();
          store.statusCtrl.valueChanges.subscribe(() => store.pagina(1));
          store.vencidosCtrl.valueChanges.subscribe(() => store.pagina(1));
          store.buscaCtrl.valueChanges.subscribe(() => {
            if (buscaTimer) clearTimeout(buscaTimer);
            buscaTimer = setTimeout(() => store.pagina(1), 350);
          });
    },
  }),
);
export type FinContasStore = InstanceType<typeof FinContasStore>;
