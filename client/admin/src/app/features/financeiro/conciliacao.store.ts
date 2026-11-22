// Lógica e estado de conciliacao — separada da camada de UI (conciliacao.component.ts).
// O componente herda os membros; templates e comportamento não mudam.
import { computed, effect, inject } from '@angular/core';
import { RealtimeService } from '@core/services/realtime.service';
import { FormControl, FormGroup } from '@angular/forms';
import { FinanceiroApi } from '@core/api/financeiro.api';
import { num } from '@core/utils/num.utils';
import { ConciliacaoResumo, ContaFinanceira, ExtratoView, PlanoConta, StatusExtrato, SugestaoConciliacao } from '@core/models/financeiro.models';
import { NotifyService } from '@core/services/notify.service';
import { TourService } from '@core/services/tour.service';
import type { ColDef } from 'ag-grid-community';
import { AcaoDef, AcoesCell, DataAlertaCell, ScoreCell, StatusChipCell, TextoSubCell, ValorSinalCell } from '@shared/data-grid/grid-cells';

const BRL = new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' });
const fmt = (v: string | number | null | undefined) => BRL.format(num(v));
import { patchState, signalStore, withComputed, withHooks, withMethods, withProps, withState } from '@ngrx/signals';

interface FinConciliacaoState {
  contas: ContaFinanceira[];
  plano: PlanoConta[];
  itens: ExtratoView[];
  resumo: ConciliacaoResumo | null;
  sugestoes: SugestaoConciliacao[];
  status: StatusExtrato | null;
  carregando: boolean;
  carregandoSug: boolean;
  rodando: boolean;
  aberto: number | null;
  classAberto: number | null;
  page: number;
  total: number;
}

const TOM: Record<StatusExtrato, 'ok' | 'aviso' | 'neutro'> = {
    pendente: 'aviso',
    conciliado: 'ok',
    ignorado: 'neutro',
  };

