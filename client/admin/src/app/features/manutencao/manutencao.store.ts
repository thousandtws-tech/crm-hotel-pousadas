// Lógica e estado de manutencao — separada da camada de UI (manutencao.component.ts).
// O componente herda os membros; templates e comportamento não mudam.
import { OnInit, inject, signal, Directive } from '@angular/core';
import { finalize } from 'rxjs';
import { OperacaoApi } from '@core/api/operacao.api';
import { NotifyService } from '@core/services/notify.service';
import { TourService } from '@core/services/tour.service';
import {
  ManutOrdem,
  PmocRegistro,
  PrioridadeManut,
  StatusManut,
} from '@core/models/operacao.models';
import type { ColDef } from 'ag-grid-community';
import {
  fmtDataGrid,
  SelectCell,
  StatusChipCell,
  TextoSubCell,
} from '@shared/data-grid/grid-cells';

type Aba = 'ordens' | 'pmoc';

const PRIORIDADES: PrioridadeManut[] = ['baixa', 'media', 'alta', 'urgente'];
const ROTULOS_PRIORIDADE: Record<PrioridadeManut, string> = {
  baixa: 'Baixa',
  media: 'Média',
  alta: 'Alta',
  urgente: 'Urgente',
};
const STATUS: StatusManut[] = [
  'aberta',
  'em_execucao',
  'aguardando_peca',
  'concluida',
  'cancelada',
];

/** Manutenção — ordens de serviço e PMOC (Lei 13.589/2018). */
@Directive()
export abstract class ManutencaoStore implements OnInit {
  private readonly operacaoApi = inject(OperacaoApi);
  private readonly notify = inject(NotifyService);
  private readonly tour = inject(TourService);

  protected readonly aba = signal<Aba>('ordens');
  protected readonly ordens = signal<ManutOrdem[]>([]);
  protected readonly pmoc = signal<PmocRegistro[]>([]);
  protected readonly itensPmoc = signal<string[]>([]);
  protected readonly filtroStatus = signal('');
  protected readonly salvandoFormulario = signal(false);
  protected readonly modalOrdem = signal(false);
  protected readonly modalPmoc = signal(false);
  protected checkPmoc: boolean[] = Array(10).fill(true);
  protected readonly prioridades = PRIORIDADES;
  protected readonly rotulosPrioridade = ROTULOS_PRIORIDADE;
  protected readonly statusLista = STATUS;

  // -- AG Grid -----------------------------------------------------------------
  protected readonly linhaCritica: Record<string, (p: { data?: ManutOrdem }) => boolean> = {
    'dg-critica': (p) => p.data?.prioridade === 'urgente' && p.data?.status !== 'concluida',
  };

