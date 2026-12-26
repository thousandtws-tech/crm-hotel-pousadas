import { Component, computed, OnInit, Service, inject, input, signal, effect } from '@angular/core';
import { CurrencyPipe, DatePipe, NgTemplateOutlet } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { firstValueFrom } from 'rxjs';
import { ApiHttp } from '@core/api/api-http';
import { AuthStore } from '@core/services/auth.store';

export interface Config {
  ativo: boolean;
  handle: string;
  pix: boolean;
  unico: boolean;
  parcelas: number;
  horas: number;
  minutos: number;
  conciliar: number;
}
interface Charge {
  ordem: string;
  reserva: number | null;
  comanda: number | null;
  descricao: string;
  status: string;
  url: string | null;
  recibo: string | null;
  metodo: string | null;
  parcelas: number | null;
  centavos: number;
  criada: string;
  vence: string;
  paga: string | null;
  estorno: string | null;
  estornada: string | null;
}
export interface ComprovantesInfinitepay {
  total: number;
  pagos: number;
  estornados: number;
  itens: (Omit<Charge, 'url' | 'criada' | 'vence' | 'estorno'> & {
    hospede: string | null;
    transacao: string | null;
  })[];
}
interface Panel {
  cobrancas: Charge[];
  alertas: { ordem: string; motivo: string; data: string }[];
}

@Service()
export class InfiniteApi extends ApiHttp {
  options() {
    return this.get<{ ativo: boolean }>('/publico/infinitepay');
  }
  config() {
    return this.get<{ config: Config; chave: boolean; cofre: boolean }>('/infinitepay/config');
  }
  save(c: Config & { api_key?: string }) {
    return this.put('/infinitepay/config', c);
  }
  test(c: Config & { api_key?: string }) {
    return this.post<{ ok: boolean }>('/infinitepay/testar', c);
  }
  comprovantes(filtro: Record<string, string | number>) {
    return this.get<ComprovantesInfinitepay>('/infinitepay/comprovantes', filtro);
  }
  list() {
    return this.get<Panel>('/infinitepay');
  }
  link(tipo: string, id: number) {
    return this.post<{ url: string }>('/infinitepay/link', { [tipo]: id });
  }
  refund(ordem: string, protocolo: string) {
    return this.post('/infinitepay/estorno', { ordem, protocolo });
  }
}

