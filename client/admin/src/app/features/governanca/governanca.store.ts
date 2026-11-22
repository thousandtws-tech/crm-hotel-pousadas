// Lógica e estado de governanca — separada da camada de UI (governanca.component.ts).
// O componente herda os membros; templates e comportamento não mudam.
import { inject } from '@angular/core';
import { OperacaoApi } from '@core/api/operacao.api';
import { NotifyService } from '@core/services/notify.service';
import { TourService } from '@core/services/tour.service';
import { EnxovalMov, GovTarefa, LavLote, PrevisaoDia, StatusTarefaGov } from '@core/models/operacao.models';
import type { CellClassParams, ColDef, ValueFormatterParams, ValueGetterParams } from 'ag-grid-community';
import { AcaoDef, AcoesCell, fmtDataGrid, SelectCell, StatusChipCell } from '@shared/data-grid/grid-cells';

type Aba = 'quadro' | 'previsao' | 'lavanderia';

const TIPO_ROTULO: Record<string, string> = {
  checkout: 'Checkout',
  stayover: 'Stayover',
  semanal: 'Semanal',
  area_comum: 'Área comum',
  extra: 'Extra',
};

/** Governança — tarefas do dia, previsão de demanda e lavanderia/enxoval. */
import { patchState, signalStore, withHooks, withMethods, withProps, withState } from '@ngrx/signals';

function hojeLocal (): string {
    const d = new Date();
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
  }

interface GovernancaState {
  aba: Aba;
  tarefas: GovTarefa[];
  previsao: PrevisaoDia[];
  lotes: LavLote[];
  movs: EnxovalMov[];
  saldoEnxoval: [string, number][];
  funcionarios: { id: number; nome: string }[];
  modalLote: boolean;
  modalMov: boolean;
}

