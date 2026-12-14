// Lógica e estado de dashboard — separada da camada de UI (dashboard.component.ts).
import { computed, inject, signal, OnInit, effect, Directive, DestroyRef } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { RelatoriosApi } from '@core/api/relatorios.api';
import type { StatusReserva } from '@core/models/comum.models';
import {
  DashboardResponse,
  PainelFinanceiro,
  PendenciaDia,
  PontoSerie,
  ResumoFinanceiro,
} from '@core/models/relatorios.models';
import { NotifyService } from '@core/services/notify.service';
import { RealtimeService } from '@core/services/realtime.service';
import { TourService } from '@core/services/tour.service';
import { EChartOption } from '@shared/components/echart/echart.component';

type Preset = 'd7' | 'd30' | 'mes' | 'mesAnt';
type Movimento = 'chegadas' | 'saidas';

const PERIODOS: { id: Preset; rotulo: string }[] = [
  { id: 'd7', rotulo: '7 dias' },
  { id: 'd30', rotulo: '30 dias' },
  { id: 'mes', rotulo: 'Este mês' },
  { id: 'mesAnt', rotulo: 'Mês passado' },
];

const BRL = new Intl.NumberFormat('pt-BR', {
  style: 'currency',
  currency: 'BRL',
});
const COMPACTO = new Intl.NumberFormat('pt-BR', {
  style: 'currency',
  currency: 'BRL',
  notation: 'compact',
  maximumFractionDigits: 1,
});

const num = (v: string | null | undefined): number => {
  const n = Number(v);
  return Number.isFinite(n) ? n : 0;
};

function respostaOperacionalValida(d: DashboardResponse | null | undefined): d is DashboardResponse {
  if (!d?.cards) return false;
  const c = d.cards;
  return [c.total_acomodacoes, c.acomodacoes_ocupadas, c.hospedes_atuais, c.checkins_hoje,
      c.checkouts_hoje, c.checkins_pendentes_hoje, c.checkouts_pendentes_hoje]
      .every((n) => Number.isFinite(n)) &&
    Array.isArray(d.ultimas_reservas) && Array.isArray(d.checkins_pendentes) &&
    Array.isArray(d.checkouts_pendentes);
}

function respostaFinanceiraValida(p: PainelFinanceiro | null | undefined): p is PainelFinanceiro {
  if (!p?.resumo) return false;
  const r = p.resumo;
  return [r.recebido, r.previsto, r.recebido_online]
    .every((v) => v != null && String(v).trim() !== '' && Number.isFinite(Number(v))) &&
    [p.serie_recebido, p.serie_reservas, p.serie_por_pagamento, p.serie_por_acomodacao]
      .every(Array.isArray);
}

/** ISO local — toISOString() em UTC poderia virar o dia no fuso brasileiro. */
const isoLocal = (d: Date): string =>
  `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(
    2,
    '0',
  )}`;

function rangeDe(p: Preset): [Date, Date] {
  const fim = new Date();
  const ini = new Date();
  switch (p) {
    case 'd7':
      ini.setDate(ini.getDate() - 6);
      break;
    case 'd30':
      ini.setDate(ini.getDate() - 29);
      break;
    case 'mes':
      ini.setDate(1);
      break;
    case 'mesAnt':
      ini.setMonth(ini.getMonth() - 1, 1);
      fim.setDate(0);
      break;
  }
  return [ini, fim];
}

function barrasDiarias(pontos: PontoSerie[], emReais: boolean): EChartOption {
  return {
    animation: false,
    grid: { left: 8, right: 16, top: 18, bottom: 8, containLabel: true },
    tooltip: {
      trigger: 'axis',
      renderMode: 'richText',
      axisPointer: { type: 'shadow' },
      valueFormatter: (v) => emReais ? BRL.format(Number(v)) : String(v),
    },
    xAxis: {
      type: 'category',
      data: pontos.map((p) => p.rotulo),
      axisLine: { lineStyle: { color: '#d2dfe5' } },
      axisTick: { show: false },
      axisLabel: { hideOverlap: true, color: '#526973', fontSize: 11 },
    },
    yAxis: {
      type: 'value',
      minInterval: emReais ? 0.01 : 1,
      splitNumber: 4,
      axisLabel: {
        color: '#526973',
        fontSize: 11,
        formatter: (v: number) => emReais ? COMPACTO.format(v) : String(v),
      },
      splitLine: { lineStyle: { color: '#e7eef1' } },
    },
    series: [{
      name: emReais ? 'Recebido' : 'Reservas criadas',
      type: 'bar',
      barMaxWidth: 24,
      data: pontos.map((p) => emReais ? num(p.valor) : p.quantidade),
      itemStyle: { color: '#246d80', borderRadius: [4, 4, 0, 0] },
    }],
  };
}

function detalharMovimento(itens: PendenciaDia[], campo: 'entradaprevista' | 'saidaprevista', hoje: string) {
  return itens.map((item) => ({
    ...item,
    atrasada: !!item[campo] && item[campo].slice(0, 10) < hoje,
    data: item[campo],
  }));
}

