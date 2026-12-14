// Lógica e estado de pagamentos-online — separada da camada de UI (pagamentos-online.component.ts).
// O componente herda os membros; templates e comportamento não mudam.
import { OnInit, inject, signal, Directive, effect } from '@angular/core';
import { PagamentosApi } from '@core/api/pagamentos.api';
import { AuthStore } from '@core/services/auth.store';
import { NotifyService } from '@core/services/notify.service';
import { RealtimeService } from '@core/services/realtime.service';
import { TourService } from '@core/services/tour.service';
import type { ColDef } from 'ag-grid-community';
import {
  AcaoDef,
  AcoesCell,
  StatusChipCell,
} from '@shared/data-grid/grid-cells';
import {
  PagOnlineResumo,
  ReceitaAcomodacao,
  ResumoFinanceiroOnline,
  StatusPagOnline,
} from '@core/models/pagamentos.models';

/** ISO local — toISOString() em UTC vira o dia às 21h no horário de Brasília. */
const isoLocal = (d: Date): string =>
  `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(
    2,
    '0',
  )}`;

// Pagamentos online (Stripe): cartão/Pix recebidos pelo site, com resumo,
// filtros e reembolso restrito à permissão `financeiro`.
@Directive()
export abstract class FinPagamentosOnlineStore implements OnInit {
  private readonly pagamentosApi = inject(PagamentosApi);
  private readonly notify = inject(NotifyService);
  private readonly rt = inject(RealtimeService);
  private readonly tour = inject(TourService);
  readonly auth = inject(AuthStore);

  protected readonly resumo = signal<ResumoFinanceiroOnline | null>(null);
  protected readonly porAcomodacao = signal<ReceitaAcomodacao[]>([]);
  protected readonly lista = signal<PagOnlineResumo[]>([]);
  protected readonly carregando = signal(true);
  protected readonly erroLista = signal(false);
  protected readonly modal = signal<PagOnlineResumo | null>(null);
  protected readonly reembolsando = signal(false);
  protected readonly sincronizando = signal(false);
  protected readonly sincronizandoId = signal<number | null>(null);
  protected valorReembolso: number | null = null;
  protected motivoReembolso = '';
  protected de = '';
  protected ate = '';
  protected status = '';

  // -- AG Grid -----------------------------------------------------------------
  private static readonly TOM: Record<StatusPagOnline, 'ok' | 'aviso' | 'erro' | 'neutro' | 'info'> =
    {
      pendente: 'aviso',
      pago: 'ok',
      expirado: 'neutro',
      falhou: 'erro',
      cancelado: 'neutro',
      reembolso_parcial: 'info',
      reembolsado: 'info',
    };

