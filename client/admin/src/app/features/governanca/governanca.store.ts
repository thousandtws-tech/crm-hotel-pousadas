// Lógica e estado de governanca — separada da camada de UI (governanca.component.ts).
// O componente herda os membros; templates e comportamento não mudam.
import { OnInit, inject, signal, Directive } from '@angular/core';
import { OperacaoApi } from '@core/api/operacao.api';
import { NotifyService } from '@core/services/notify.service';
import { TourService } from '@core/services/tour.service';
import {
  EnxovalMov,
  GovTarefa,
  LavLote,
  PrevisaoDia,
  StatusTarefaGov,
} from '@core/models/operacao.models';
import type { ColDef } from 'ag-grid-community';
import {
  AcaoDef,
  AcoesCell,
  fmtDataGrid,
  SelectCell,
  StatusChipCell,
} from '@shared/data-grid/grid-cells';

type Aba = 'quadro' | 'previsao' | 'lavanderia';

const TIPO_ROTULO: Record<string, string> = {
  checkout: 'Checkout',
  stayover: 'Stayover',
  semanal: 'Semanal',
  area_comum: 'Área comum',
  extra: 'Extra',
};

/** Governança — tarefas do dia, previsão de demanda e lavanderia/enxoval. */
@Directive()
export abstract class GovernancaStore implements OnInit {
  private readonly operacaoApi = inject(OperacaoApi);
  private readonly notify = inject(NotifyService);
  private readonly tour = inject(TourService);

  protected readonly aba = signal<Aba>('quadro');
  protected readonly tarefas = signal<GovTarefa[]>([]);
  protected readonly previsao = signal<PrevisaoDia[]>([]);
  protected readonly lotes = signal<LavLote[]>([]);
  protected readonly movs = signal<EnxovalMov[]>([]);
  protected readonly saldoEnxoval = signal<[string, number][]>([]);
  protected readonly funcionarios = signal<{ id: number; nome: string }[]>([]);