export const FinConciliacaoStore = signalStore(
  withState<FinConciliacaoState>({
    contas: [],
    plano: [],
    itens: [],
    resumo: null,
    sugestoes: [],
    status: 'pendente',
    carregando: true,
    carregandoSug: false,
    rodando: false,
    aberto: null,
    classAberto: null,
    page: 1,
    total: 0,
  }),
  withProps(() => ({
    fmt: fmt,
    num: num,
    contaCtrl: new FormControl<number | null>(null),
    colunas: undefined as unknown as ColDef<ExtratoView>[] /* lateInit */,
    clsForm: new FormGroup({
    idplano_conta: new FormControl<number | null>(null),
    descricao: new FormControl('', { nonNullable: true }),
  }),
  })),
  withComputed((store) => ({
    contasBanco: computed(() => store.contas().filter((c) => c.tipo === 'banco' && c.ativo)),
  })),
  withComputed((store) => ({
    totalPaginas: computed(() => Math.max(1, Math.ceil(store.total() / 30))),
  })),
  withComputed((store) => ({
    extratoSug: computed(
    () => store.itens().find((i) => i.id === store.aberto()) ?? null,
  ),
  })),
  withComputed((store) => ({
    extratoCls: computed(
    () => store.itens().find((i) => i.id === store.classAberto()) ?? null,
  ),
  })),
  withMethods(
    (store,
      rt = inject(RealtimeService),
      financeiroApi = inject(FinanceiroApi),
      notify = inject(NotifyService),
      tour = inject(TourService),
    ) => {

      return {
        definirClassAberto(v: number | null): void {
                patchState(store, { classAberto: v });
              },

        planoPara(e: ExtratoView): PlanoConta[] {
            const tipo = num(e.valor) > 0 ? 'receber' : 'pagar';
            return store.plano().filter((p) => p.tipo === tipo);
          },
        carregar(): void {
            patchState(store, { carregando: true });
            patchState(store, { aberto: null });
            patchState(store, { classAberto: null });
            const idconta = store.contaCtrl.value;
            financeiroApi
              .listarExtrato({
                idconta_financeira: idconta,
                status: store.status(),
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
            financeiroApi.resumoExtrato(idconta).subscribe({
              next: (r) => patchState(store, { resumo: r }),
              error: () => undefined,
            });
          },
        pagina(p: number): void {
            patchState(store, { page: p });
            this.carregar();
          },
        filtroStatus(s: StatusExtrato | null): void {
            patchState(store, { status: s });
            this.pagina(1);
          },
        rotulo(s: StatusExtrato): string {
            return s === 'pendente' ? 'Pendente' : s === 'conciliado' ? 'Conciliado' : 'Ignorado';
          },
        importar(ev: Event): void {
            const input = ev.target as HTMLInputElement;
            const file = input.files?.[0];
            const idconta = store.contaCtrl.value;
            if (!file) return;
            if (!idconta) {
              notify.aviso('Selecione a conta bancária antes de importar.');
              input.value = '';
              return;
            }
            const reader = new FileReader();
            reader.onload = () => {
              financeiroApi.importarExtrato(idconta, String(reader.result ?? '')).subscribe({
                next: (r) => {
                  notify.ok(`${r.importados} itens importados, ${r.duplicados} duplicados ignorados.`);
                  this.pagina(1);
                },
                error: (e) => notify.erro(e),
              });
            };
            reader.readAsText(file);
            input.value = '';
          },
        autoConciliar(): void {
            const idconta = store.contaCtrl.value;
            if (!idconta) {
              notify.aviso('Selecione a conta bancária.');
              return;
            }
            patchState(store, { rodando: true });
            financeiroApi.autoConciliar(idconta).subscribe({
              next: (r) => {
                patchState(store, { rodando: false });
                notify.ok(`${r.conciliados} itens conciliados automaticamente.`);
                this.carregar();
              },
              error: (e) => {
                patchState(store, { rodando: false });
                notify.erro(e);
              },
            });
          },
        toggleSugestoes(e: ExtratoView): void {
            if (store.aberto() === e.id) {
              patchState(store, { aberto: null });
              return;
            }
            patchState(store, { classAberto: null });
            patchState(store, { aberto: e.id });
            patchState(store, { carregandoSug: true });
            financeiroApi.sugestoesExtrato(e.id).subscribe({
              next: (s) => {
                patchState(store, { sugestoes: s });
                patchState(store, { carregandoSug: false });
              },
              error: (err) => {
                patchState(store, { carregandoSug: false });
                notify.erro(err);
              },
            });
          },
        toggleClassificar(e: ExtratoView): void {
            patchState(store, { aberto: null });
            patchState(store, { classAberto: store.classAberto() === e.id ? null : e.id });
            store.clsForm.reset({ idplano_conta: null, descricao: e.descricao });
          },
        conciliar(e: ExtratoView, idbaixa: number): void {
            financeiroApi.conciliarExtrato(e.id, idbaixa).subscribe({
              next: () => {
                notify.ok('Conciliado.');
                this.carregar();
              },
              error: (err) => notify.erro(err),
            });
          },
        confirmarClassificar(e: ExtratoView): void {
            const v = store.clsForm.getRawValue();
            if (v.idplano_conta === null) return;
            financeiroApi
              .classificarExtrato(e.id, v.idplano_conta, v.descricao.trim() || null)
              .subscribe({
                next: () => {
                  notify.ok('Lançamento criado e conciliado.');
                  patchState(store, { classAberto: null });
                  this.carregar();
                },
                error: (err) => notify.erro(err),
              });
          },
        ignorar(e: ExtratoView): void {
            financeiroApi.ignorarExtrato(e.id).subscribe({
              next: () => {
                notify.ok('Item ignorado.');
                this.carregar();
              },
              error: (err) => notify.erro(err),
            });
          },
        iniciarTour(): void {
            tour.iniciar([
              {
                popover: {
                  title: 'Conciliação bancária',
                  description:
                    'Casa o <b>extrato do banco</b> com as baixas do sistema — prova ' +
                    'de que cada centavo que entrou foi registrado.',
                },
              },
              {
                element: '#arq-extrato',
                popover: {
                  title: '1. Suba o extrato',
                  description:
                    'Exporte o <b>OFX ou CSV</b> no app do banco e importe aqui — as ' +
                    'linhas caem na grade.',
                  side: 'bottom',
                },
              },
              {
                element: '#tour-auto',
                popover: {
                  title: '2. Auto-conciliar',
                  description:
                    'Um clique casa as linhas por <b>valor e data</b> — o que sobrar ' +
                    'você resolve manualmente ou cria lançamento na hora.',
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
        rt = inject(RealtimeService),
        financeiroApi = inject(FinanceiroApi),
        notify = inject(NotifyService)) {
      
      store.colunas = [
    {
      headerName: 'Data',
      field: 'data',
      width: 115,
      cellRenderer: DataAlertaCell,
      cellRendererParams: {
        data: (e: ExtratoView) => e.data,
        alerta: () => false,
      },    },
    {
      headerName: 'Descrição',
      field: 'descricao',
      flex: 2,
      minWidth: 220,
      cellRenderer: TextoSubCell,
      cellRendererParams: {
        titulo: (e: ExtratoView) => e.descricao,
        sub: (e: ExtratoView) => e.documento ?? '',
      },
    },
    {
      headerName: 'Valor',
      field: 'valor',
      width: 130,
      cellRenderer: ValorSinalCell,
      cellRendererParams: {
        valor: (e: ExtratoView) => e.valor,
        fmt: (v: number | string | null) => fmt(v),
      },
    },
    {
      headerName: 'Status',
      field: 'status',
      width: 120,
      cellRenderer: StatusChipCell,
      cellRendererParams: {
        rotulo: (e: ExtratoView) => store.rotulo(e.status),
        tom: (e: ExtratoView) => TOM[e.status],
      },
    },
    {
      headerName: 'Match',
      field: 'melhor_score',
      width: 95,
      cellRenderer: ScoreCell,
      cellRendererParams: { score: (e: ExtratoView) => e.melhor_score },
    },
    {
      headerName: 'Ações',
      width: 140,
      sortable: false,
      filter: false,
      resizable: false,
      cellRenderer: AcoesCell,
      cellRendererParams: {
        acoes: (e: ExtratoView): AcaoDef<ExtratoView>[] =>
          e.status === 'pendente'
            ? [
                {
                  icone: 'psychology',
                  titulo: 'Ver sugestões',
                  onClick: (x) => store.toggleSugestoes(x),
                },
                {
                  icone: 'label',
                  titulo: 'Classificar direto',
                  classe: 'ok',
                  onClick: (x) => store.toggleClassificar(x),
                },
                {
                  icone: 'visibility_off',
                  titulo: 'Ignorar',
                  onClick: (x) => store.ignorar(x),
                },
              ]
            : [],
      },
    },
  ];
      let ultimo = -1;
          effect(() => {
            const v = rt.mudanca('extrato_item', 'conciliacao', 'lancamento');
            if (ultimo < 0) {
              ultimo = v;
              return;
            }
            if (v !== ultimo) {
              ultimo = v;
              store.carregar();
            }
          });
      financeiroApi.listarContasFinanceiras(true).subscribe({
            next: (cs) => {
              patchState(store, { contas: cs });
              const banco = cs.find((c) => c.tipo === 'banco' && c.ativo) ?? cs.find((c) => c.ativo);
              if (banco) store.contaCtrl.setValue(banco.id, { emitEvent: false });
              store.carregar();
            },
            error: (e) => notify.erro(e),
          });
          financeiroApi.listarPlanoContas(false).subscribe({
            next: (p) => patchState(store, { plano: p }),
            error: () => undefined,
          });
          store.contaCtrl.valueChanges.subscribe(() => store.pagina(1));
    },
  }),
);
export type FinConciliacaoStore = InstanceType<typeof FinConciliacaoStore>;
