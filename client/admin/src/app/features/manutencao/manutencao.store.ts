// Lógica e estado de manutencao — separada da camada de UI (manutencao.component.ts).
// O componente herda os membros; templates e comportamento não mudam.
import { inject } from '@angular/core';
import { OperacaoApi } from '@core/api/operacao.api';
import { NotifyService } from '@core/services/notify.service';
import { TourService } from '@core/services/tour.service';
import { ManutOrdem, PmocRegistro, PrioridadeManut, StatusManut } from '@core/models/operacao.models';
import type { ColDef, ValueFormatterParams, ValueGetterParams } from 'ag-grid-community';
import { fmtDataGrid, SelectCell, StatusChipCell } from '@shared/data-grid/grid-cells';

type Aba = 'ordens' | 'pmoc';

const PRIORIDADES: PrioridadeManut[] = ['baixa', 'media', 'alta', 'urgente'];
const STATUS: StatusManut[] = [
  'aberta',
  'em_execucao',
  'aguardando_peca',
  'concluida',
  'cancelada',
];

/** Manutenção — ordens de serviço e PMOC (Lei 13.589/2018). */
import { patchState, signalStore, withHooks, withMethods, withProps, withState } from '@ngrx/signals';

interface ManutencaoState {
  aba: Aba;
  ordens: ManutOrdem[];
  pmoc: PmocRegistro[];
  itensPmoc: string[];
  filtroStatus: string;
  modalOrdem: boolean;
  modalPmoc: boolean;
}