  protected readonly colunasOrdens: ColDef<ManutOrdem>[] = [
    { headerName: '#', field: 'id', width: 70, type: 'rightAligned' },
    {
      headerName: 'Local',
      flex: 0.9,
      minWidth: 110,
      valueGetter: (p) => (p.data?.idquarto ? `Quarto ${p.data.idquarto}` : p.data?.local),
    },
    { headerName: 'Título', field: 'titulo', flex: 1.6, minWidth: 170 },
    {
      headerName: 'Prioridade',
      field: 'prioridade',
      width: 115,
      cellRenderer: StatusChipCell,
      cellRendererParams: {
        rotulo: (o: ManutOrdem) => ROTULOS_PRIORIDADE[o.prioridade],
        tom: (o: ManutOrdem) =>
          o.prioridade === 'urgente' ? 'erro' : o.prioridade === 'alta' ? 'aviso' : 'neutro',
      },
    },
    {
      headerName: 'Custo',
      field: 'custo_centavos',
      width: 110,
      type: 'rightAligned',
      valueFormatter: (p) => this.brl(p.data?.custo_centavos ?? 0),
    },
    { headerName: 'Responsável', field: 'responsavel', flex: 0.9, minWidth: 110 },
    {
      headerName: 'Aberta',
      field: 'aberta_em',
      width: 105,
      valueFormatter: (p) => fmtDataGrid(String(p.data?.aberta_em ?? '').slice(0, 10)),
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
        onChange: (o: ManutOrdem, v: string) => this.mudarStatus(o, v as StatusManut),
      },
    },
  ];

  protected readonly colunasPmoc: ColDef<PmocRegistro>[] = [
    {
      headerName: 'Data',
      field: 'referente_a',
      width: 115,
      valueFormatter: (p) => fmtDataGrid(p.data?.referente_a),
    },
    {
      headerName: 'Conformes',
      field: 'conformes',
      width: 110,
      type: 'rightAligned',
      valueFormatter: (p) => `${p.data?.conformes ?? 0}/10`,
    },
    { headerName: 'Responsável técnico', field: 'responsavel_nome', flex: 1.2, minWidth: 160 },
    {
      headerName: 'CREA/ART',
      flex: 1.1,
      minWidth: 150,
      valueGetter: (p) => `${p.data?.responsavel_crea ?? '—'} · ${p.data?.responsavel_art ?? '—'}`,
    },
    {
      headerName: 'Próxima',
      field: 'proxima_data',
      width: 115,
      valueFormatter: (p) => fmtDataGrid(p.data?.proxima_data),
    },
  ];
  protected readonly statusFiltros = [
    { v: '', r: 'Todas' },
    { v: 'aberta', r: 'Abertas' },
    { v: 'em_execucao', r: 'Em execução' },
    { v: 'aguardando_peca', r: 'Aguardando peça' },
  ];
  protected novaOrdem: {
    titulo: string;
    idquarto: number | null;
    local: string;
    prioridade: PrioridadeManut;
    descricao: string;
  } = { titulo: '', idquarto: null, local: '', prioridade: 'media', descricao: '' };
  protected pmocForm = { nome: '', crea: '', art: '', obs: '' };

  // 1 request consolidada — ordens + checklist PMOC juntos.
  ngOnInit(): void {
    this.operacaoApi.painelManutencao(this.filtroStatus() || undefined).subscribe({
      next: (p) => {
        this.ordens.set(p.ordens);
        this.itensPmoc.set(p.pmoc_itens);
      },
      error: () => this.notify.erroMsg('Falha ao carregar ordens.'),
    });
  }

  carregar(): void {
    this.operacaoApi.manutOrdens(this.filtroStatus() || undefined).subscribe({
      next: (o) => this.ordens.set(o),
      error: () => this.notify.erroMsg('Falha ao carregar ordens.'),
    });
  }

  carregarPmoc(): void {
    this.operacaoApi
      .pmocListar()
      .subscribe({ next: (p) => this.pmoc.set(p), error: () => undefined });
  }

  vencimentoPmoc(): { data: string; vencido: boolean } | null {
    const prox = this.pmoc()[0]?.proxima_data;
    if (!prox) return null;
    return { data: prox, vencido: prox < new Date().toISOString().slice(0, 10) };
  }

  mudarStatus(o: ManutOrdem, status: StatusManut): void {
    this.operacaoApi.manutStatus(o.id, status).subscribe({
      next: (salva) => {
        const f = this.filtroStatus();
        this.ordens.update((l) =>
          f && salva.status !== f
            ? l.filter((x) => x.id !== salva.id)
            : l.map((x) => (x.id === salva.id ? salva : x)),
        );
      },
      error: () => this.notify.erroMsg('Falha ao atualizar status.'),
    });
  }

  criarOrdem(): void {
    if (this.salvandoFormulario() || !this.novaOrdem.titulo.trim()) return;
    this.salvandoFormulario.set(true);
    this.operacaoApi
      .manutCriar({
        titulo: this.novaOrdem.titulo,
        idquarto: this.novaOrdem.idquarto || null,
        local: this.novaOrdem.local,
        prioridade: this.novaOrdem.prioridade,
        descricao: this.novaOrdem.descricao,
      })
      .pipe(finalize(() => this.salvandoFormulario.set(false)))
      .subscribe({
        next: (salva) => {
          this.modalOrdem.set(false);
          const f = this.filtroStatus();
          if (!f || salva.status === f) {
            const peso: Record<string, number> = { urgente: 3, alta: 2, media: 1, baixa: 0 };
            this.ordens.update((l) =>
              [...l, salva].sort((a, b) => (peso[b.prioridade] ?? 0) - (peso[a.prioridade] ?? 0)),
            );
          }
          this.notify.ok('OS aberta.');
        },
        error: () => this.notify.erroMsg('Falha ao abrir OS.'),
      });
  }

  registrarPmoc(): void {
    if (this.salvandoFormulario() || !this.pmocForm.nome.trim() || !this.itensPmoc().length) return;
    this.salvandoFormulario.set(true);
    const itens = this.itensPmoc().map((item, i) => ({
      item,
      conforme: this.checkPmoc[i] ?? false,
      obs: '',
    }));
    this.operacaoApi
      .pmocRegistrar({
        itens,
        responsavel_nome: this.pmocForm.nome,
        responsavel_crea: this.pmocForm.crea,
        responsavel_art: this.pmocForm.art,
        observacoes: this.pmocForm.obs,
      })
      .pipe(finalize(() => this.salvandoFormulario.set(false)))
      .subscribe({
        next: (salvo) => {
          this.modalPmoc.set(false);
          this.pmoc.update((l) => [salvo, ...l]);
          this.notify.ok('Inspeção registrada.');
        },
        error: () => this.notify.erroMsg('Falha ao registrar inspeção.'),
      });
  }

  brl(c: number): string {
    return `R$ ${(c / 100).toFixed(2).replace('.', ',')}`;
  }

  iniciarTour(): void {
    this.tour.iniciar([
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
  }
}