function barrasDeValores(pontos: PontoSerie[]) {
  const linhas = pontos.map((p) => ({ rotulo: p.rotulo, valor: num(p.valor) }))
    .filter((p) => p.valor !== 0);
  const maximo = Math.max(0, ...linhas.map((p) => Math.abs(p.valor))) || 1;
  return linhas.map((p) => ({ ...p, largura: Math.abs(p.valor) / maximo * 100 }));
}

@Directive()
export abstract class DashboardStore implements OnInit {
  private readonly rt = inject(RealtimeService);
  private readonly relatoriosApi = inject(RelatoriosApi);
  private readonly notify = inject(NotifyService);
  private readonly tour = inject(TourService);
  private readonly destroyRef = inject(DestroyRef);

  // getter (não campo): sessão aberta após a meia-noite mostra o novo dia.
  protected get hoje(): Date {
    return new Date();
  }
  protected readonly carregandoOps = signal(true);
  protected readonly carregandoFin = signal(true);
  protected readonly erroOps = signal(false);
  protected readonly erroFin = signal(false);
  protected readonly finPronto = signal(false);
  private opsDia: string | null = null;
  private finPeriodo: string | null = null;
  protected readonly dados = signal<DashboardResponse | null>(null);
  protected readonly resumo = signal<ResumoFinanceiro | null>(null);
  private readonly serieRecebido = signal<PontoSerie[]>([]);
  private readonly serieReservas = signal<PontoSerie[]>([]);
  private readonly seriePagamento = signal<PontoSerie[]>([]);
  private readonly serieAcomodacao = signal<PontoSerie[]>([]);
  protected readonly periodos = PERIODOS;
  protected readonly preset = signal<Preset>('d30');
  protected readonly ini = signal<Date>(new Date());
  protected readonly fim = signal<Date>(new Date());
  protected readonly expandidos = signal<ReadonlySet<Movimento>>(new Set());

  protected readonly ocupacao = computed(() => {
    const c = this.dados()?.cards;
    if (!c || !c.total_acomodacoes) return 0;
    return Math.round((c.acomodacoes_ocupadas / c.total_acomodacoes) * 100);
  });

  protected readonly totalRecebido = computed(() =>
    this.serieRecebido().reduce((acc, p) => acc + num(p.valor), 0),
  );
  protected readonly diasComRecebimentos = computed(() =>
    this.serieRecebido().filter((p) => num(p.valor) !== 0),
  );
  protected readonly diasComReservas = computed(() =>
    this.serieReservas().filter((p) => p.quantidade > 0),
  );
  protected readonly totalReservas = computed(() =>
    this.serieReservas().reduce((total, p) => total + (p.quantidade ?? 0), 0),
  );
  protected readonly pagamentos = computed(() => barrasDeValores(this.seriePagamento()));
  protected readonly estadias = computed(() => barrasDeValores(this.serieAcomodacao()));

  protected readonly movimentos = computed(() => {
    const d = this.dados();
    if (!d) return [];
    const hoje = isoLocal(this.hoje);
    return [
      {
        id: 'chegadas' as const, rotulo: 'Chegadas', icone: 'login',
        feitas: d.cards.checkins_hoje, pendentes: d.cards.checkins_pendentes_hoje,
        itens: detalharMovimento(d.checkins_pendentes, 'entradaprevista', hoje),
      },
      {
        id: 'saidas' as const, rotulo: 'Saídas', icone: 'logout',
        feitas: d.cards.checkouts_hoje, pendentes: d.cards.checkouts_pendentes_hoje,
        itens: detalharMovimento(d.checkouts_pendentes, 'saidaprevista', hoje),
      },
    ];
  });
  protected readonly atrasos = computed(() =>
    this.movimentos().reduce((total, grupo) => total + grupo.itens.filter((p) => p.atrasada).length, 0),
  );

  constructor() {
    let ultimo = -1;
    effect(() => {
      const v = this.rt.mudanca(
        'reserva',
        'consumo',
        'item_consumido',
        'adicional_consumo',
        'pagamento',
        'acomodacao',
        'bloqueio',
        'governanca_tarefa',
        'manutencao_ordem',
        'caixa_turno',
        'caixa_movimento',
        'lancamento',
        'baixa_lancamento',
        'avaliacao',
      );
      if (ultimo < 0) {
        ultimo = v;
        return;
      }
      if (v !== ultimo) {
        ultimo = v;
        this.carregarOps();
        this.carregarFin();
      }
    });
  }

  ngOnInit(): void {
    this.aplicar('d30');
    this.carregarOps();
  }

  aplicar(p: Preset): void {
    this.preset.set(p);
    const [i, f] = rangeDe(p);
    this.ini.set(i);
    this.fim.set(f);
    this.carregarFin();
  }

  private seqOps = 0;

