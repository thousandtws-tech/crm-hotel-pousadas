import { Component, OnInit, Service, inject, input, signal, effect } from '@angular/core';
import { CurrencyPipe, DatePipe } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { firstValueFrom } from 'rxjs';
import { ApiHttp } from '@core/api/api-http';
import { AuthStore } from '@core/services/auth.store';

interface Config {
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
    return this.get<{ config: Config; chave: boolean }>('/infinitepay/config');
  }
  save(c: Config) {
    return this.put('/infinitepay/config', c);
  }
  test(c: Config) {
    return this.post<{ ok: boolean }>('/infinitepay/testar', c);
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
  imports: [CurrencyPipe, DatePipe, FormsModule],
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
      <details [open]="abrirPorLink" (toggle)="abrir($event)">
        <summary>InfinitePay · Cobranças e configuração</summary>
        @if (config(); as c) {
          <h3>Checkout Integrado</h3>
          <p>
            Use a chave da conta da pousada, nunca a do desenvolvedor. Configure INFINITEPAY_API_KEY
            no servidor. O painel não recebe a chave.
          </p>
          <p>Chave com formato válido: {{ chave() ? 'sim' : 'não' }}</p>
          <div class="grid">
            <label>InfiniteTag sem $ <input [(ngModel)]="c.handle" maxlength="80" /></label>
            <label
              >Parcelas com taxas da pousada
              <input type="number" min="0" max="12" [(ngModel)]="c.parcelas"
            /></label>
            <label
              >Validade do link avulso (horas)
              <input type="number" min="1" max="8760" [(ngModel)]="c.horas"
            /></label>
            <label
              >Prazo da reserva (minutos)
              <input type="number" min="5" max="1440" [(ngModel)]="c.minutos"
            /></label>
            <label
              >Reconsulta (minutos) <input type="number" min="1" max="60" [(ngModel)]="c.conciliar"
            /></label>
            <label
              ><span><input type="checkbox" [(ngModel)]="c.pix" /> Aceitar Pix</span></label
            >
            <label
              ><span><input type="checkbox" [(ngModel)]="c.unico" /> Pagamento único</span></label
            >
            <label
              ><span
                ><input type="checkbox" [(ngModel)]="c.ativo" /> Ativar checkout real</span
              ></label
            >
          </div>
          <button type="button" (click)="salvar(c, true)">Testar configuração</button>
          <button type="button" (click)="salvar(c, false)">Salvar configuração</button>
          <small
            >O teste verifica apenas o formato e as URLs, sem gerar cobrança. Valores maiores por
            taxas exigem conferência manual.</small
          >
        }
        @if (ativo()) {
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
        @for (x of dados()?.cobrancas; track x.ordem) {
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
            @if (x.url && x.status === 'aguardando') {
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
          <p>Nenhuma cobrança para exibir.</p>
        }
      </details>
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
  readonly painel = input(false);
  readonly reserva = input<number>();
  readonly comanda = input<number>();
  readonly auth = inject(AuthStore);
  private readonly api = inject(InfiniteApi);
  readonly ativo = signal(false);
  readonly config = signal<Config | null>(null);
  readonly chave = signal(false);
  readonly dados = signal<Panel | null>(null);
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
  constructor() {
    effect(() => {
      this.reserva();
      this.comanda();
      this.link.set('');
      this.aviso.set('');
    });
  }
  ngOnInit() {
    if (this.permitido())
      this.api
        .options()
        .subscribe({ next: (r) => this.ativo.set(r.ativo), error: () => this.ativo.set(false) });
  }
  abrir(event: Event) {
    if (!(event.target as HTMLDetailsElement).open) return;
    if (this.auth.isAdmin())
      this.api.config().subscribe({
        next: (r) => {
          this.config.set(r.config);
          this.chave.set(r.chave);
        },
        error: () => this.aviso.set('Configuração indisponível.'),
      });
    this.atualizar();
  }
  atualizar() {
    this.api
      .list()
      .subscribe({
        next: (r) => this.dados.set(r),
        error: () => this.aviso.set('Não foi possível consultar as cobranças.'),
      });
  }
  async salvar(c: Config, test: boolean) {
    try {
      if (test) {
        const r = await firstValueFrom(this.api.test(c));
        this.aviso.set(
          r.ok
            ? 'Formato válido. Nenhuma cobrança criada.'
            : 'Revise a InfiniteTag, a chave, os prazos e as URLs HTTPS.',
        );
        return;
      }
      await firstValueFrom(this.api.save(c));
      this.ativo.set(c.ativo);
      this.aviso.set('Configuração salva.');
    } catch {
      this.aviso.set('Revise a configuração. Não foi possível salvar ou validar.');
    }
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