  protected readonly colunas: ColDef<PagOnlineResumo>[] = [
    { headerName: 'Reserva', field: 'idreserva', width: 105, valueFormatter: (p) => `#${p.value}` },
    { headerName: 'Hóspede', field: 'cliente_nome', flex: 1.4, minWidth: 160 },
    { headerName: 'Acomodação', field: 'acomodacao_nome', flex: 1, minWidth: 130 },
    {
      headerName: 'Tipo',
      field: 'tipo',
      width: 105,
      valueFormatter: (p) => this.rotTipo(p.value),
    },
    {
      headerName: 'Método',
      field: 'metodo',
      width: 95,
      valueFormatter: (p) => (p.value === 'pix' ? 'Pix' : p.value ? 'Cartão' : '—'),
    },
    {
      headerName: 'Valor',
      field: 'valor_centavos',
      width: 115,
      type: 'numericColumn',
      valueFormatter: (p) => this.brl(p.value),
    },
    {
      headerName: 'Status',
      field: 'status',
      width: 135,
      cellRenderer: StatusChipCell,
      cellRendererParams: {
        rotulo: (x: PagOnlineResumo) => this.rotStatus(x.status),
        tom: (x: PagOnlineResumo) => FinPagamentosOnlineStore.TOM[x.status],
        title: (x: PagOnlineResumo) => x.motivo ?? '',
      },
    },
    {
      headerName: 'Data',
      width: 135,
      valueGetter: (p) => p.data?.paid_em || p.data?.criado_em,
      valueFormatter: (p) => {
        const d = new Date(p.value);
        return Number.isNaN(d.getTime()) ? '—' : d.toLocaleString('pt-BR');
      },
    },
    {
      headerName: 'Ações',
      width: 120,
      sortable: false,
      filter: false,
      resizable: false,
      cellRenderer: AcoesCell,
      cellRendererParams: {
        acoes: (x: PagOnlineResumo): AcaoDef<PagOnlineResumo>[] => [
          ...(this.podeSincronizar(x)
            ? [
                {
                  icone: this.sincronizandoId() === x.id ? 'hourglass_top' : 'task_alt',
                  titulo: 'Confirmar pagamento no provedor (Pix/cartão)',
                  classe: 'ok',
                  onClick: (p: PagOnlineResumo) => this.sincronizarUm(p),
                },
              ]
            : []),
          ...(this.podeReembolsar(x)
            ? [
                {
                  icone: 'currency_exchange',
                  titulo: 'Reembolsar pagamento',
                  classe: 'perigo',
                  onClick: (p: PagOnlineResumo) => this.abrirReembolso(p),
                },
              ]
            : []),
        ],
      },
    },
  ];

  protected readonly colAcomod: ColDef<ReceitaAcomodacao>[] = [
    { headerName: 'Acomodação', field: 'nome', flex: 2, minWidth: 160 },
    { headerName: 'Pagamentos', field: 'total_pagos', width: 130, type: 'numericColumn' },
    {
      headerName: 'Recebido',
      field: 'recebido_centavos',
      width: 140,
      type: 'numericColumn',
      valueFormatter: (p) => this.brl(p.value),
    },
  ];

  constructor() {
    // delta de `pagamento` (webhook, sync, conciliação, reembolso) →
    // a lista se atualiza sem refresh manual.
    let ultimo = -1;
    effect(() => {
      const v = this.rt.mudanca('pagamento');
      if (ultimo < 0) {
        ultimo = v;
        return;
      }
      if (v !== ultimo) {
        ultimo = v;
        this.carregar();
      }
    });
  }

  ngOnInit(): void {
    this.aplicarPadrao();
    this.carregar();
  }

  /** Período padrão: últimos 30 dias até hoje. Reaplicado a cada carregar()
      enquanto o usuário não escolher datas — a tela aberta passando a
      meia-noite não pode ficar presa no "ate" de ontem. */
  private periodoCustom = false;
  private aplicarPadrao(): void {
    const hoje = new Date();
    this.ate = isoLocal(hoje);
    this.de = isoLocal(new Date(hoje.getTime() - 30 * 86400000));
  }

  /** Data digitada pelo usuário trava o período — volta ao padrão só em
      uma nova visita à tela. */
  protected mudouPeriodo(): void {
    this.periodoCustom = true;
    this.carregar();
  }

  // sequencial — resposta de um carregar() antigo (delta realtime +
  // clique em filtro) não sobrescreve a leitura mais nova.
  private seq = 0;