  carregarOps(): void {
    this.carregandoOps.set(true);
    this.erroOps.set(false);
    const dia = isoLocal(this.hoje);
    if (this.opsDia !== dia) this.dados.set(null);
    const seq = ++this.seqOps;
    this.relatoriosApi.dashboard().pipe(takeUntilDestroyed(this.destroyRef)).subscribe({
      next: (d) => {
        if (seq !== this.seqOps) return;
        this.carregandoOps.set(false);
        if (!respostaOperacionalValida(d)) {
          this.erroOps.set(true);
          return;
        }
        this.opsDia = dia;
        this.dados.set(d);
      },
      error: (e) => {
        if (seq !== this.seqOps) return;
        this.carregandoOps.set(false);
        this.erroOps.set(true);
        if (!this.dados()) this.notify.erro(e);
      },
    });
  }

  // sequencial — dois presets clicados rápido ou rajada realtime: a
  // resposta mais lenta (período errado) não sobrescreve a mais nova.
  private seqFin = 0;

  carregarFin(): void {
    this.carregandoFin.set(true);
    this.erroFin.set(false);
    const seq = ++this.seqFin;
    const i = isoLocal(this.ini());
    const f = isoLocal(this.fim());
    const periodo = `${i}/${f}`;
    if (periodo !== this.finPeriodo) {
      this.finPronto.set(false);
      this.resumo.set(null);
    }
    // 1 request consolidada — o backend resolve as 5 leituras em paralelo.
    this.relatoriosApi.painelFinanceiro(i, f).pipe(takeUntilDestroyed(this.destroyRef)).subscribe({
      next: (p) => {
        if (seq !== this.seqFin) return;
        this.carregandoFin.set(false);
        if (!respostaFinanceiraValida(p)) {
          this.erroFin.set(true);
          return;
        }
        this.finPeriodo = periodo;
        this.resumo.set(p.resumo);
        this.serieRecebido.set(p.serie_recebido);
        this.serieReservas.set(p.serie_reservas);
        this.seriePagamento.set(p.serie_por_pagamento);
        this.serieAcomodacao.set(p.serie_por_acomodacao);
        this.finPronto.set(true);
      },
      error: (e) => {
        if (seq !== this.seqFin) return;
        this.erroFin.set(true);
        this.carregandoFin.set(false);
        if (!this.finPronto()) this.notify.erro(e);
      },
    });
  }

  protected readonly optFluxo = computed(() => barrasDiarias(this.serieRecebido(), true));
  protected readonly optReservas = computed(() => barrasDiarias(this.serieReservas(), false));

  alternarMovimento(id: Movimento): void {
    this.expandidos.update((atual) => {
      const proximo = new Set(atual);
      if (proximo.has(id)) proximo.delete(id);
      else proximo.add(id);
      return proximo;
    });
  }

  /* ================= helpers ================= */

  fmt(v: number): string {
    return BRL.format(v);
  }
  num(v: string | null | undefined): number {
    return num(v);
  }

  /** Status na paleta da pousada (o STATUS_RESERVA global é do legado). */
  private readonly STATUS: Record<StatusReserva, { rotulo: string; bg: string; fg: string }> = {
    p: { rotulo: 'Pendente', bg: '#fff1dd', fg: '#784916' },
    i: { rotulo: 'Hospedado', bg: '#e7f3ed', fg: '#215747' },
    f: { rotulo: 'Finalizado', bg: '#eef2f5', fg: '#40525d' },
    c: { rotulo: 'Cancelada', bg: '#faeded', fg: '#773838' },
  };

  statusRotulo(s: string): string {
    return this.STATUS[s as StatusReserva]?.rotulo ?? s;
  }
  statusCor(s: string): string {
    return this.STATUS[s as StatusReserva]?.bg ?? '#eef2f5';
  }
  statusTexto(s: string): string {
    return this.STATUS[s as StatusReserva]?.fg ?? '#40525d';
  }

  iniciarTour(): void {
    this.tour.iniciar([
      {
        element: '#tour-movimento',
        popover: {
          title: 'Chegadas e saídas',
          description: 'Abra uma reserva pela lista. O aviso de atraso indica uma entrada ou saída prevista para um dia anterior.',
        },
      },
      {
        element: '#tour-ocupacao',
        popover: {
          title: 'Ocupação agora',
          description: 'Veja quantos hóspedes estão na pousada e quantas acomodações estão ocupadas.',
        },
      },
      {
        element: '#tour-slicer',
        popover: {
          title: 'Escolha um período',
          description: 'A data escolhida atualiza os resultados desta seção. A operação da recepção continua mostrando o dia atual.',
        },
      },
      {
        element: '#tour-receita',
        popover: {
          title: 'Recebimentos por dia',
          description: 'Cada barra mostra o dinheiro registrado naquele dia. Passe o mouse para ver o valor exato.',
        },
      },
      {
        element: '#tour-reservas',
        popover: {
          title: 'Últimas reservas',
          description: 'Abra uma reserva pela lista ou selecione Ver todas para consultar o histórico.',
        },
      },
    ]);
  }
}
