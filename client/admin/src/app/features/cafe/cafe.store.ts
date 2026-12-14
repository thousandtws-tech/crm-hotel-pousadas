// Lógica e estado de cafe — separada da camada de UI (cafe.component.ts).
// O componente herda os membros; templates e comportamento não mudam.
import { DestroyRef, OnInit, computed, effect, inject, signal, Directive, untracked } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { CafeApi } from '@core/api/cafe.api';
import { RealtimeService } from '../../core/services/realtime.service';
import { NotifyService } from '../../core/services/notify.service';
import { TourService } from '../../core/services/tour.service';
import { CafeQuadroItem } from '@core/models/cafe.models';

type FiltroPresenca = 'todas' | 'aguardando' | 'presentes';

@Directive()
export abstract class CafeStore implements OnInit {
  protected readonly rt = inject(RealtimeService);
  private readonly cafeApi = inject(CafeApi);
  private readonly notify = inject(NotifyService);
  private readonly tour = inject(TourService);
  private readonly destroyRef = inject(DestroyRef);
  private seqQuadro = 0;

  readonly quadro = signal<CafeQuadroItem[]>([]);
  readonly carregando = signal(true);
  readonly dia = signal(this.isoHoje());
  readonly qtd = signal(1);
  readonly ocupando = signal(false);
  readonly erroPresenca = signal<string | null>(null);
  readonly busca = signal('');
  readonly filtro = signal<FiltroPresenca>('todas');

  readonly filtros: { v: FiltroPresenca; rotulo: string }[] = [
    { v: 'todas', rotulo: 'Todas' },
    { v: 'aguardando', rotulo: 'Aguardando' },
    { v: 'presentes', rotulo: 'Presentes' },
  ];

  readonly presentes = computed(() => this.quadro().filter((r) => r.presenca_id !== null).length);
  readonly aguardando = computed(() => this.quadro().filter((r) => r.presenca_id === null).length);
  readonly pessoasServidas = computed(() =>
    this.quadro().reduce((s, r) => s + (r.presenca_quantidade ?? 0), 0),
  );

  readonly quadroFiltrado = computed(() => {
    const q = this.busca().trim().toLowerCase();
    const f = this.filtro();
    return this.quadro().filter((r) => {
      if (f === 'aguardando' && r.presenca_id !== null) return false;
      if (f === 'presentes' && r.presenca_id === null) return false;
      if (!q) return true;
      return (
        r.cliente_nome.toLowerCase().includes(q) ||
        (r.quarto_numero ?? '').toLowerCase().includes(q) ||
        r.acomodacao_nome.toLowerCase().includes(q)
      );
    });
  });

  contagemFiltro(f: FiltroPresenca): number {
    if (f === 'todas') return this.quadro().length;
    return f === 'aguardando' ? this.aguardando() : this.presentes();
  }

  constructor() {
    // realtime — qualquer presença (outra recepção/tablet) reflete aqui
    let anterior = -1;
    effect(() => {
      const atual = this.rt.mudanca('cafe_presenca', 'reserva');
      if (anterior >= 0 && atual !== anterior) untracked(() => this.carregar(false));
      anterior = atual;
    });
  }

  ngOnInit(): void {
    this.carregar(true);
  }

  carregar(spinner: boolean): void {
    if (spinner) this.carregando.set(true);
    const seq = ++this.seqQuadro;
    this.cafeApi.quadroCafe(this.dia()).pipe(takeUntilDestroyed(this.destroyRef)).subscribe({
      next: (q) => {
        if (seq !== this.seqQuadro) return;
        this.quadro.set(q);
        this.carregando.set(false);
      },
      error: () => {
        if (seq !== this.seqQuadro) return;
        this.carregando.set(false);
        this.notify.erro('Não foi possível carregar o quadro do café.');
      },
    });
  }

  passo(d: number, r: CafeQuadroItem): void {
    this.qtd.update((q) => Math.min(r.quantidade_hospedes, Math.max(1, q + d)));
  }

  protected confirmar(r: CafeQuadroItem, data: string, concluir: () => void): void {
    const quantidade = this.qtd();
    if (this.ocupando() || !Number.isInteger(quantidade) || quantidade < 1 || quantidade > r.quantidade_hospedes) return;
    this.erroPresenca.set(null);
    this.ocupando.set(true);
    this.cafeApi.registrarPresenca(r.idreserva, quantidade, data)
      .pipe(takeUntilDestroyed(this.destroyRef)).subscribe({
        next: () => {
          this.ocupando.set(false);
          concluir();
          this.carregar(false);
        },
        error: (e: { error?: { erro?: { mensagem?: string } | string } }) => {
          this.ocupando.set(false);
          const m = e?.error?.erro;
          this.erroPresenca.set(typeof m === 'string' ? m : (m?.mensagem ?? 'Não foi possível registrar a presença.'));
        },
      });
  }

  protected desmarcar(r: CafeQuadroItem, concluir: () => void): void {
    if (this.ocupando() || r.presenca_id === null) return;
    this.erroPresenca.set(null);
    this.ocupando.set(true);
    this.cafeApi.removerPresenca(r.presenca_id).pipe(takeUntilDestroyed(this.destroyRef)).subscribe({
      next: () => {
        this.ocupando.set(false);
        concluir();
        this.carregar(false);
      },
      error: () => {
        this.ocupando.set(false);
        this.erroPresenca.set('Não foi possível desfazer a presença. Tente novamente.');
      },
    });
  }

  mudarDia(d: number): void {
    const dt = new Date(this.dia() + 'T12:00:00');
    dt.setDate(dt.getDate() + d);
    this.dia.set(dt.toISOString().slice(0, 10));
    this.carregar(true);
  }

  definirDia(v: string): void {
    if (v && v !== this.dia()) {
      this.dia.set(v);
      this.carregar(true);
    }
  }

  hoje(): void {
    this.dia.set(this.isoHoje());
    this.carregar(true);
  }

  ehHoje(): boolean {
    return this.dia() === this.isoHoje();
  }

  diaFormatado(): string {
    return new Date(this.dia() + 'T12:00:00').toLocaleDateString('pt-BR', {
      day: '2-digit',
      month: '2-digit',
      year: 'numeric',
    });
  }

  hora(iso: string): string {
    return new Date(iso).toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' });
  }

  private isoHoje(): string {
    const d = new Date();
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
  }

  iniciarTour(): void {
    this.tour.iniciar([
      {
        popover: {
          title: 'Café da Manhã',
          description:
            'O quadro de presença do café — feito para o tablet do salão: ' +
            'achar a reserva e registrar presença em segundos.',
        },
      },
      {
        element: '#tour-dia',
        popover: {
          title: 'Navegue pelos dias',
          description:
            'Veja o quadro de hoje ou volte dias anteriores para conferir ' +
            'presenças passadas.',
          side: 'bottom',
        },
      },
      {
        element: '#tour-stats',
        popover: {
          title: 'Cobertura em tempo real',
          description:
            'Reservas na casa, quantas já <b>passaram pelo café</b> e total de ' +
            'pessoas servidas — atualiza sozinho quando outro tablet registra.',
          side: 'bottom',
        },
      },
      {
        element: '#tour-quadro',
        popover: {
          title: 'Marcar presença',
          description:
            'Busque por nome ou quarto e marque a presença informando ' +
            '<b>quantas pessoas</b> vieram — a cozinha acompanha a demanda ' +
            'ao vivo.',
          side: 'top',
        },
      },
    ]);
  }
}
