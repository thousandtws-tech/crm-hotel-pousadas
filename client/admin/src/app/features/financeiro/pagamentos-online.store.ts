// Lógica e estado de pagamentos-online — separada da camada de UI (pagamentos-online.component.ts).
// O componente herda os membros; templates e comportamento não mudam.
import { inject, effect } from '@angular/core';
import { PagamentosApi } from '@core/api/pagamentos.api';
import { AuthStore } from '@core/services/auth.store';
import { NotifyService } from '@core/services/notify.service';
import { RealtimeService } from '@core/services/realtime.service';
import { TourService } from '@core/services/tour.service';
import type { ColDef, ValueFormatterParams, ValueGetterParams } from 'ag-grid-community';
import { AcaoDef, AcoesCell, StatusChipCell } from '@shared/data-grid/grid-cells';
import { PagOnlineResumo, ReceitaAcomodacao, ResumoFinanceiroOnline, StatusPagOnline } from '@core/models/pagamentos.models';

// Pagamentos online (Stripe): cartão/Pix recebidos pelo site, com resumo,
// filtros e reembolso restrito à permissão `financeiro`.
import { patchState, signalStore, withHooks, withMethods, withProps, withState } from '@ngrx/signals';

interface FinPagamentosOnlineState {
  resumo: ResumoFinanceiroOnline | null;
  porAcomodacao: ReceitaAcomodacao[];
  lista: PagOnlineResumo[];
  carregando: boolean;
  modal: PagOnlineResumo | null;
  reembolsando: boolean;
  sincronizando: boolean;
  sincronizandoId: number | null;
}

const TOM: Record<StatusPagOnline, 'ok' | 'aviso' | 'erro' | 'neutro' | 'info'> = { pendente: 'aviso', pago: 'ok', expirado: 'neutro', falhou: 'erro', cancelado: 'neutro', reembolso_parcial: 'info', reembolsado: 'info' };

