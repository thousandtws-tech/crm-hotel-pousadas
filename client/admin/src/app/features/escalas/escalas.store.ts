// Lógica e estado de escalas — separada da camada de UI (escalas.component.ts).
// O componente herda os membros; templates e comportamento não mudam.
import { inject } from '@angular/core';
import { OperacaoApi } from '@core/api/operacao.api';
import { NotifyService } from '@core/services/notify.service';
import { TourService } from '@core/services/tour.service';
import { CltViolacao, EscalaTurno, FuncionarioJornada } from '@core/models/operacao.models';
import type { ColDef, ValueFormatterParams, ValueGetterParams } from 'ag-grid-community';
import { AcaoDef, AcoesCell, fmtDataGrid, StatusChipCell } from '@shared/data-grid/grid-cells';

type Aba = 'grade' | 'jornadas' | 'clt';

const REGRA_ROTULO: Record<string, string> = {
  interjornada: 'Interjornada <11h',
  dsr: 'DSR semanal',
  jornada_diaria: 'Jornada diária',
  almoco: 'Intervalo de almoço',
  duracao: 'Duração do turno',
  duplicado: 'Turno duplicado',
};

/** Escalas — jornadas por regime, grade de turnos e conformidade CLT. */
import { patchState, signalStore, withHooks, withMethods, withProps, withState } from '@ngrx/signals';

function dataLocal (d: Date): string {
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
  }

let nomes = new Map<number, string>();

interface EscalasState {
  aba: Aba;
  turnos: EscalaTurno[];
  jornadas: FuncionarioJornada[];
  violacoes: CltViolacao[];
  funcionarios: { id: number; nome: string }[];
  modalJornada: boolean;
  alterados: Set<number>;
}