@Component({
  selector: 'app-infinitepay',
  imports: [CurrencyPipe, DatePipe, NgTemplateOutlet, FormsModule],
  styles: [
    `
      :host {
        display: block;
        min-width: 0;
      }
      details,
      article {
        background: var(--surface, #fff);
        border: 1px solid #ccdadd;
        border-radius: 12px;
        padding: 1rem;
        margin: 0.8rem 0;
      }
      summary,
      button {
        cursor: pointer;
        font-weight: 600;
      }
      button,
      a {
        display: inline-block;
        padding: 0.55rem 0.75rem;
        color: #075e59;
        text-decoration: underline;
      }
      label {
        display: grid;
        gap: 0.3rem;
      }
      input:not([type='checkbox']),
      select {
        border: 1px solid #a9bfc1;
        padding: 0.55rem;
        border-radius: 6px;
        width: 100%;
        min-width: 0;
      }
      .filtros {
        display: flex;
        flex-wrap: wrap;
        gap: 6px;
        margin: 12px 0;
      }
      .filtros button {
        border: 1px solid #cedde4;
        border-radius: 8px;
        text-decoration: none;
        font-size: 0.9rem;
      }
      .filtros button[aria-pressed='true'] {
        background: #12627b;
        color: white;
      }
      article {
        overflow-wrap: anywhere;
      }
      .grid {
        display: grid;
        grid-template-columns: repeat(auto-fit, minmax(min(210px, 100%), 1fr));
        gap: 1rem;
        margin: 1rem 0;
      }
      p,
      small {
        display: block;
        overflow-wrap: anywhere;
        margin: 0.4rem 0;
        line-height: 1.5;
      }
    `,
  ],
  template: ` @if (painel() && permitido()) {
      @if (expandido()) {
        <ng-container *ngTemplateOutlet="cobrancas" />
      } @else {
        <details [open]="abrirPorLink" (toggle)="abrir($event)">
          <summary>Cobranças InfinitePay</summary>
          <ng-container *ngTemplateOutlet="cobrancas" />
        </details>
      }
      <ng-template #cobrancas>
        @if (checkout() ?? ativo()) {
          <div class="grid">
            <label
              >Origem<select [(ngModel)]="tipo">
                <option value="reserva">Reserva</option>
                <option value="comanda">Comanda</option>
              </select></label
            >
            <label>Número<input type="number" min="1" [(ngModel)]="numero" /></label>
          </div>
          <button type="button" [disabled]="!numero || ocupado()" (click)="gerar(tipo, numero)">
            Gerar link InfinitePay
          </button>
        }
        <button type="button" (click)="atualizar()">Atualizar cobranças</button>
        @for (a of dados()?.alertas; track $index) {
          <p role="alert">{{ a.data | date: 'short' }} · {{ a.ordem }} · {{ a.motivo }}</p>
        }
        <div class="filtros" role="group" aria-label="Filtrar cobranças">
          @for (f of filtros(); track f.id) {
            <button
              type="button"
              [attr.aria-pressed]="filtro() === f.id"
              (click)="filtro.set(f.id)"
            >
              {{ f.nome }} ({{ f.total }})
            </button>
          }
        </div>
        @for (x of filtradas(); track x.ordem) {
          <article>
            <strong
              >{{ x.descricao }} · {{ x.centavos / 100 | currency: 'BRL' }} · {{ x.status }}</strong
            >
            <small
              >{{ x.ordem }} · Criada {{ x.criada | date: 'short' }} · Vencimento
              {{ x.vence | date: 'short' }}</small
            >
            @if (x.paga) {
              <p>
                {{ x.metodo === 'pix' ? 'Pix' : 'Cartão' }} · {{ x.parcelas }}x ·
                {{ x.paga | date: 'short' }}
              </p>
            }
            @if (x.recibo) {
              <a [href]="x.recibo" target="_blank" rel="noopener noreferrer">Comprovante</a>
            }
            @if (x.url && x.status === 'aguardando' && vigente(x)) {
              <a
                [href]="'https://wa.me/?text=' + encode(x.url)"
                target="_blank"
                rel="noopener noreferrer"
                >Abrir WhatsApp</a
              >
              <button type="button" (click)="copiar(x.url)">Copiar link</button>
            }
            @if (x.status === 'paga' && auth.canFinanceiro()) {
              <p>
                Faça o estorno no app da InfinitePay. Registre aqui somente após confirmar a
                devolução integral para lançar a saída no financeiro.
              </p>
              <button type="button" (click)="estorno(x)">Registrar estorno manual</button>
            }
            @if (x.estorno) {
              <small>{{ x.estorno }} · {{ x.estornada | date: 'short' }}</small>
            }
          </article>
        } @empty {
          @if (dados()) {
            <p>Nenhuma cobrança para exibir.</p>
          }
        }
      </ng-template>
    } @else if (ativo() && permitido()) {
      <button
        type="button"
        [disabled]="ocupado()"
        (click)="gerar(reserva() ? 'reserva' : 'comanda', reserva() || comanda())"
      >
        Gerar link InfinitePay
      </button>
    }
    @if (link(); as url) {
      <input aria-label="Link InfinitePay" readonly [value]="url" />
      <button type="button" (click)="copiar(url)">Copiar link</button>
      <a [href]="'https://wa.me/?text=' + encode(url)" target="_blank" rel="noopener noreferrer"
        >Abrir WhatsApp</a
      >
    }
    <span role="status">{{ aviso() }}</span>`,
})
export class InfinitepayComponent implements OnInit {
  readonly abrirPorLink = globalThis.location?.hash === '#infinitepay';
  readonly checkout = input<boolean>();
  readonly expandido = input(false);
  readonly painel = input(false);
  readonly reserva = input<number>();
  readonly comanda = input<number>();
  readonly auth = inject(AuthStore);
  private readonly api = inject(InfiniteApi);
  readonly ativo = signal(false);
  readonly dados = signal<Panel | null>(null);
  readonly aberto = signal(false);
  readonly filtro = signal('todas');
  private readonly grupos = computed(() => {
    const todas = this.dados()?.cobrancas ?? [];
    return [
      { id: 'todas', nome: 'Todas', itens: todas },
      {
        id: 'pendentes',
        nome: 'Pendentes',
        itens: todas.filter((x) => ['criada', 'aguardando'].includes(x.status)),
      },
      { id: 'pagas', nome: 'Pagas', itens: todas.filter((x) => x.status === 'paga') },
      {
        id: 'estornadas',
        nome: 'Estornadas',
        itens: todas.filter((x) => x.status === 'estornada'),
      },
    ];
  });
  readonly filtros = computed(() =>
    this.grupos().map((g) => ({ id: g.id, nome: g.nome, total: g.itens.length })),
  );
  readonly filtradas = computed(
    () => this.grupos().find((g) => g.id === this.filtro())?.itens ?? [],
  );
  vigente(x: Charge) {
    return Date.parse(x.vence) > Date.now();
  }
  readonly link = signal('');
  readonly aviso = signal('');
  readonly ocupado = signal(false);
  readonly encode = encodeURIComponent;
  tipo = 'reserva';
  numero = 0;
  permitido() {
    return (
      this.auth.canFinanceiro() || this.auth.user()?.nivel === 2 || this.auth.user()?.nivel === 3
    );
  }
  private consulta?: import('rxjs').Subscription;
  constructor() {
    effect((cleanup) => {
      if (!this.painel() || !this.permitido() || !(this.expandido() || this.aberto())) return;
      const timer = setInterval(() => {
        if (!document.hidden && this.consulta?.closed) this.atualizar();
      }, 30000);
      cleanup(() => {
        clearInterval(timer);
        this.consulta?.unsubscribe();
      });
    });
    effect(() => {
      this.reserva();
      this.comanda();
      this.link.set('');
      this.aviso.set('');
    });
  }
  ngOnInit() {
    if (this.permitido() && this.painel() && this.expandido()) this.atualizar();
    if (this.permitido() && this.checkout() === undefined)
      this.api
        .options()
        .subscribe({ next: (r) => this.ativo.set(r.ativo), error: () => this.ativo.set(false) });
  }
  abrir(event: Event) {
    this.aberto.set((event.target as HTMLDetailsElement).open);
    if (!this.aberto()) return;
    this.atualizar();
  }
  atualizar() {
    this.consulta?.unsubscribe();
    this.consulta = this.api.list().subscribe({
      next: (r) => {
        this.dados.set(r);
        const atual = r.cobrancas.find((x) => x.url && x.url === this.link());
        if (atual && (atual.status !== 'aguardando' || !this.vigente(atual))) {
          this.link.set('');
          this.aviso.set('Situação da cobrança: ' + atual.status);
        }
      },
      error: () => this.aviso.set('Não foi possível consultar as cobranças.'),
    });
  }
  async gerar(tipo: string, id?: number) {
    if (!id || this.ocupado()) return;
    this.link.set('');
    this.ocupado.set(true);
    try {
      const result = await firstValueFrom(this.api.link(tipo, id));
      if (!this.painel() && id !== (this.reserva() || this.comanda())) return;
      this.link.set(result.url);
      this.aviso.set('Link disponível. Nenhuma mensagem enviada.');
      if (this.painel()) this.atualizar();
    } catch {
      this.aviso.set('Não foi possível gerar o link. Verifique o saldo e as cobranças abertas.');
    } finally {
      this.ocupado.set(false);
    }
  }
  async copiar(url: string) {
    try {
      await navigator.clipboard.writeText(url);
      this.aviso.set('Link copiado.');
    } catch {
      this.link.set(url);
      this.aviso.set('Selecione e copie o endereço.');
    }
  }
  async estorno(x: Charge) {
    const protocolo = window.prompt(
      'Informe o protocolo do estorno integral já concluído no app. Esta ação lança a saída no financeiro, sem devolver dinheiro pelo app.',
    );
    if (!protocolo) return;
    try {
      await firstValueFrom(this.api.refund(x.ordem, protocolo));
      this.atualizar();
    } catch {
      this.aviso.set('Não foi possível registrar o estorno.');
    }
  }
}