export const FinPagamentosOnlineStore = signalStore(
  withState<FinPagamentosOnlineState>({
    resumo: null,
    porAcomodacao: [],
    lista: [],
    carregando: true,
    modal: null,
    reembolsando: false,
    sincronizando: false,
    sincronizandoId: null,
  }),
  withProps(() => ({
    valorReembolso: null,
    motivoReembolso: '',
    de: '',
    ate: '',
    status: '',
    colunas: undefined as unknown as ColDef<PagOnlineResumo>[] /* lateInit */,
    colAcomod: undefined as unknown as ColDef<ReceitaAcomodacao>[] /* lateInit */,
  })),
  withMethods(
    (store,
      pagamentosApi = inject(PagamentosApi),
      notify = inject(NotifyService),
      rt = inject(RealtimeService),
      tour = inject(TourService),
      auth = inject(AuthStore),
    ) => {

      return {
        definirModal(v: PagOnlineResumo | null): void {
                patchState(store, { modal: v });
              },

        carregar(): void {
            patchState(store, { carregando: true });
            pagamentosApi.resumoFinanceiroOnline(store.de, store.ate).subscribe({
              next: (r) => patchState(store, { resumo: r }),
              error: () => notify.erro('Não foi possível carregar o resumo financeiro.'),
            });
            pagamentosApi.receitaPorAcomodacao(store.de, store.ate).subscribe({
              next: (r) => patchState(store, { porAcomodacao: r }),
              error: () => undefined,
            });
            pagamentosApi
              .pagamentosOnline({
                status: store.status || undefined,
                inicio: store.de,
                fim: store.ate,
                per_page: 200,
              })
              .subscribe({
                next: (p) => {
                  patchState(store, { lista: p.items });
                  patchState(store, { carregando: false });
                },
                error: () => {
                  patchState(store, { carregando: false });
                  notify.erro('Não foi possível listar os pagamentos.');
                },
              });
          },
        /** Status consultável no provedor — só o que ainda não liquidou. */
        podeSincronizar(p: PagOnlineResumo): boolean {
            return p.status === 'pendente';
          },
        /** Botão do cabeçalho: reconsulta todos os pendentes no Stripe/MP/PagBank. */
        sincronizarTudo(): void {
            if (store.sincronizando()) return;
            patchState(store, { sincronizando: true });
            pagamentosApi.sincronizarPendentes().subscribe({
              next: (r) => {
                patchState(store, { sincronizando: false });
                notify.ok(
                  r.atualizados > 0
                    ? `${r.atualizados} de ${r.consultados} pendentes atualizados no provedor.`
                    : `${r.consultados} pendentes consultados — nenhuma mudança.`,
                );
                this.carregar();
              },
              error: (e) => {
                patchState(store, { sincronizando: false });
                notify.erro(e?.error?.erro?.mensagem ?? 'Sincronização indisponível.');
              },
            });
          },
        /** Refresh da linha — confere o status daquele pagamento no provedor. */
        sincronizarUm(p: PagOnlineResumo): void {
            if (store.sincronizandoId()) return;
            patchState(store, { sincronizandoId: p.id });
            pagamentosApi.sincronizarPagamento(p.id).subscribe({
              next: () => {
                patchState(store, { sincronizandoId: null });
                this.carregar();
              },
              error: (e) => {
                patchState(store, { sincronizandoId: null });
                notify.erro(e?.error?.erro?.mensagem ?? 'Falha ao consultar o provedor.');
              },
            });
          },
        podeReembolsar(p: PagOnlineResumo): boolean {
            return (
              auth.canFinanceiro() &&
              (p.status === 'pago' || p.status === 'reembolso_parcial') &&
              p.reembolsado_centavos < p.valor_centavos
            );
          },
        abrirReembolso(p: PagOnlineResumo): void {
            store.valorReembolso = null;
            store.motivoReembolso = '';
            patchState(store, { modal: p });
          },
        confirmarReembolso(p: PagOnlineResumo): void {
            if (store.reembolsando()) return;
            patchState(store, { reembolsando: true });
            const centavos =
              store.valorReembolso && store.valorReembolso > 0 ? Math.round(store.valorReembolso * 100) : null;
            pagamentosApi.reembolsarPagamento(p.id, centavos, store.motivoReembolso).subscribe({
              next: () => {
                patchState(store, { reembolsando: false });
                patchState(store, { modal: null });
                notify.ok('Reembolso solicitado ao Stripe.');
                this.carregar();
              },
              error: (e) => {
                patchState(store, { reembolsando: false });
                notify.erro(e?.error?.erro?.mensagem ?? 'Reembolso recusado.');
              },
            });
          },
        brl(centavos: number): string {
            return (centavos / 100).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });
          },
        rotTipo(t: string): string {
            return t === 'sinal' ? 'Sinal 30%' : t === 'saldo' ? 'Saldo' : 'Integral';
          },
        rotStatus(s: StatusPagOnline): string {
            const mapa: Record<StatusPagOnline, string> = {
              pendente: 'Pendente',
              pago: 'Pago',
              expirado: 'Expirado',
              falhou: 'Recusado',
              cancelado: 'Cancelado',
              reembolso_parcial: 'Reemb. parcial',
              reembolsado: 'Reembolsado',
            };
            return mapa[s];
          },
        iniciarTour(): void {
            tour.iniciar([
              {
                popover: {
                  title: 'Pagamentos Online',
                  description:
                    'Cada cobrança do site (<b>cartão e Pix via Stripe</b>) aparece ' +
                    'aqui com tentativas, status e conciliação — em tempo real.',
                },
              },
              {
                element: '#tour-filtros',
                popover: {
                  title: 'Filtros',
                  description:
                    'Por período e status: pagos, pendentes, falhos e reembolsados. ' +
                    'O botão <b>Sincronizar</b> consulta as operadoras e atualiza ' +
                    'tudo em lote.',
                  side: 'bottom',
                },
              },
              {
                popover: {
                  title: 'Da cobrança à conciliação',
                  description:
                    'O webhook confirma o pagamento sozinho; o audit "pago ' +
                    'conciliado" marca quando ele bate com o extrato. Dúvidas numa ' +
                    'linha → clique e veja as tentativas.',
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
      
      store.colunas = [
    { headerName: 'Reserva', field: 'idreserva', width: 105, valueFormatter: (p: ValueFormatterParams) => `#${p.value}` },
    { headerName: 'Hóspede', field: 'cliente_nome', flex: 1.4, minWidth: 160 },
    { headerName: 'Acomodação', field: 'acomodacao_nome', flex: 1, minWidth: 130 },
    {
      headerName: 'Tipo',
      field: 'tipo',
      width: 105,
      valueFormatter: (p: ValueFormatterParams) => store.rotTipo(p.value),    },
    {
      headerName: 'Método',
      field: 'metodo',
      width: 95,
      valueFormatter: (p: ValueFormatterParams) => (p.value === 'pix' ? 'Pix' : p.value ? 'Cartão' : '—'),
    },
    {
      headerName: 'Valor',
      field: 'valor_centavos',
      width: 115,
      type: 'numericColumn',
      valueFormatter: (p: ValueFormatterParams) => store.brl(p.value),
    },
    {
      headerName: 'Status',
      field: 'status',
      width: 135,
      cellRenderer: StatusChipCell,
      cellRendererParams: {
        rotulo: (x: PagOnlineResumo) => store.rotStatus(x.status),
        tom: (x: PagOnlineResumo) => TOM[x.status],
        title: (x: PagOnlineResumo) => x.motivo ?? '',
      },
    },
    {
      headerName: 'Data',
      width: 135,
      valueGetter: (p: ValueGetterParams) => p.data?.paid_em || p.data?.criado_em,
      valueFormatter: (p: ValueFormatterParams) => {
        const d = new Date(p.value);
        return Number.isNaN(d.getTime()) ? '—' : d.toLocaleString('pt-BR');
      },
    },
    {
      headerName: '',
      width: 120,
      sortable: false,
      filter: false,
      resizable: false,
      cellRenderer: AcoesCell,
      cellRendererParams: {
        acoes: (x: PagOnlineResumo): AcaoDef<PagOnlineResumo>[] => [
          ...(store.podeSincronizar(x)
            ? [
                {
                  icone: 'sync',
                  titulo: 'Consultar status no provedor',
                  onClick: (p: PagOnlineResumo) => store.sincronizarUm(p),
                },
              ]
            : []),
          ...(store.podeReembolsar(x)
            ? [
                {
                  icone: 'undo',
                  titulo: 'Reembolsar',
                  classe: 'perigo',
                  onClick: (p: PagOnlineResumo) => store.abrirReembolso(p),
                },
              ]
            : []),
        ],
      },
    },
  ];
      store.colAcomod = [
    { headerName: 'Acomodação', field: 'nome', flex: 2, minWidth: 160 },
    { headerName: 'Pagamentos', field: 'total_pagos', width: 130, type: 'numericColumn' },
    {
      headerName: 'Recebido',
      field: 'recebido_centavos',
      width: 140,
      type: 'numericColumn',
      valueFormatter: (p: ValueFormatterParams) => store.brl(p.value),
    },
  ];
      // delta de `pagamento` (webhook, sync, conciliação, reembolso) →
          // a lista se atualiza sem refresh manual.
          let ultimo = -1;
          effect(() => {
            const v = rt.mudanca('pagamento');
            if (ultimo < 0) {
              ultimo = v;
              return;
            }
            if (v !== ultimo) {
              ultimo = v;
              store.carregar();
            }
          });
      const hoje = new Date();
          store.ate = hoje.toISOString().slice(0, 10);
          store.de = new Date(hoje.getTime() - 30 * 86400000).toISOString().slice(0, 10);
          store.carregar();
    },
  }),
);
export type FinPagamentosOnlineStore = InstanceType<typeof FinPagamentosOnlineStore>;