  protected carregar(): void {
    if (!this.periodoCustom) this.aplicarPadrao();
    this.carregando.set(true);
    this.erroLista.set(false);
    const seq = ++this.seq;
    // o skeleton cobre resumo + lista — cada um desconta ao terminar.
    let pendentes = 2;
    const concluiu = () => {
      if (seq === this.seq && --pendentes <= 0) this.carregando.set(false);
    };
    this.pagamentosApi.resumoFinanceiroOnline(this.de, this.ate).subscribe({
      next: (r) => {
        if (seq !== this.seq) return;
        this.resumo.set(r);
        concluiu();
      },
      error: () => {
        if (seq !== this.seq) return;
        this.resumo.set(null);
        this.notify.erro('Não foi possível carregar o resumo financeiro.');
        concluiu();
      },
    });
    this.pagamentosApi.receitaPorAcomodacao(this.de, this.ate).subscribe({
      next: (r) => {
        if (seq === this.seq) this.porAcomodacao.set(r);
      },
      error: () => {
        if (seq === this.seq) {
          this.porAcomodacao.set([]);
          this.notify.erro('Não foi possível carregar a receita por acomodação.');
        }
      },
    });
    this.pagamentosApi
      .pagamentosOnline({
        status: this.status || undefined,
        inicio: this.de,
        fim: this.ate,
        per_page: 200,
      })
      .subscribe({
        next: (p) => {
          if (seq !== this.seq) return;
          this.lista.set(p.items);
          concluiu();
        },
        error: () => {
          if (seq !== this.seq) return;
          this.lista.set([]);
          this.erroLista.set(true);
          this.notify.erro('Não foi possível listar os pagamentos.');
          concluiu();
        },
      });
  }

  /** Status consultável no provedor — só o que ainda não liquidou. */
  protected podeSincronizar(p: PagOnlineResumo): boolean {
    return p.status === 'pendente';
  }

  /** Botão do cabeçalho: reconsulta todos os pendentes no Stripe/MP/PagBank. */
  protected sincronizarTudo(): void {
    if (this.sincronizando()) return;
    this.sincronizando.set(true);
    this.pagamentosApi.sincronizarPendentes().subscribe({
      next: (r) => {
        this.sincronizando.set(false);
        this.notify.ok(
          r.atualizados > 0
            ? `${r.atualizados} de ${r.consultados} pendentes atualizados no provedor.`
            : `${r.consultados} pendentes consultados — nenhuma mudança.`,
        );
        this.carregar();
      },
      error: (e) => {
        this.sincronizando.set(false);
        this.notify.erro(e?.error?.erro?.mensagem ?? 'Sincronização indisponível.');
      },
    });
  }

  /** Refresh da linha — confere o status daquele pagamento no provedor. */
  protected sincronizarUm(p: PagOnlineResumo): void {
    if (this.sincronizandoId()) return;
    this.sincronizandoId.set(p.id);
    this.pagamentosApi.sincronizarPagamento(p.id).subscribe({
      next: () => {
        this.sincronizandoId.set(null);
        this.carregar();
      },
      error: (e) => {
        this.sincronizandoId.set(null);
        this.notify.erro(e?.error?.erro?.mensagem ?? 'Falha ao consultar o provedor.');
      },
    });
  }

  protected podeReembolsar(p: PagOnlineResumo): boolean {
    return (
      this.auth.canFinanceiro() &&
      (p.status === 'pago' || p.status === 'reembolso_parcial') &&
      p.reembolsado_centavos < p.valor_centavos
    );
  }

  protected abrirReembolso(p: PagOnlineResumo): void {
    this.valorReembolso = null;
    this.motivoReembolso = '';
    this.modal.set(p);
  }

  protected confirmarReembolso(p: PagOnlineResumo): void {
    if (this.reembolsando()) return;
    this.reembolsando.set(true);
    const centavos =
      this.valorReembolso && this.valorReembolso > 0 ? Math.round(this.valorReembolso * 100) : null;
    this.pagamentosApi.reembolsarPagamento(p.id, centavos, this.motivoReembolso).subscribe({
      next: () => {
        this.reembolsando.set(false);
        this.modal.set(null);
        this.notify.ok('Reembolso solicitado ao Stripe.');
        this.carregar();
      },
      error: (e) => {
        this.reembolsando.set(false);
        this.notify.erro(e?.error?.erro?.mensagem ?? 'Reembolso recusado.');
      },
    });
  }

  protected brl(centavos: number): string {
    return (centavos / 100).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });
  }

  protected rotTipo(t: string): string {
    return t === 'sinal' ? 'Sinal 30%' : t === 'saldo' ? 'Saldo' : 'Integral';
  }

  protected rotStatus(s: StatusPagOnline): string {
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
  }

  iniciarTour(): void {
    this.tour.iniciar([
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
  }
}
