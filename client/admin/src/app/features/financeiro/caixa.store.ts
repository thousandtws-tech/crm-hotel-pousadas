// Lógica e estado de caixa — separada da camada de UI (caixa.component.ts).
// O componente herda os membros; templates e comportamento não mudam.
import { computed, effect, inject } from '@angular/core';
import { RealtimeService } from '@core/services/realtime.service';
import { FormControl, FormGroup, Validators } from '@angular/forms';
import { CaixaApi } from '@core/api/caixa.api';
import { FinanceiroApi } from '@core/api/financeiro.api';
import { ReservasApi } from '@core/api/reservas.api';
import { num } from '@core/utils/num.utils';
import { ConferenciaCaixa, ConferenciaLinha, MovimentoCaixaView, PendenciaReserva, PendenciasFechamento, TipoMovimentoCaixa, TurnoView } from '@core/models/caixa.models';
import { ContaFinanceira } from '@core/models/financeiro.models';
import { NotifyService } from '@core/services/notify.service';
import { TourService } from '@core/services/tour.service';
import type { ColDef, ValueFormatterParams } from 'ag-grid-community';
import { fmtDataHoraGrid, StatusChipCell, ValorSinalCell } from '@shared/data-grid/grid-cells';

const BRL = new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' });
const fmt = (v: string | number | null | undefined) => BRL.format(num(v));
import { patchState, signalStore, withComputed, withHooks, withMethods, withProps, withState } from '@ngrx/signals';

interface FinCaixaState {
  gavetas: ContaFinanceira[];
  fch: PendenciasFechamento | null;
  passo: number;
  pinAlvo: PendenciaReserva | null;
  enviandoRel: boolean;
  turno: TurnoView | null;
  conferencia: ConferenciaCaixa | null;
  carregando: boolean;
  historico: { items: TurnoView[]; total: number };
}

