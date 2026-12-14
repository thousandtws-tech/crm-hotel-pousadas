// Lógica e estado de escalas — separada da camada de UI (escalas.component.ts).
// O componente herda os membros; templates e comportamento não mudam.
import { OnInit, inject, signal, Directive } from '@angular/core';
import { finalize } from 'rxjs';
import { OperacaoApi } from '@core/api/operacao.api';
import { NotifyService } from '@core/services/notify.service';
import { TourService } from '@core/services/tour.service';
import {
  CltViolacao,
  EscalaTurno,
  FuncionarioJornada,
  RegimeEscala,
} from '@core/models/operacao.models';
import type { ColDef } from 'ag-grid-community';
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
@Directive()
export abstract class EscalasStore implements OnInit {
  private readonly operacaoApi = inject(OperacaoApi);
  private readonly notify = inject(NotifyService);
  private readonly tour = inject(TourService);

  protected readonly aba = signal<Aba>('grade');
  protected readonly turnos = signal<EscalaTurno[]>([]);
  protected readonly jornadas = signal<FuncionarioJornada[]>([]);
  protected readonly violacoes = signal<CltViolacao[]>([]);

  // -- AG Grid -----------------------------------------------------------------
  protected readonly colunasJornadas: ColDef<FuncionarioJornada>[] = [
    {
      headerName: 'Funcionário',
      flex: 1.4,
      minWidth: 160,
      valueGetter: (p) => this.nomeFunc(p.data?.idfuncionario ?? 0),
    },
    { headerName: 'Regime', field: 'regime', width: 110 },
    {
      headerName: 'Entrada',
      field: 'entrada',
      width: 100,
      valueFormatter: (p) => (p.data?.entrada ?? '').slice(0, 5),
    },
    {
      headerName: 'Saída',
      field: 'saida',
      width: 100,
      valueFormatter: (p) => (p.data?.saida ?? '').slice(0, 5),
    },
    {
      headerName: 'Almoço',
      field: 'almoco_min',
      width: 100,
      type: 'rightAligned',
      valueFormatter: (p) => `${p.data?.almoco_min ?? 0}min`,
    },
    {
      headerName: 'Âncora',
      field: 'ancora',
      width: 120,
      valueFormatter: (p) => fmtDataGrid(p.data?.ancora),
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

  protected readonly chaveViolacao = (v: CltViolacao) => `${v.idfuncionario}-${v.data}-${v.regra}`;

  protected readonly colunasViolacoes: ColDef<CltViolacao>[] = [
    { headerName: 'Funcionário', field: 'funcionario_nome', flex: 1.3, minWidth: 150 },
    {
      headerName: 'Regra',
      field: 'regra',
      flex: 1,
      minWidth: 130,
      valueFormatter: (p) => REGRA_ROTULO[p.data?.regra ?? ''] ?? p.data?.regra ?? '',
    },
    {
      headerName: 'Data',
      field: 'data',
      width: 105,
      valueFormatter: (p) => fmtDataGrid(p.data?.data),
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
      headerName: 'Ações',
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
                  onClick: (x) => this.corrigir(x),
                },
              ]
            : [],
      },
    },
  ];
  protected readonly funcionarios = signal<{ id: number; nome: string }[]>([]);
  protected readonly salvandoFormulario = signal(false);
  protected readonly modalJornada = signal(false);
  protected readonly alterados = signal<Set<number>>(new Set());
  protected readonly estadoGrade = signal<'carregando' | 'pronto' | 'erro'>('carregando');
  protected readonly estadoClt = signal<'carregando' | 'pronto' | 'erro' | 'indisponivel'>(
    'carregando',
  );
  private consultaGrade = 0;
  // Datas locais (não UTC): toISOString vira o dia às 21h no horário de Brasília.
  protected inicio = EscalasStore.dataLocal(new Date());
  protected fim = EscalasStore.dataLocal(new Date(Date.now() + 13 * 864e5));
  protected diasGerar = 30;
  protected jornadaForm: {
    idfuncionario: number;
    regime: RegimeEscala;
    entrada: string;
    saida: string;
    almoco_min: number;
    ancora: string;
  } = {
    idfuncionario: 0,
    regime: '6x1',
    entrada: '08:00',
    saida: '17:00',
    almoco_min: 60,
    ancora: EscalasStore.dataLocal(new Date()),
  };
  protected readonly regraRotulo = REGRA_ROTULO;
  private nomes = new Map<number, string>();

  private static dataLocal(d: Date): string {
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
  }

  // 1 request consolidada — turnos + jornadas + violações CLT + funcionários.
  ngOnInit(): void {
    const consulta = ++this.consultaGrade;
    this.operacaoApi.painelEscalas(this.inicio, this.fim).subscribe({
      next: (p) => {
        this.funcionarios.set(p.funcionarios.map((f) => ({ id: f.id, nome: f.nome })));
        this.nomes = new Map(p.funcionarios.map((f) => [f.id, f.nome]));
        if (consulta === this.consultaGrade) this.atualizarGrade(p.turnos);
        this.jornadas.set(p.jornadas);
        if (this.aba() !== 'clt') {
          this.violacoes.set(p.violacoes_clt ?? []);
          this.estadoClt.set(p.violacoes_clt === null ? 'indisponivel' : 'pronto');
        }
      },
      error: () => {
        if (consulta === this.consultaGrade) this.estadoGrade.set('erro');
        if (this.aba() !== 'clt') this.estadoClt.set('erro');
        this.notify.erroMsg('Falha ao carregar escalas.');
      },
    });
  }

  protected periodoInvalido(): boolean {
    return !this.inicio || !this.fim || this.fim < this.inicio;
  }

  private atualizarGrade(turnos: EscalaTurno[]): void {
    this.turnos.set(turnos);
    this.alterados.set(new Set());
    this.horasEdit.clear();
    this.estadoGrade.set('pronto');
  }

  carregar(): void {
    const consulta = ++this.consultaGrade;
    if (this.periodoInvalido()) return;
    this.estadoGrade.set('carregando');
    this.operacaoApi.turnos(this.inicio, this.fim).subscribe({
      next: (t) => {
        if (consulta === this.consultaGrade) this.atualizarGrade(t);
      },
      error: () => {
        if (consulta === this.consultaGrade) this.estadoGrade.set('erro');
      },
    });
  }

  nomeFunc(id: number): string {
    return this.nomes.get(id) ?? `#${id}`;
  }

  editado(t: EscalaTurno): void {
    this.alterados.update((s) => new Set(s).add(t.id));
  }

  protected readonly horasEdit = new Map<string, string>();

  hhmm(iso: string): string {
    return iso.slice(11, 16);
  }

  salvarTurno(t: EscalaTurno): void {
    const inicio = `${t.data}T${this.horasEdit.get(t.id + '-i') ?? this.hhmm(t.inicio)}:00Z`;
    const fim = `${t.data}T${this.horasEdit.get(t.id + '-f') ?? this.hhmm(t.fim)}:00Z`;
    this.operacaoApi.turnoAtualizar(t.id, { inicio, fim, almoco_min: t.almoco_min }).subscribe({
      next: (salvo) => {
        this.turnos.update((l) => l.map((x) => (x.id === salvo.id ? salvo : x)));
        this.alterados.update((s) => {
          const n = new Set(s);
          n.delete(t.id);
          return n;
        });
        this.notify.ok('Turno atualizado.');
      },
      error: () => this.notify.erroMsg('Falha ao salvar turno.'),
    });
  }

  removerTurno(t: EscalaTurno): void {
    this.operacaoApi.removerTurno(t.id).subscribe({
      next: () => this.turnos.update((l) => l.filter((x) => x.id !== t.id)),
      error: () => this.notify.erroMsg('Falha ao excluir turno.'),
    });
  }

  gravarJornada(): void {
    if (
      this.salvandoFormulario() ||
      !this.jornadaForm.idfuncionario ||
      !this.jornadaForm.entrada ||
      !this.jornadaForm.saida ||
      !this.jornadaForm.ancora ||
      this.diasGerar < 7 ||
      this.diasGerar > 90
    )
      return;
    this.salvandoFormulario.set(true);
    this.operacaoApi
      .gravarJornada(
        {
          ...this.jornadaForm,
          entrada: this.jornadaForm.entrada + ':00',
          saida: this.jornadaForm.saida + ':00',
        },
        this.diasGerar,
      )
      .pipe(finalize(() => this.salvandoFormulario.set(false)))
      .subscribe({
        next: () => {
          this.modalJornada.set(false);
          this.operacaoApi
            .jornadas()
            .subscribe({ next: (j) => this.jornadas.set(j), error: () => undefined });
          this.carregar();
          this.notify.ok(`Jornada salva — turnos gerados por ${this.diasGerar} dias.`);
        },
        error: () => this.notify.erroMsg('Falha ao salvar jornada.'),
      });
  }

  validarClt(): void {
    this.estadoClt.set('carregando');
    this.operacaoApi.cltValidar(14).subscribe({
      next: (v) => {
        this.violacoes.set(v);
        this.estadoClt.set('pronto');
      },
      error: (e) => this.estadoClt.set(e.status === 403 ? 'indisponivel' : 'erro'),
    });
  }

  corrigir(v: CltViolacao): void {
    this.operacaoApi.cltCorrigir(v.correcao).subscribe({
      next: () => {
        this.validarClt();
        this.carregar();
        this.notify.ok('Correção aplicada.');
      },
      error: () => this.notify.erroMsg('Falha ao aplicar correção.'),
    });
  }

  iniciarTour(): void {
    this.tour.iniciar([
      {
        popover: {
          title: 'Escalas',
          description:
            'Cadastre jornadas nos regimes 5x1, 6x1 e 12x36 e consulte os turnos gerados.',
        },
      },
      {
        element: '#tour-clt',
        popover: {
          title: 'Validação CLT',
          description:
            'Confere os próximos 14 dias: horas extras, descanso mínimo entre ' +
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
            '<b>Grade de turnos</b> — consulte e ajuste horários · ' +
            '<b>Jornadas</b> — consulte as jornadas cadastradas · ' +
            '<b>Conformidade CLT</b> — veja pendências da verificação.',
          side: 'bottom',
        },
      },
    ]);
  }
}