export const ManutencaoStore = signalStore(
  withState<ManutencaoState>({
    aba: 'ordens',
    ordens: [],
    pmoc: [],
    itensPmoc: [],
    filtroStatus: '',
    modalOrdem: false,
    modalPmoc: false,
  }),
  withProps(() => ({
    checkPmoc: Array(10).fill(true),
    prioridades: PRIORIDADES,
    statusLista: STATUS,
    linhaCritica: {
    'dg-critica': (p: { data?: ManutOrdem }) => p.data?.prioridade === 'urgente' && p.data?.status !== 'concluida',
  },
    colunasOrdens: undefined as unknown as ColDef<ManutOrdem>[] /* lateInit */,
    colunasPmoc: ([
    {
      headerName: 'Data',
      field: 'referente_a',
      width: 115,
      valueFormatter: (p: ValueFormatterParams) => fmtDataGrid(p.data?.referente_a),
    },
    {
      headerName: 'Conformes',
      field: 'conformes',
      width: 110,
      type: 'rightAligned',
      valueFormatter: (p: ValueFormatterParams) => `${p.data?.conformes ?? 0}/10`,
    },
    { headerName: 'Responsável técnico', field: 'responsavel_nome', flex: 1.2, minWidth: 160 },
    {
      headerName: 'CREA/ART',
      flex: 1.1,
      minWidth: 150,
      valueGetter: (p: ValueGetterParams) => `${p.data?.responsavel_crea ?? '—'} · ${p.data?.responsavel_art ?? '—'}`,
    },
    {
      headerName: 'Próxima',
      field: 'proxima_data',
      width: 115,
      valueFormatter: (p: ValueFormatterParams) => fmtDataGrid(p.data?.proxima_data),
    },
  ]) as ColDef<PmocRegistro>[],
    statusFiltros: [
    { v: '', r: 'Todas' },
    { v: 'aberta', r: 'Abertas' },
    { v: 'em_execucao', r: 'Em execução' },
    { v: 'aguardando_peca', r: 'Aguardando peça' },
  ],
    novaOrdem: { titulo: '', idquarto: null, local: '', prioridade: 'media', descricao: '' },
    pmocForm: { nome: '', crea: '', art: '', obs: '' },
  })),
  withMethods(
    (store,
      operacaoApi = inject(OperacaoApi),
      notify = inject(NotifyService),
      tour = inject(TourService),
    ) => {
      return {
        definirModalOrdem(v: boolean): void {
                patchState(store, { modalOrdem: v });
              },
        definirAba(v: Aba): void {
                patchState(store, { aba: v });
              },
        definirFiltroStatus(v: string): void {
                patchState(store, { filtroStatus: v });
              },
        definirModalPmoc(v: boolean): void {
                patchState(store, { modalPmoc: v });
              },

        carregar(): void {
            operacaoApi.manutOrdens(store.filtroStatus() || undefined).subscribe({
              next: (o) => patchState(store, { ordens: o }),
              error: () => notify.erroMsg('Falha ao carregar ordens.'),
            });
          },
        carregarPmoc(): void {
            operacaoApi
              .pmocListar()
              .subscribe({ next: (p) => patchState(store, { pmoc: p }), error: () => undefined });
          },
        vencimentoPmoc(): { data: string; vencido: boolean } | null {
            const prox = store.pmoc()[0]?.proxima_data;
            if (!prox) return null;
            return { data: prox, vencido: prox < new Date().toISOString().slice(0, 10) };
          },
        mudarStatus(o: ManutOrdem, status: StatusManut): void {
            operacaoApi.manutStatus(o.id, status).subscribe({
              next: (salva) => {
                const f = store.filtroStatus();
                patchState(store, { ordens: ((l) =>
                  f && salva.status !== f
                    ? l.filter((x) => x.id !== salva.id)
                    : l.map((x) => (x.id === salva.id ? salva : x)))(store.ordens()) });
              },
              error: () => notify.erroMsg('Falha ao atualizar status.'),
            });
          },
        criarOrdem(): void {
            operacaoApi
              .manutCriar({
                titulo: store.novaOrdem.titulo,
                idquarto: store.novaOrdem.idquarto || null,
                local: store.novaOrdem.local,
                prioridade: store.novaOrdem.prioridade as PrioridadeManut,
                descricao: store.novaOrdem.descricao,
              })
              .subscribe({
                next: (salva) => {
                  patchState(store, { modalOrdem: false });
                  const f = store.filtroStatus();
                  if (!f || salva.status === f) {
                    const peso: Record<string, number> = { urgente: 3, alta: 2, media: 1, baixa: 0 };
                    patchState(store, { ordens: ((l) =>
                      [...l, salva].sort((a, b) => (peso[b.prioridade] ?? 0) - (peso[a.prioridade] ?? 0)))(store.ordens()) });
                  }
                  notify.ok('OS aberta.');
                },
                error: () => notify.erroMsg('Falha ao abrir OS.'),
              });
          },
        registrarPmoc(): void {
            const itens = store.itensPmoc().map((item, i) => ({
              item,
              conforme: store.checkPmoc[i] ?? false,
              obs: '',
            }));
            operacaoApi
              .pmocRegistrar({
                itens,
                responsavel_nome: store.pmocForm.nome,
                responsavel_crea: store.pmocForm.crea,
                responsavel_art: store.pmocForm.art,
                observacoes: store.pmocForm.obs,
              })
              .subscribe({
                next: (salvo) => {
                  patchState(store, { modalPmoc: false });
                  patchState(store, { pmoc: ((l) => [salvo, ...l])(store.pmoc()) });
                  notify.ok('Inspeção registrada.');
                },
                error: () => notify.erroMsg('Falha ao registrar inspeção.'),
              });
          },
        brl(c: number): string {
            return `R$ ${(c / 100).toFixed(2).replace('.', ',')}`;
          },
        iniciarTour(): void {
            tour.iniciar([
              {
                popover: {
                  title: 'Manutenção',
                  description:
                    'Ordens de serviço e o <b>PMOC</b> — o plano de manutenção ' +
                    'preventiva exigido pela Lei 13.589 para ar-condicionado.',
                },
              },
              {
                element: '#tour-nova-os',
                popover: {
                  title: 'Nova ordem de serviço',
                  description:
                    'Abra uma OS com local, prioridade e descrição — a ordem entra ' +
                    'na fila e o quarto pode ser marcado no tape chart até resolver.',
                  side: 'bottom',
                },
              },
              {
                element: '#tour-abas',
                popover: {
                  title: 'Corretiva × preventiva',
                  description:
                    '<b>Ordens</b> — a fila de consertos com status em linha (mude ' +
                    'sem abrir modal) · <b>PMOC</b> — o cronograma preventivo com ' +
                    'datas de vencimento e responsáveis.',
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
        operacaoApi = inject(OperacaoApi),
        notify = inject(NotifyService)) {
      
      store.colunasOrdens = [
    { headerName: '#', field: 'id', width: 70, type: 'rightAligned' },
    {
      headerName: 'Local',
      flex: 0.9,
      minWidth: 110,
      valueGetter: (p: ValueGetterParams) => (p.data?.idquarto ? `Quarto ${p.data.idquarto}` : p.data?.local),    },
    { headerName: 'Título', field: 'titulo', flex: 1.6, minWidth: 170 },
    {
      headerName: 'Prioridade',
      field: 'prioridade',
      width: 115,
      cellRenderer: StatusChipCell,
      cellRendererParams: {
        rotulo: (o: ManutOrdem) => o.prioridade,
        tom: (o: ManutOrdem) =>
          o.prioridade === 'urgente'
            ? 'erro'
            : o.prioridade === 'alta'
              ? 'aviso'
              : 'neutro',
      },
    },
    {
      headerName: 'Custo',
      field: 'custo_centavos',
      width: 110,
      type: 'rightAligned',
      valueFormatter: (p: ValueFormatterParams) => store.brl(p.data?.custo_centavos ?? 0),
    },
    { headerName: 'Responsável', field: 'responsavel', flex: 0.9, minWidth: 110 },
    {
      headerName: 'Aberta',
      field: 'aberta_em',
      width: 105,
      valueFormatter: (p: ValueFormatterParams) => fmtDataGrid(String(p.data?.aberta_em ?? '').slice(0, 10)),
    },
    {
      headerName: 'Status',
      field: 'status',
      width: 170,
      sortable: false,
      cellRenderer: SelectCell,
      cellRendererParams: {
        rotulo: 'Status da ordem',
        opcoes: STATUS.map((s) => ({ valor: s, rotulo: s.replace('_', ' ') })),
        valor: (o: ManutOrdem) => o.status,
        onChange: (o: ManutOrdem, v: string) => store.mudarStatus(o, v as StatusManut),
      },
    },
  ];
      operacaoApi.painelManutencao(store.filtroStatus() || undefined).subscribe({
            next: (p) => {
              patchState(store, { ordens: p.ordens });
              patchState(store, { itensPmoc: p.pmoc_itens });
            },
            error: () => notify.erroMsg('Falha ao carregar ordens.'),
          });
    },
  }),
);
export type ManutencaoStore = InstanceType<typeof ManutencaoStore>;