export const FinCaixaStore = signalStore(
  withState<FinCaixaState>({
    gavetas: [],
    fch: null,
    passo: 1,
    pinAlvo: null,
    enviandoRel: false,
    turno: null,
    conferencia: null,
    carregando: false,
    historico: { items: [], total: 0 },
  }),
  withProps(() => ({
    fmt: fmt,
    num: num,
    pinVal: '',
    colMov: ([
    {
      headerName: 'Quando',
      field: 'criado_em',
      width: 120,
      valueFormatter: (p: ValueFormatterParams) => fmtDataHoraGrid(p.value),
    },
    {
      headerName: 'Tipo',
      field: 'tipo',
      width: 115,
      valueFormatter: (p: ValueFormatterParams) =>
        typeof p.value === 'string'
          ? p.value.charAt(0).toUpperCase() + p.value.slice(1)
          : '—',
    },
    { headerName: 'Motivo', field: 'motivo', flex: 2, minWidth: 160 },
    { headerName: 'Por', field: 'funcionario', flex: 1, minWidth: 120 },
    {
      headerName: 'Valor',
      field: 'valor',
      width: 120,
      cellRenderer: ValorSinalCell,
      cellRendererParams: {
        valor: (m: MovimentoCaixaView) => (m.tipo === 'sangria' ? -num(m.valor) : num(m.valor)),
        fmt: (v: number | string | null) => fmt(v),
      },
    },
  ]) as ColDef<MovimentoCaixaView>[],
    colLinhas: ([
    {
      headerName: 'Quando',
      field: 'criado_em',
      width: 120,
      valueFormatter: (p: ValueFormatterParams) => fmtDataHoraGrid(p.value),
    },
    { headerName: 'Evento', field: 'descricao', flex: 2, minWidth: 200 },
    {
      headerName: 'Valor',
      field: 'valor',
      width: 130,
      cellRenderer: ValorSinalCell,
      cellRendererParams: {
        valor: (l: ConferenciaLinha) => num(l.valor) * l.sinal,
        fmt: (v: number | string | null) => {
          const n = num(v);
          return `${n > 0 ? '+' : n < 0 ? '−' : ''}${fmt(Math.abs(n))}`;
        },
      },
    },
  ]) as ColDef<ConferenciaLinha>[],
    colTurnos: ([
    {
      headerName: 'Abertura',
      field: 'aberto_em',
      width: 140,
      valueFormatter: (p: ValueFormatterParams) => fmtDataHoraGrid(p.value, true),
    },
    {
      headerName: 'Fechamento',
      field: 'fechado_em',
      width: 140,
      valueFormatter: (p: ValueFormatterParams) => fmtDataHoraGrid(p.value, true),
    },
    { headerName: 'Operador', field: 'operador', flex: 1, minWidth: 130 },
    { headerName: 'Gaveta', field: 'conta_financeira', flex: 1, minWidth: 120 },
    {
      headerName: 'Fundo',
      field: 'saldo_inicial',
      width: 105,
      type: 'numericColumn',
      valueFormatter: (p: ValueFormatterParams) => fmt(p.value),
    },
    {
      headerName: 'Esperado',
      field: 'valor_esperado',
      width: 115,
      type: 'numericColumn',
      valueFormatter: (p: ValueFormatterParams) => (p.value === null ? '—' : fmt(p.value)),
    },
    {
      headerName: 'Contado',
      field: 'valor_contado',
      width: 110,
      type: 'numericColumn',
      valueFormatter: (p: ValueFormatterParams) => (p.value === null ? '—' : fmt(p.value)),
    },
    {
      headerName: 'Quebra',
      field: 'quebra',
      width: 110,
      cellRenderer: ValorSinalCell,
      cellRendererParams: {
        valor: (t: TurnoView) => (t.quebra === null ? null : num(t.quebra)),
        fmt: (v: number | string | null) => (v === null ? '—' : fmt(v)),
      },
    },
    {
      headerName: 'Status',
      field: 'status',
      width: 105,
      cellRenderer: StatusChipCell,
      cellRendererParams: {
        rotulo: (t: TurnoView) => t.status,
        tom: (t: TurnoView) => (t.status === 'aberto' ? 'ok' : 'neutro'),
      },
    },
  ]) as ColDef<TurnoView>[],
    selGaveta: new FormControl<number | null>(null),
    abrirForm: new FormGroup({
    saldo_inicial: new FormControl<number | null>(0, [Validators.required, Validators.min(0)]),
    observacao: new FormControl<string | null>(null),
  }),
    movForm: new FormGroup({
    tipo: new FormControl<TipoMovimentoCaixa>('sangria', { nonNullable: true }),
    valor: new FormControl<number | null>(null, [Validators.required, Validators.min(0.01)]),
    motivo: new FormControl<string>('', { nonNullable: true, validators: [Validators.required] }),
  }),
    feForm: new FormGroup({
    valor_contado: new FormControl<number | null>(null, [Validators.required, Validators.min(0)]),
    observacao: new FormControl<string | null>(null),
  }),
  })),
  withComputed((store) => ({
    gavetaSel: computed(() => Number(store.selGaveta.value) || null),
  })),
  withComputed((store) => ({
    prevQuebra: computed(() => {
    const c = store.conferencia();
    const v = store.feForm.value.valor_contado;
    if (!c || v === null || v === undefined) return null;
    return v - num(c.esperado);
  }),
  })),
  withMethods(
    (store,
      rt = inject(RealtimeService),
      caixaApi = inject(CaixaApi),
      financeiroApi = inject(FinanceiroApi),
      reservasApi = inject(ReservasApi),
      notify = inject(NotifyService),
      tour = inject(TourService),
    ) => {
      let histPagina = 1;

      return {
        definirPinAlvo(v: PendenciaReserva | null): void {
                patchState(store, { pinAlvo: v });
              },
        definirPasso(v: number): void {
                patchState(store, { passo: v });
              },

        carregarPendencias(): void {
            reservasApi.pendenciasFechamento().subscribe({
              next: (p) => patchState(store, { fch: p }),
              error: () => undefined,
            });
          },
        confirmarNoShow(alvo: PendenciaReserva): void {
            if (!store.pinVal.trim()) return;
            reservasApi.marcarNoShow(alvo.id, store.pinVal.trim()).subscribe({
              next: () => {
                patchState(store, { pinAlvo: null });
                store.pinVal = '';
                notify.ok(`Reserva de ${alvo.cliente_nome} marcada como no-show.`);
                this.carregarPendencias();
              },
              error: (e) => notify.erro(e),
            });
          },
        enviarRelatorio(): void {
            patchState(store, { enviandoRel: true });
            reservasApi.enviarRelatorioFechamento().subscribe({
              next: () => {
                patchState(store, { enviandoRel: false });
                notify.ok('Relatório de fechamento enfileirado para envio.');
                patchState(store, { passo: 1 });
              },
              error: (e) => {
                patchState(store, { enviandoRel: false });
                notify.erro(e);
              },
            });
          },
        carregar(): void {
            const g = store.gavetaSel();
            histPagina = 1;
            if (!g) {
              patchState(store, { turno: null });
              patchState(store, { conferencia: null });
              return;
            }
            patchState(store, { carregando: true });
            caixaApi.turnoAberto(g).subscribe({
              next: (t) => {
                patchState(store, { carregando: false });
                if (t) this.recarregarTurno(t.id);
                else {
                  patchState(store, { turno: null });
                  patchState(store, { conferencia: null });
                }
              },
              error: (e) => {
                patchState(store, { carregando: false });
                notify.erro(e);
              },
            });
            caixaApi.listarTurnos({ idconta_financeira: g, porPagina: 10 }).subscribe({
              next: (p) => patchState(store, { historico: { items: p.items, total: p.total } }),
              error: (e) => notify.erro(e),
            });
          },
        recarregarTurno(id: number): void {
            caixaApi.conferirTurno(id).subscribe({
              next: (c) => {
                patchState(store, { conferencia: c });
                patchState(store, { turno: c.turno });
              },
              error: (e) => notify.erro(e),
            });
          },
        abrir(): void {
            const g = store.gavetaSel();
            const v = store.abrirForm.getRawValue();
            if (!g || v.saldo_inicial === null) return;
            caixaApi
              .abrirTurno({
                idconta_financeira: g,
                saldo_inicial: v.saldo_inicial,
                observacao: v.observacao,
              })
              .subscribe({
                next: (t) => {
                  notify.ok('Turno aberto.');
                  this.recarregarTurno(t.id);
                  this.carregar();
                },
                error: (e) => notify.erro(e),
              });
          },
        movimentar(): void {
            const t = store.turno();
            const v = store.movForm.getRawValue();
            if (!t || v.valor === null || !v.motivo.trim()) return;
            caixaApi
              .movimentarTurno(t.id, { tipo: v.tipo, valor: v.valor, motivo: v.motivo.trim() })
              .subscribe({
                next: () => {
                  notify.ok(v.tipo === 'sangria' ? 'Sangria registrada.' : 'Suprimento registrado.');
                  store.movForm.reset({ tipo: v.tipo, motivo: '' });
                  this.recarregarTurno(t.id);
                },
                error: (e) => notify.erro(e),
              });
          },
        fechar(): void {
            const t = store.turno();
            const v = store.feForm.getRawValue();
            if (!t || v.valor_contado === null) return;
            caixaApi
              .fecharTurno(t.id, { valor_contado: v.valor_contado, observacao: v.observacao })
              .subscribe({
                next: (t2) => {
                  const q = num(t2.quebra);
                  if (q < 0) notify.aviso(`Turno fechado com QUEBRA de ${fmt(q)}.`);
                  else
                    notify.ok(`Turno fechado. ${q > 0 ? `Sobra de ${fmt(q)}.` : 'Valores exatos.'}`);
                  store.feForm.reset();
                  this.carregar();
                },
                error: (e) => notify.erro(e),
              });
          },
        maisHistorico(): void {
            const g = store.gavetaSel();
            if (!g) return;
            histPagina++;
            caixaApi
              .listarTurnos({ idconta_financeira: g, page: histPagina, porPagina: 10 })
              .subscribe({
                next: (p) =>
                  patchState(store, { historico: ((h) => ({ items: [...h.items, ...p.items], total: p.total }))(store.historico()) }),
                error: (e) => notify.erro(e),
              });
          },
        iniciarTour(): void {
            tour.iniciar([
              {
                popover: {
                  title: 'Controle de Caixa',
                  description:
                    'Turnos por operador: <b>abertura</b> com fundo de troco, ' +
                    'movimentos e <b>fechamento com conferência</b> — igual à ' +
                    'tesouraria de hotel.',
                },
              },
              {
                element: '#tour-nav',
                popover: {
                  title: 'Seções do financeiro',
                  description:
                    'O módulo inteiro fica nesta navegação: visão geral, pagamentos ' +
                    'online, contas, fluxo, DRE, conciliação, split e caixa.',
                  side: 'bottom',
                },
              },
              {
                element: '#tour-gaveta',
                popover: {
                  title: 'Gavetas',
                  description:
                    'Cada turno amarra um operador a uma gaveta. <b>Sangria</b> retira ' +
                    'excesso de dinheiro, <b>suprimento</b> repõe troco — tudo com ' +
                    'registro para a conferência do fechamento.',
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
      
      let ultimo = -1;
          effect(() => {
            const v = rt.mudanca('caixa_turno', 'caixa_movimento', 'lancamento');
            if (ultimo < 0) {
              ultimo = v;
              return;
            }
            if (v !== ultimo) {
              ultimo = v;
              store.carregar();
            }
          });
      financeiroApi.listarContasFinanceiras().subscribe({
            next: (contas) => {
              const gs = contas.filter((c) => c.tipo === 'caixa' && c.ativo);
              patchState(store, { gavetas: gs });
              if (gs.length) store.selGaveta.setValue(gs[0].id);
              store.carregar();
            },
            error: (e) => notify.erro(e),
          });
          store.selGaveta.valueChanges.subscribe(() => store.carregar());
          store.carregarPendencias();    },
  }),
);
export type FinCaixaStore = InstanceType<typeof FinCaixaStore>;