export const EscalasStore = signalStore(
  withState<EscalasState>({
    aba: 'grade',
    turnos: [],
    jornadas: [],
    violacoes: [],
    funcionarios: [],
    modalJornada: false,
    alterados: new Set<number>(),
  }),
  withProps(() => ({
    colunasJornadas: undefined as unknown as ColDef<FuncionarioJornada>[] /* lateInit */,
    chaveViolacao: (v: CltViolacao) =>
    `${v.idfuncionario}-${v.data}-${v.regra}`,
    colunasViolacoes: undefined as unknown as ColDef<CltViolacao>[] /* lateInit */,
    inicio: dataLocal(new Date()),
    fim: dataLocal(new Date(Date.now() + 13 * 864e5)),
    diasGerar: 30,
    jornadaForm: {
    idfuncionario: 0,
    regime: '6x1',
    entrada: '08:00',
    saida: '17:00',
    almoco_min: 60,
    ancora: dataLocal(new Date()),
  },
    regraRotulo: REGRA_ROTULO,
    horasEdit: new Map<string, string>(),
  })),
  withMethods(
    (store,
      operacaoApi = inject(OperacaoApi),
      notify = inject(NotifyService),
      tour = inject(TourService),
    ) => {
      return {
        definirAba(v: Aba): void {
                patchState(store, { aba: v });
              },
        definirModalJornada(v: boolean): void {
                patchState(store, { modalJornada: v });
              },

        carregar(): void {
            operacaoApi.turnos(store.inicio, store.fim).subscribe({
              next: (t) => {
                patchState(store, { turnos: t });
                patchState(store, { alterados: new Set<number>() });
              },
              error: () => notify.erroMsg('Falha ao carregar turnos.'),
            });
          },
        nomeFunc(id: number): string {
            return nomes.get(id) ?? `#${id}`;
          },
        editado(t: EscalaTurno): void {
            patchState(store, { alterados: ((s) => new Set(s).add(t.id))(store.alterados()) });
          },
        hhmm(iso: string): string {
            return iso.slice(11, 16);
          },
        salvarTurno(t: EscalaTurno): void {
            const inicio = `${t.data}T${store.horasEdit.get(t.id + '-i') ?? this.hhmm(t.inicio)}:00Z`;
            const fim = `${t.data}T${store.horasEdit.get(t.id + '-f') ?? this.hhmm(t.fim)}:00Z`;
            operacaoApi.turnoAtualizar(t.id, { inicio, fim, almoco_min: t.almoco_min }).subscribe({
              next: (salvo) => {
                patchState(store, { turnos: ((l) => l.map((x) => (x.id === salvo.id ? salvo : x)))(store.turnos()) });
                patchState(store, { alterados: ((s) => {
                  const n = new Set(s);
                  n.delete(t.id);
                  return n;
                })(store.alterados()) });
                notify.ok('Turno atualizado.');
              },
              error: () => notify.erroMsg('Falha ao salvar turno.'),
            });
          },
        removerTurno(t: EscalaTurno): void {
            operacaoApi.removerTurno(t.id).subscribe({
              next: () => patchState(store, { turnos: ((l) => l.filter((x) => x.id !== t.id))(store.turnos()) }),
              error: () => notify.erroMsg('Falha ao excluir turno.'),
            });
          },
        gravarJornada(): void {
            operacaoApi
              .gravarJornada(
                {
                  ...store.jornadaForm,
                  entrada: store.jornadaForm.entrada + ':00',
                  saida: store.jornadaForm.saida + ':00',
                },
                store.diasGerar,
              )
              .subscribe({
                next: () => {
                  patchState(store, { modalJornada: false });
                  operacaoApi
                    .jornadas()
                    .subscribe({ next: (j) => patchState(store, { jornadas: j }), error: () => undefined });
                  this.carregar();
                  notify.ok(`Jornada salva — turnos gerados por ${store.diasGerar} dias.`);
                },
                error: () => notify.erroMsg('Falha ao salvar jornada.'),
              });
          },
        validarClt(): void {
            operacaoApi.cltValidar(14).subscribe({
              next: (v) => patchState(store, { violacoes: v }),
              error: () => undefined,
            });
          },
        corrigir(v: CltViolacao): void {
            operacaoApi.cltCorrigir(v.correcao).subscribe({
              next: () => {
                this.validarClt();
                this.carregar();
                notify.ok('Correção aplicada.');
              },
              error: () => notify.erroMsg('Falha ao aplicar correção.'),
            });
          },
        iniciarTour(): void {
            tour.iniciar([
              {
                popover: {
                  title: 'Escalas & CLT',
                  description:
                    'Jornadas 5x1, 6x1 e 12x36 com <b>validação automática</b> das ' +
                    'regras trabalhistas — o sistema aponta a violação antes de ela ' +
                    'virar passivo.',
                },
              },
              {
                element: '#tour-clt',
                popover: {
                  title: 'Validação CLT',
                  description:
                    'Roda a checagem no período: horas extras, descanso mínimo entre ' +
                    'jornadas e folga semanal. Violações saem listadas com a ' +
                    '<b>correção sugerida em 1 clique</b>.',
                  side: 'bottom',
                },
              },
              {
                element: '#tour-abas',
                popover: {
                  title: 'Seções',
                  description:
                    '<b>Grade de turnos</b> — monte a escala da semana · ' +
                    '<b>Jornadas</b> — horas trabalhadas por funcionário · ' +
                    '<b>Violações</b> — o que precisa de correção.',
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
      store.colunasJornadas = [
    {
      headerName: 'Funcionário',
      flex: 1.4,
      minWidth: 160,
      valueGetter: (p: ValueGetterParams) => store.nomeFunc(p.data?.idfuncionario ?? 0),
    },
    { headerName: 'Regime', field: 'regime', width: 110 },
    {
      headerName: 'Entrada',
      field: 'entrada',
      width: 100,
      valueFormatter: (p: ValueFormatterParams) => (p.data?.entrada ?? '').slice(0, 5),
    },
    {
      headerName: 'Saída',
      field: 'saida',
      width: 100,
      valueFormatter: (p: ValueFormatterParams) => (p.data?.saida ?? '').slice(0, 5),
    },
    {
      headerName: 'Almoço',
      field: 'almoco_min',
      width: 100,
      type: 'rightAligned',
      valueFormatter: (p: ValueFormatterParams) => `${p.data?.almoco_min ?? 0}min`,
    },
    {
      headerName: 'Âncora',
      field: 'ancora',
      width: 120,
      valueFormatter: (p: ValueFormatterParams) => fmtDataGrid(p.data?.ancora),
    },
    {
      headerName: 'Ativo',
      field: 'ativo',
      width: 90,
      cellRenderer: StatusChipCell,
      cellRendererParams: {
        rotulo: (j: FuncionarioJornada) => (j.ativo ? 'Sim' : 'Não'),
        tom: (j: FuncionarioJornada) => (j.ativo ? 'ok' : 'neutro'),
      },
    },
  ];
      store.colunasViolacoes = [
    { headerName: 'Funcionário', field: 'funcionario_nome', flex: 1.3, minWidth: 150 },
    {
      headerName: 'Regra',
      field: 'regra',
      flex: 1,
      minWidth: 130,
      valueFormatter: (p: ValueFormatterParams) => REGRA_ROTULO[p.data?.regra ?? ''] ?? p.data?.regra ?? '',
    },
    {
      headerName: 'Data',
      field: 'data',
      width: 105,
      valueFormatter: (p: ValueFormatterParams) => fmtDataGrid(p.data?.data),
    },
    { headerName: 'Detalhe', field: 'detalhe', flex: 1.5, minWidth: 180 },
    {
      headerName: 'Severidade',
      field: 'severidade',
      width: 115,
      cellRenderer: StatusChipCell,
      cellRendererParams: {
        rotulo: (v: CltViolacao) => v.severidade,
        tom: (v: CltViolacao) => (v.severidade === 'alta' ? 'erro' : 'aviso'),
      },
    },
    {
      headerName: '',
      width: 100,
      sortable: false,
      filter: false,
      resizable: false,
      cellRenderer: AcoesCell,
      cellRendererParams: {
        acoes: (v: CltViolacao): AcaoDef<CltViolacao>[] =>
          v.correcao
            ? [
                {
                  icone: 'build',
                  titulo: 'Corrigir em 1 clique',
                  classe: 'ok',
                  onClick: (x) => store.corrigir(x),
                },
              ]
            : [],
      },
    },
  ];
      operacaoApi.painelEscalas(store.inicio, store.fim).subscribe({
            next: (p) => {
              patchState(store, { funcionarios: p.funcionarios.map((f) => ({ id: f.id, nome: f.nome })) });
              nomes = new Map(p.funcionarios.map((f) => [f.id, f.nome]));
              patchState(store, { turnos: p.turnos });
              patchState(store, { alterados: new Set<number>() });
              patchState(store, { jornadas: p.jornadas });
              // null = sem nível gerencial — mesma ausência do 403 silencioso de antes.
              if (p.violacoes_clt) patchState(store, { violacoes: p.violacoes_clt });
            },
            error: () => notify.erroMsg('Falha ao carregar escalas.'),
          });
    },
  }),
);
export type EscalasStore = InstanceType<typeof EscalasStore>;
