// Lógica e estado de inteligencia — separada da camada de UI (inteligencia.component.ts).
// O componente herda os membros; templates e comportamento não mudam.
import { OnInit, effect, inject, signal, Directive } from '@angular/core';
import { InteligenciaApi } from '@core/api/inteligencia.api';
import { NotifyService } from '@core/services/notify.service';
import { RealtimeService } from '@core/services/realtime.service';
import { TourService } from '@core/services/tour.service';
import {
  IaEscalaDia,
  IaEstoquePrev,
  IaMesHistorico,
  IaPerfil,
  IaResumo,
  IaRisco,
  IaRiscoQuarto,
  IaUpsell,
} from '@core/models/inteligencia.models';

type Aba = 'visao' | 'riscos' | 'hospedes' | 'operacao';

const CLASSE_ROTULO: Record<string, string> = {
  vip: 'VIP',
  ativo: 'Ativo',
  em_risco: 'Em risco',
  churn: 'Churn',
  novo: 'Novo',
};

/** Inteligência preditiva — BI, risco de no-show, perfis, pace e otimização. */
@Directive()
export abstract class InteligenciaStore implements OnInit {
  private readonly inteligenciaApi = inject(InteligenciaApi);
  private readonly notify = inject(NotifyService);
  private readonly tour = inject(TourService);
  private readonly rt = inject(RealtimeService);

  readonly aba = signal<Aba>('visao');
  readonly resumo = signal<IaResumo | null>(null);
  readonly historico = signal<IaMesHistorico[]>([]);
  readonly riscos = signal<IaRisco[]>([]);
  readonly riscoQuartos = signal<IaRiscoQuarto[]>([]);
  readonly perfis = signal<IaPerfil[]>([]);
  readonly upsells = signal<IaUpsell[]>([]);
  readonly escala = signal<IaEscalaDia[]>([]);
  readonly estoque = signal<IaEstoquePrev[]>([]);

  readonly classeRotulo = CLASSE_ROTULO;
  readonly classesOrdenadas = ['vip', 'ativo', 'em_risco', 'churn', 'novo'];
  private carregadas = new Set<Aba>();

  constructor() {
    // deltas das fontes do BI → recarrega a aba ativa
    let ultimo = -1;
    effect(() => {
      const v = this.rt.mudanca(
        'reserva',
        'consumo',
        'pagamento',
        'lancamento',
        'avaliacao',
        'cliente',
        'manutencao_ordem',
        'governanca_tarefa',
        'funcionario_jornada',
        'escala_turno',
        'estoque',
        'movimento_estoque',
      );
      if (ultimo < 0) {
        ultimo = v;
        return;
      }
      if (v !== ultimo) {
        ultimo = v;
        const a = this.aba();
        this.carregadas.delete(a);
        if (a === 'visao') this.carregarVisao();
        else this.trocar(a);
      }
    });
  }

  ngOnInit() {
    this.carregarVisao();
    this.carregadas.add('visao');
  }

  private carregarVisao() {
    this.inteligenciaApi.iaResumo().subscribe({
      next: (r) => this.resumo.set(r),
      error: (e) => this.notify.erro(e),
    });
    this.inteligenciaApi.iaHistorico().subscribe({
      next: (h) => this.historico.set(h),
      error: () => {},
    });
  }

  trocar(aba: Aba) {
    this.aba.set(aba);
    if (this.carregadas.has(aba)) return;
    this.carregadas.add(aba);
    if (aba === 'riscos') {
      this.inteligenciaApi
        .iaRiscos()
        .subscribe({ next: (r) => this.riscos.set(r), error: (e) => this.notify.erro(e) });
      this.inteligenciaApi
        .iaManutencao()
        .subscribe({ next: (r) => this.riscoQuartos.set(r), error: (e) => this.notify.erro(e) });
    } else if (aba === 'hospedes') {
      this.inteligenciaApi
        .iaPerfis()
        .subscribe({ next: (p) => this.perfis.set(p), error: (e) => this.notify.erro(e) });
      this.inteligenciaApi
        .iaUpsell()
        .subscribe({ next: (u) => this.upsells.set(u), error: (e) => this.notify.erro(e) });
    } else if (aba === 'operacao') {
      this.inteligenciaApi
        .iaEscala()
        .subscribe({ next: (e) => this.escala.set(e), error: (e2) => this.notify.erro(e2) });
      this.inteligenciaApi
        .iaEstoque()
        .subscribe({ next: (e) => this.estoque.set(e), error: (e2) => this.notify.erro(e2) });
    }
  }

  pct(ocupados: number, total: number) {
    return total > 0 ? Math.round((ocupados / total) * 100) : 0;
  }

  somaReceita(r: IaResumo) {
    return r.receita_4sem.reduce((a, s) => a + Number(s.receita), 0);
  }

  iniciarTour(): void {
    this.tour.iniciar([
      {
        popover: {
          title: 'Inteligência do negócio',
          description:
            'Análise preditiva <b>calculada no servidor</b> — sem custo de IA. ' +
            'Os números reagem em tempo real a reservas, consumo e operação.',
        },
      },
      {
        element: '#tour-abas',
        popover: {
          title: 'Quatro lentes',
          description:
            '<b>Visão & BI</b> — pace e receita prevista · <b>Riscos</b> — ' +
            'no-show e problemas antes de estourarem · <b>Hóspedes</b> — VIPs, ' +
            'churn e chances de upsell · <b>Operação</b> — escala e estoque ' +
            'previstos.',
          side: 'bottom',
        },
      },
      {
        element: '#tour-cards',
        popover: {
          title: 'Indicadores-chave',
          description:
            'Ocupação média, receita das próximas 4 semanas, fluxo de caixa ' +
            'previsto e <b>pace vs. ano anterior</b> — o cartão de risco acende ' +
            'quando há reserva com chance alta de no-show.',
          side: 'top',
        },
      },
    ]);
  }
}