export const GovernancaStore = signalStore(
  withState<GovernancaState>({
    aba: 'quadro',
    tarefas: [],
    previsao: [],
    lotes: [],
    movs: [],
    saldoEnxoval: [],
    funcionarios: [],
    modalLote: false,
    modalMov: false,
  }),
  withProps(() => ({
    colunasTarefas: undefined as unknown as ColDef<GovTarefa>[] /* lateInit */,
    colunasPrevisao: undefined as unknown as ColDef<PrevisaoDia>[] /* lateInit */,
    linhaCriticaPrev: { 'dg-critica': (p: { data?: PrevisaoDia }) => p.data?.situacao !== 'ok' },
    dataQuadro: hojeLocal(),
    novoLote: { fornecedor: '', qtd_itens: 0, custo: 0 },
    novaMov: { tipo_item: '', quantidade: 1, origem: 'estoque', destino: 'lavanderia' },
    tipoRotulo: TIPO_ROTULO,
  })),
  withMethods(
    (store,
      operacaoApi = inject(OperacaoApi),
      notify = inject(NotifyService),
      tour = inject(TourService),
    ) => {
      return {
        definirAba(a: Aba): void {
            patchState(store, { aba: a });
          },
        definirModalLote(v: boolean): void {
            patchState(store, { modalLote: v });
          },
        definirModalMov(v: boolean): void {
            patchState(store, { modalMov: v });
          },
        onEsc(): void {
            if (tour.ativo()) return;
            if (store.modalMov()) patchState(store, { modalMov: false });
            else if (store.modalLote()) patchState(store, { modalLote: false });
          },
        carregarQuadro(): void {
            operacaoApi.govQuadro(store.dataQuadro).subscribe({
              next: (t) => patchState(store, { tarefas: t }),
              error: () => notify.erroMsg('Falha ao carregar tarefas.'),
            });
          },
        status(t: GovTarefa, status: StatusTarefaGov): void {
            operacaoApi.govStatus(t.id, status).subscribe({
              next: (salva) => patchState(store, { tarefas: ((l) => l.map((x) => (x.id === salva.id ? salva : x)))(store.tarefas()) }),
              error: () => notify.erroMsg('Não foi possível atualizar.'),
            });
          },
        atribuir(id: number, idfuncionario: number | null): void {
            if (!idfuncionario) return;
            operacaoApi.govAtribuir(id, idfuncionario).subscribe({
              next: (salva) => {
                patchState(store, { tarefas: ((l) => l.map((x) => (x.id === salva.id ? salva : x)))(store.tarefas()) });
                notify.ok('Responsável atribuído.');
              },
              error: () => notify.erroMsg('Falha ao atribuir.'),
            });
          },
        gerarD1(): void {
            operacaoApi.govGerarD1().subscribe({
              next: (r) => notify.ok(`${r.criadas} tarefas geradas para amanhã.`),
              error: () => notify.erroMsg('Falha na geração.'),
            });
          },
        abrirLote(): void {
            operacaoApi
              .lavAbrir({
                fornecedor: store.novoLote.fornecedor,
                qtd_itens: store.novoLote.qtd_itens,
                custo_centavos: Math.round(store.novoLote.custo * 100),
              })
              .subscribe({
                next: (salvo) => {
                  patchState(store, { modalLote: false });
                  patchState(store, { lotes: ((l) => [salvo, ...l])(store.lotes()) });
                  notify.ok('Lote enviado.');
                },
                error: () => notify.erroMsg('Falha ao registrar lote.'),
              });
          },
        devolver(l: LavLote): void {
            const qtd = l.qtd_itens - l.qtd_devolvida;
            operacaoApi.lavDevolver(l.id, qtd).subscribe({
              next: (salvo) => patchState(store, { lotes: ((x) => x.map((o) => (o.id === salvo.id ? salvo : o)))(store.lotes()) }),
              error: () => notify.erroMsg('Falha ao registrar devolução.'),
            });
          },
        fecharMes(): void {
            const comp = store.dataQuadro.slice(0, 7) + '-01';
            operacaoApi.lavFechar(comp).subscribe({
              next: (r) => notify.ok(`Competência fechada — conta a pagar #${r.idlancamento}.`),
              error: () => notify.erroMsg('Competência já fechada ou sem lotes.'),
            });
          },
        gravarMov(): void {
            operacaoApi.enxovalRegistrar(store.novaMov).subscribe({
              next: () => {
                patchState(store, { modalMov: false });
                this.carregarQuadro();
                notify.ok('Movimentação registrada.');
              },
              error: () => notify.erroMsg('Falha ao registrar.'),
            });
          },
        horas(min: number): string {
            return `${(min / 60).toFixed(1)}h`;
          },
        brl(c: number): string {
            return `R$ ${(c / 100).toFixed(2).replace('.', ',')}`;
          },
        iniciarTour(): void {
            tour.iniciar([
              {
                popover: {
                  title: 'Governança da casa',
                  description:
                    'Limpeza dos quartos, enxoval e lavanderia — o sistema ' +
                    '<b>gera as tarefas de amanhã sozinho</b> toda noite.',
                },
              },
              {
                element: '#tour-d1',
                popover: {
                  title: 'Geração D-1',
                  description:
                    'Se precisar antecipar, este botão cria agora as tarefas de ' +
                    'amanhã baseadas nas saídas e estadias do quadro.',
                  side: 'bottom',
                },
              },
              {
                element: '#tour-abas',
                popover: {
                  title: 'Frentes da governança',
                  description:
                    '<b>Quadro do dia</b> — atribua tarefas às camareiras · ' +
                    '<b>Enxoval</b> — entrada/saída de rouparia · <b>Lavanderia</b> — ' +
                    'lotes, prazos e devoluções parciais.',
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
      
      // -- AG Grid -----------------------------------------------------------------
      store.colunasTarefas = [
    {
      headerName: 'Quarto/Local',
      flex: 1,
      minWidth: 120,
      valueGetter: (p: ValueGetterParams) => (p.data?.idquarto ? `Quarto ${p.data.idquarto}` : 'Área comum'),
    },
    {
      headerName: 'Tipo',
      field: 'tipo',
      flex: 0.9,
      minWidth: 110,
      valueFormatter: (p: ValueFormatterParams) => TIPO_ROTULO[p.data?.tipo ?? ''] ?? p.data?.tipo ?? '',
    },
    {
      headerName: 'Est.',
      field: 'estimado_min',
      width: 80,
      type: 'rightAligned',
      valueFormatter: (p: ValueFormatterParams) => `${p.data?.estimado_min ?? 0}min`,
    },
    {
      headerName: 'Responsável',
      field: 'idfuncionario',
      width: 180,
      sortable: false,
      cellRenderer: SelectCell,
      cellRendererParams: {
        rotulo: 'Responsável',
        opcoes: () => [
          { valor: '', rotulo: '—' },
          ...store.funcionarios().map((f) => ({ valor: String(f.id), rotulo: f.nome })),
        ],
        valor: (t: GovTarefa) => (t.idfuncionario === null ? '' : String(t.idfuncionario)),
        onChange: (t: GovTarefa, v: string) => store.atribuir(t.id, v === '' ? null : Number(v)),
      },
    },
    {
      headerName: 'Status',
      field: 'status',
      width: 130,
      cellRenderer: StatusChipCell,
      cellRendererParams: {
        rotulo: (t: GovTarefa) => t.status.replace('_', ' '),
        tom: (t: GovTarefa) =>
          t.status === 'concluida' ? 'ok' : t.status === 'em_andamento' ? 'info' : 'neutro',
      },
    },
    {
      headerName: '',
      width: 110,
      sortable: false,
      filter: false,
      resizable: false,
      cellRenderer: AcoesCell,
      cellRendererParams: {
        acoes: (t: GovTarefa): AcaoDef<GovTarefa>[] =>
          t.status === 'pendente'
            ? [
                {
                  icone: 'play_arrow',
                  titulo: 'Iniciar tarefa',
                  classe: 'ok',
                  onClick: (x) => store.status(x, 'em_andamento'),
                },
              ]
            : t.status === 'em_andamento'
              ? [
                  {
                    icone: 'check',
                    titulo: 'Concluir tarefa',
                    classe: 'ok',
                    onClick: (x) => store.status(x, 'concluida'),
                  },
                ]
              : [],
      },
    },
  ];
      store.colunasPrevisao = [
    {
      headerName: 'Dia',
      field: 'data',
      width: 140,
      valueFormatter: (p: ValueFormatterParams) => fmtDataGrid(p.data?.data),
    },
    { headerName: 'Checkouts', field: 'checkouts', width: 110, type: 'rightAligned' },
    { headerName: 'Stayovers', field: 'stayovers', width: 110, type: 'rightAligned' },
    {
      headerName: 'Demanda',
      field: 'demanda_min',
      width: 110,
      type: 'rightAligned',
      valueFormatter: (p: ValueFormatterParams) => store.horas(p.data?.demanda_min ?? 0),
    },
    {
      headerName: 'Capacidade',
      field: 'capacidade_min',
      width: 120,
      type: 'rightAligned',
      valueFormatter: (p: ValueFormatterParams) =>
        p.data?.capacidade_min ? store.horas(p.data.capacidade_min) : '—',
    },
    {
      headerName: 'Situação',
      field: 'situacao',
      width: 140,
      cellRenderer: StatusChipCell,
      cellRendererParams: {
        rotulo: (d: PrevisaoDia) =>
          d.situacao === 'ok' ? 'OK' : d.situacao === 'sobrecarga' ? 'Sobrecarga' : 'Sem equipe',
        tom: (d: PrevisaoDia) =>
          d.situacao === 'ok' ? 'ok' : d.situacao === 'sobrecarga' ? 'erro' : 'aviso',
      },
    },
  ];
      operacaoApi.painelGovernanca(store.dataQuadro).subscribe({
            next: (p) => {
              patchState(store, { tarefas: p.tarefas });
              patchState(store, { previsao: p.previsao });
              patchState(store, { lotes: p.lotes });
              patchState(store, { movs: p.movs_enxoval });
              patchState(store, { saldoEnxoval: p.saldo_enxoval });
              patchState(store, { funcionarios: p.funcionarios.map((f) => ({ id: f.id, nome: f.nome })) });
            },
            error: () => notify.erroMsg('Falha ao carregar governança.'),
          });
    },
  }),
);
export type GovernancaStore = InstanceType<typeof GovernancaStore>;