  // -- AG Grid -----------------------------------------------------------------
  protected readonly colunasTarefas: ColDef<GovTarefa>[] = [
    {
      headerName: 'Quarto/Local',
      flex: 1,
      minWidth: 120,
      valueGetter: (p) => (p.data?.idquarto ? `Quarto ${p.data.idquarto}` : 'Área comum'),
    },
    {
      headerName: 'Tipo',
      field: 'tipo',
      flex: 0.9,
      minWidth: 110,
      valueFormatter: (p) => TIPO_ROTULO[p.data?.tipo ?? ''] ?? p.data?.tipo ?? '',
    },
    {
      headerName: 'Est.',
      field: 'estimado_min',
      width: 80,
      type: 'rightAligned',
      valueFormatter: (p) => `${p.data?.estimado_min ?? 0}min`,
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
          ...this.funcionarios().map((f) => ({ valor: String(f.id), rotulo: f.nome })),
        ],
        valor: (t: GovTarefa) => (t.idfuncionario === null ? '' : String(t.idfuncionario)),
        onChange: (t: GovTarefa, v: string) => this.atribuir(t.id, v === '' ? null : Number(v)),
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
      headerName: 'Ações',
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
                  onClick: (x) => this.status(x, 'em_andamento'),
                },
              ]
            : t.status === 'em_andamento'
              ? [
                  {
                    icone: 'check',
                    titulo: 'Concluir tarefa',
                    classe: 'ok',
                    onClick: (x) => this.status(x, 'concluida'),
                  },
                ]
              : [],
      },
    },
  ];

  protected readonly colunasPrevisao: ColDef<PrevisaoDia>[] = [
    {
      headerName: 'Dia',
      field: 'data',
      width: 140,
      valueFormatter: (p) => fmtDataGrid(p.data?.data),
    },
    { headerName: 'Checkouts', field: 'checkouts', width: 110, type: 'rightAligned' },
    { headerName: 'Stayovers', field: 'stayovers', width: 110, type: 'rightAligned' },
    {
      headerName: 'Demanda',
      field: 'demanda_min',
      width: 110,
      type: 'rightAligned',
      valueFormatter: (p) => this.horas(p.data?.demanda_min ?? 0),
    },
    {
      headerName: 'Capacidade',
      field: 'capacidade_min',
      width: 120,
      type: 'rightAligned',
      valueFormatter: (p) =>
        p.data?.capacidade_min ? this.horas(p.data.capacidade_min) : '—',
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

  protected readonly linhaCriticaPrev: Record<string, (p: { data?: PrevisaoDia }) => boolean> =
    { 'dg-critica': (p) => p.data?.situacao !== 'ok' };
  protected readonly modalLote = signal(false);
  protected readonly modalMov = signal(false);
  // Data local (não UTC): toISOString vira o dia às 21h no horário de Brasília.
  protected dataQuadro = GovernancaStore.hojeLocal();
  protected novoLote = { fornecedor: '', qtd_itens: 0, custo: 0 };
  protected novaMov = { tipo_item: '', quantidade: 1, origem: 'estoque', destino: 'lavanderia' };
  protected readonly tipoRotulo = TIPO_ROTULO;

  private static hojeLocal(): string {
    const d = new Date();
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
  }

  // 1 request consolidada — backend resolve as 6 leituras em paralelo.
  ngOnInit(): void {
    this.operacaoApi.painelGovernanca(this.dataQuadro).subscribe({
      next: (p) => {
        this.tarefas.set(p.tarefas);
        this.previsao.set(p.previsao);
        this.lotes.set(p.lotes);
        this.movs.set(p.movs_enxoval);
        this.saldoEnxoval.set(p.saldo_enxoval);
        this.funcionarios.set(p.funcionarios.map((f) => ({ id: f.id, nome: f.nome })));
      },
      error: () => this.notify.erroMsg('Falha ao carregar governança.'),
    });
  }

  carregarQuadro(): void {
    this.operacaoApi.govQuadro(this.dataQuadro).subscribe({
      next: (t) => this.tarefas.set(t),
      error: () => this.notify.erroMsg('Falha ao carregar tarefas.'),
    });
  }

  status(t: GovTarefa, status: StatusTarefaGov): void {
    this.operacaoApi.govStatus(t.id, status).subscribe({
      next: (salva) => this.tarefas.update((l) => l.map((x) => (x.id === salva.id ? salva : x))),
      error: () => this.notify.erroMsg('Não foi possível atualizar.'),
    });
  }

  atribuir(id: number, idfuncionario: number | null): void {
    if (!idfuncionario) return;
    this.operacaoApi.govAtribuir(id, idfuncionario).subscribe({
      next: (salva) => {
        this.tarefas.update((l) => l.map((x) => (x.id === salva.id ? salva : x)));
        this.notify.ok('Responsável atribuído.');
      },
      error: () => this.notify.erroMsg('Falha ao atribuir.'),
    });
  }

  gerarD1(): void {
    this.operacaoApi.govGerarD1().subscribe({
      next: (r) => this.notify.ok(`${r.criadas} tarefas geradas para amanhã.`),
      error: () => this.notify.erroMsg('Falha na geração.'),
    });
  }

  abrirLote(): void {
    this.operacaoApi
      .lavAbrir({
        fornecedor: this.novoLote.fornecedor,
        qtd_itens: this.novoLote.qtd_itens,
        custo_centavos: Math.round(this.novoLote.custo * 100),
      })
      .subscribe({
        next: (salvo) => {
          this.modalLote.set(false);
          this.lotes.update((l) => [salvo, ...l]);
          this.notify.ok('Lote enviado.');
        },
        error: () => this.notify.erroMsg('Falha ao registrar lote.'),
      });
  }

  devolver(l: LavLote): void {
    const qtd = l.qtd_itens - l.qtd_devolvida;
    this.operacaoApi.lavDevolver(l.id, qtd).subscribe({
      next: (salvo) => this.lotes.update((x) => x.map((o) => (o.id === salvo.id ? salvo : o))),
      error: () => this.notify.erroMsg('Falha ao registrar devolução.'),
    });
  }

  fecharMes(): void {
    const comp = this.dataQuadro.slice(0, 7) + '-01';
    this.operacaoApi.lavFechar(comp).subscribe({
      next: (r) => this.notify.ok(`Competência fechada — conta a pagar #${r.idlancamento}.`),
      error: () => this.notify.erroMsg('Competência já fechada ou sem lotes.'),
    });
  }

  gravarMov(): void {
    this.operacaoApi.enxovalRegistrar(this.novaMov).subscribe({
      next: () => {
        this.modalMov.set(false);
        this.ngOnInit();
        this.notify.ok('Movimentação registrada.');
      },
      error: () => this.notify.erroMsg('Falha ao registrar.'),
    });
  }

  horas(min: number): string {
    return `${(min / 60).toFixed(1)}h`;
  }

  brl(c: number): string {
    return `R$ ${(c / 100).toFixed(2).replace('.', ',')}`;
  }

  iniciarTour(): void {
    this.tour.iniciar([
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
  }
}
