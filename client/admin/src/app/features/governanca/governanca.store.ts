// Lógica e estado de governanca — separada da camada de UI (governanca.component.ts).
// O componente herda os membros; templates e comportamento não mudam.
import { computed, OnInit, inject, signal, Directive } from '@angular/core';
import { finalize } from 'rxjs';
import { ComprasApi } from '@core/api/compras.api';
import { Fornecedor } from '@core/models/compras.models';
import { lerCentavos } from './lavanderia-valores';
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
  checkout: 'Limpeza após saída',
  stayover: 'Limpeza durante estadia',
  semanal: 'Semanal',
  area_comum: 'Área comum',
  extra: 'Extra',
};
const STATUS_ROTULO: Record<StatusTarefaGov, string> = {
  pendente: 'Pendente',
  em_andamento: 'Em andamento',
  concluida: 'Concluída',
  cancelada: 'Cancelada',
};
const FILTROS_QUADRO = [
  { status: '', rotulo: 'Todas' },
  { status: 'pendente', rotulo: 'Pendentes' },
  { status: 'em_andamento', rotulo: 'Em andamento' },
  { status: 'concluida', rotulo: 'Concluídas' },
] as const;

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
      headerName: 'Tempo estimado',
      field: 'estimado_min',
      width: 140,
      type: 'rightAligned',
      valueFormatter: (p) => `${p.data?.estimado_min ?? 0} min`,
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
        rotulo: (t: GovTarefa) => STATUS_ROTULO[t.status],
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
      valueFormatter: (p) => (p.data?.capacidade_min ? this.horas(p.data.capacidade_min) : '—'),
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

  protected readonly linhaCriticaPrev: Record<string, (p: { data?: PrevisaoDia }) => boolean> = {
    'dg-critica': (p) => p.data?.situacao !== 'ok',
  };
  protected readonly salvandoFormulario = signal(false);
  protected readonly filtroQuadro = signal<StatusTarefaGov | ''>('');
  protected readonly tarefasVisiveis = computed(() => {
    const filtro = this.filtroQuadro();
    return filtro ? this.tarefas().filter((t) => t.status === filtro) : this.tarefas();
  });
  protected readonly resumoQuadro = computed(() => {
    const tarefas = this.tarefas();
    return FILTROS_QUADRO.map((f) => ({
      ...f,
      valor: f.status ? tarefas.filter((t) => t.status === f.status).length : tarefas.length,
    }));
  });
  protected readonly modalLote = signal(false);
  protected readonly modalMov = signal(false);
  // Data local (não UTC): toISOString vira o dia às 21h no horário de Brasília.
  protected dataQuadro = GovernancaStore.hojeLocal();
  private readonly comprasApi = inject(ComprasApi);
  protected readonly prestadores = signal<Fornecedor[]>([]);
  protected readonly statusPrestadores = signal<'carregando' | 'ok' | 'erro'>('carregando');
  protected readonly modalDevolucao = signal<LavLote | null>(null);
  protected readonly modalFechamento = signal(false);
  protected readonly modalReinspecao = signal<LavLote | null>(null);
  protected reinspecionadas: number | null = null;
  protected motivoReinspecao = '';
  protected readonly carregandoLotes = signal(false);
  protected readonly erroLotes = signal(false);
  protected readonly mesLavanderia = signal(GovernancaStore.hojeLocal().slice(0, 7));
  protected readonly fornecedoresMes = computed(() =>
    [...new Map(this.lotes().filter(l => l.idfornecedor && l.status !== 'fechado')
      .map(l => [l.idfornecedor!, l.fornecedor])).entries()]
  );
  protected readonly resumoLavanderia = computed(() => this.lotes().reduce(
    (r,l) => ({
      enviados: r.enviados + l.qtd_itens, devolvidos: r.devolvidos + l.qtd_devolvida,
      separadas: r.separadas + (l.qtd_separada ?? 0),
      pendentes: r.pendentes + Math.max(0, l.qtd_itens - l.qtd_devolvida),
    }), { enviados: 0, devolvidos: 0, separadas: 0, pendentes: 0 }));
  protected novoLote = { idfornecedor: null as number | null, qtd_itens: null as number | null, custo: '', observacao: '' };
  protected quantidadeDevolvida: number | null = null;
  protected quantidadeSeparada: number | null = 0;
  protected motivoSeparacao = '';
  protected fornecedorFechamento: number | null = null;
  protected vencimentoLavanderia = '';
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
        if (this.aba() !== 'lavanderia') this.lotes.set(p.lotes);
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

  protected abrirLavanderia(): void {
    this.aba.set('lavanderia');
    this.carregarLotes();
  }

  protected carregarLotes(): void {
    const competencia = this.mesLavanderia();
    if (!/^\d{4}-\d{2}$/.test(competencia)) return;
    this.erroLotes.set(false);
    this.carregandoLotes.set(true);
    this.operacaoApi.lavLotes(competencia + '-01').subscribe({
      next: (lotes) => {
        if (this.mesLavanderia() !== competencia) return;
        this.lotes.set(lotes);
        this.carregandoLotes.set(false);
      },
      error: () => {
        if (this.mesLavanderia() !== competencia) return;
        this.carregandoLotes.set(false);
        this.erroLotes.set(true);
      },
    });
  }

  protected trocarMes(mes: string): void {
    if (!/^\d{4}-\d{2}$/.test(mes)) return;
    this.mesLavanderia.set(mes);
    this.carregarLotes();
  }

  protected abrirFormularioLote(): void {
    this.novoLote = { idfornecedor: null, qtd_itens: null, custo: '', observacao: '' };
    this.modalLote.set(true);
    this.statusPrestadores.set('carregando');
    this.comprasApi.listarFornecedores().subscribe({
      next: (lista) => { this.prestadores.set(lista); this.statusPrestadores.set('ok'); },
      error: () => this.statusPrestadores.set('erro'),
    });
  }

  protected loteValido(): boolean {
    const qtd = this.novoLote.qtd_itens;
    return !!this.novoLote.idfornecedor && qtd !== null && Number.isInteger(qtd) &&
      qtd > 0 && qtd <= 1_000_000 && lerCentavos(this.novoLote.custo) !== null;
  }

  abrirLote(): void {
    if (this.salvandoFormulario() || !this.loteValido()) return;
    const atual = this.mesLavanderia();
    this.salvandoFormulario.set(true);
    this.operacaoApi.lavAbrir({
      idfornecedor: this.novoLote.idfornecedor,
      qtd_itens: this.novoLote.qtd_itens,
      competencia: atual + '-01',
      custo_centavos: lerCentavos(this.novoLote.custo),
      observacao: this.novoLote.observacao.trim(),
    }).pipe(finalize(() => this.salvandoFormulario.set(false))).subscribe({
      next: () => { this.modalLote.set(false); this.carregarLotes(); this.notify.ok('Envio registrado.'); },
      error: (e) => this.notify.erroMsg(this.mensagemLavanderia(e, 'Falha ao registrar lote.')),
    });
  }

  protected abrirConferencia(lote: LavLote): void {
    this.quantidadeDevolvida = null;
    this.quantidadeSeparada = 0;
    this.motivoSeparacao = '';
    this.modalDevolucao.set(lote);
  }

  protected devolucaoValida(lote: LavLote): boolean {
    const qtd = this.quantidadeDevolvida;
    const separadas = this.quantidadeSeparada ?? 0;
    return qtd !== null && Number.isInteger(qtd) && qtd > 0 && qtd <= lote.qtd_itens - lote.qtd_devolvida &&
      Number.isInteger(separadas) && separadas >= 0 && separadas <= qtd &&
      (separadas === 0 || !!this.motivoSeparacao.trim());
  }

  devolver(lote: LavLote): void {
    const qtd = this.quantidadeDevolvida;
    if (qtd === null || !this.devolucaoValida(lote) || this.salvandoFormulario()) return;
    this.salvandoFormulario.set(true);
    this.operacaoApi.lavDevolver(lote.id, qtd, lote.qtd_devolvida, this.quantidadeSeparada ?? 0,
      this.quantidadeSeparada ? this.motivoSeparacao.trim() : null)
      .pipe(finalize(() => this.salvandoFormulario.set(false))).subscribe({
        next: (salvo) => {
          this.modalDevolucao.set(null);
          this.lotes.update((l) => l.map(x => x.id === salvo.id ? salvo : x));
          this.notify.ok(salvo.qtd_separada ? 'Retorno registrado com peças separadas para revisão.' :
            salvo.status === 'devolvido' ? 'Devolução completa.' : 'Devolução parcial registrada.');
        },
        error: (e) => {
          if (e.status === 409) { this.modalDevolucao.set(null); this.carregarLotes(); }
          this.notify.erroMsg(this.mensagemLavanderia(e, 'Falha ao registrar devolução.'));
        },
      });
  }

  protected abrirReinspecao(lote: LavLote): void {
    this.reinspecionadas = null;
    this.motivoReinspecao = '';
    this.modalReinspecao.set(lote);
  }

  protected reinspecaoValida(lote: LavLote): boolean {
    const qtd = this.reinspecionadas;
    return qtd !== null && Number.isInteger(qtd) && qtd > 0 && qtd <= lote.qtd_separada &&
      !!this.motivoReinspecao.trim();
  }

  protected registrarReinspecao(lote: LavLote): void {
    if (this.salvandoFormulario() || !this.reinspecaoValida(lote) || this.reinspecionadas === null) return;
    this.salvandoFormulario.set(true);
    this.operacaoApi.lavReinspecionar(lote.id, this.reinspecionadas, lote.qtd_separada, this.motivoReinspecao.trim())
      .pipe(finalize(() => this.salvandoFormulario.set(false))).subscribe({
        next: (salvo) => {
          this.modalReinspecao.set(null);
          this.lotes.update(l => l.map(x => x.id === salvo.id ? salvo : x));
          this.notify.ok('Peças aceitas na reinspeção.');
        },
        error: (e) => {
          if (e.status === 409) { this.modalReinspecao.set(null); this.carregarLotes(); }
          this.notify.erroMsg(this.mensagemLavanderia(e, 'Não foi possível registrar a reinspeção.'));
        },
      });
  }

  protected abrirFechamento(): void {
    this.fornecedorFechamento = this.fornecedoresMes().length === 1 ? this.fornecedoresMes()[0][0] : null;
    this.vencimentoLavanderia = '';
    this.modalFechamento.set(true);
  }

  protected lotesFechamento(): LavLote[] {
    return this.lotes().filter(l => l.status !== 'fechado' &&
      (this.fornecedorFechamento === null || l.idfornecedor === this.fornecedorFechamento));
  }

  protected fechamentoValido(): boolean {
    const lotes = this.lotesFechamento();
    if (!lotes.length || lotes.some(l => l.qtd_devolvida !== l.qtd_itens || l.qtd_separada > 0)) return false;
    if (this.fornecedorFechamento === null && (lotes.some(l => l.idfornecedor) ||
      new Set(lotes.map(l => l.fornecedor.trim().toLowerCase())).size !== 1)) return false;
    const total = this.totalFechamento();
    return /^\d{4}-\d{2}-\d{2}$/.test(this.vencimentoLavanderia) &&
      Number.isSafeInteger(total) && total > 0 && total <= 999_999_999_999;
  }

  protected totalFechamento(): number {
    return this.lotesFechamento().reduce((n,l)=> n+l.custo_centavos, 0);
  }

  fecharMes(): void {
    if (this.salvandoFormulario() || !this.fechamentoValido()) return;
    this.salvandoFormulario.set(true);
    this.operacaoApi.lavFechar(this.mesLavanderia() + '-01', this.fornecedorFechamento,
      this.vencimentoLavanderia, this.totalFechamento())
      .pipe(finalize(() => this.salvandoFormulario.set(false))).subscribe({
        next: (r) => {
          this.modalFechamento.set(false);
          this.carregarLotes();
          this.notify.ok(`Conta a pagar #${r.idlancamento} gerada.`);
        },
        error: (e) => this.notify.erroMsg(this.mensagemLavanderia(e, 'Não foi possível fechar a competência.')),
      });
  }

  private mensagemLavanderia(e: { status?: number; error?: { mensagem?: string; message?: string } }, padrao: string): string {
    if (e.status === 409 || e.status === 400 || e.status === 422)
      return e.error?.mensagem || e.error?.message || padrao;
    return padrao;
  }

  gravarMov(): void {
    if (
      this.salvandoFormulario() ||
      !this.novaMov.tipo_item.trim() ||
      !Number.isInteger(this.novaMov.quantidade) ||
      this.novaMov.quantidade < 1 ||
      this.novaMov.origem === this.novaMov.destino
    )
      return;
    this.salvandoFormulario.set(true);
    this.operacaoApi
      .enxovalRegistrar(this.novaMov)
      .pipe(finalize(() => this.salvandoFormulario.set(false)))
      .subscribe({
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
