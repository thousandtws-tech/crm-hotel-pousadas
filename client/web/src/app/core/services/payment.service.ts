import { HttpClient, HttpParams } from '@angular/common/http';
import { Injectable, inject, signal } from '@angular/core';
import { firstValueFrom } from 'rxjs';
import { API_URL } from '../config/api-url';

export type TipoPagamento = 'integral' | 'sinal' | 'saldo';
export type StatusPagamento =
  | 'pendente' | 'pago' | 'expirado' | 'falhou' | 'cancelado'
  | 'reembolso_parcial' | 'reembolsado';

export interface CheckoutOutput {
  checkout_url: string;
  valor_centavos: number;
  expira_em: string;
  idpagamento: number;
}

export interface PixDireto {
  chave: string;
  beneficiario: string;
  valor_centavos: number;
  copia_cola: string;
  qr_svg: string;
}

export interface PagamentoResumo {
  tipo: TipoPagamento;
  status: StatusPagamento;
  valor_centavos: number;
  metodo: string | null;
}

export interface StatusReserva {
  pagamento?: 'recepcao' | 'pix' | 'infinitepay' | null;
  prazo_expirado?: boolean;
  pagamento_confirmado?: boolean;
  status_reserva: 'p' | 'i' | 'c' | 'f';
  confirmada: boolean;
  hospede: string;
  acomodacao: string;
  entrada: string;
  saida: string;
  valor_total_centavos: number;
  pago_centavos: number;
  sinal_percentual: number;
  expira_em: string | null;
  pagamentos: PagamentoResumo[];
}

@Injectable({ providedIn: 'root' })
export class PaymentService {
  private readonly http = inject(HttpClient);
  private readonly apiUrl = inject(API_URL);
  private readonly api = `${this.apiUrl}/publico/pagamentos`;

  /**
   * Checkout online liberado somente quando o gateway está em produção
   * (`GET /publico/pagamentos/config`). `null` = ainda não resolvido.
   * Fail-closed: qualquer falha expõe o caminho "pagar na recepção" —
   * nunca um checkout Stripe de teste.
   */
  private readonly onlineState = signal<boolean | null>(null);
  public readonly online = this.onlineState.asReadonly();
  private readonly pixState = signal<boolean | null>(null);
  public readonly pixDisponivel = this.pixState.asReadonly();
  private readonly recepcaoGaranteState = signal(false);
  public readonly recepcaoGaranteReserva = this.recepcaoGaranteState.asReadonly();

  /** Aviso de "pagamento na recepção" — editável/desativável nas
   *  configurações da pousada. Chega no mesmo response do config. */
  private readonly recepcaoState = signal<{ ativo: boolean; msg: string | null } | null>(null);
  public readonly recepcao = this.recepcaoState.asReadonly();

  readonly infinite = signal<{ativo:boolean; pix:boolean; minutos:number} | null>(null);
  carregarInfinite(): void {
    this.http.get<{ativo:boolean; pix:boolean; minutos:number}>(this.apiUrl + '/publico/infinitepay')
      .subscribe({next: c => this.infinite.set(c), error: () => this.infinite.set(null)});
  }
  async pagarInfinite(token: string, recepcao = false): Promise<void> {
    const r = await firstValueFrom(this.http.post<{url?:string; ordem?:string; recepcao?:boolean}>(
      this.apiUrl + '/publico/infinitepay/link', {token, recepcao}));
    if (r.recepcao) { location.assign('/portal#' + token); return; }
    if (!r.url) throw new Error('Link indisponível');
    const destino = new URL(r.url);
    if (destino.protocol !== 'https:' || !(destino.hostname === 'infinitepay.io' || destino.hostname.endsWith('.infinitepay.io'))) {
      throw new Error('Destino de checkout inválido');
    }
    if (r.ordem) {
      try { sessionStorage.setItem('ip:' + r.ordem, token); }
      catch { /* O webhook continua válido quando o navegador bloqueia armazenamento. */ }
    }
    location.assign(r.url);
  }
  public constructor() {
    this.http
      .get<{
        pagamento_online: boolean;
        pix_disponivel?: boolean;
        recepcao_garante_reserva?: boolean;
        pagamento_recepcao_ativo?: boolean;
        pagamento_recepcao_msg?: string | null;
      }>(`${this.api}/config`)
      .subscribe({
        next: (c) => {
          this.onlineState.set(Boolean(c?.pagamento_online));
          this.pixState.set(c?.pix_disponivel === true);
          this.recepcaoGaranteState.set(c?.recepcao_garante_reserva === true);
          this.recepcaoState.set({
            ativo: c?.pagamento_recepcao_ativo !== false,
            msg: c?.pagamento_recepcao_msg ?? null,
          });
        },
        error: () => {
          this.onlineState.set(false);
          this.pixState.set(false);
          this.recepcaoState.set({ ativo: false, msg: null });
        },
      });
  }

  /**
   * Cria a sessão Stripe para a reserva identificada pelo token opaco.
   * O valor é recalculado no servidor — o site nunca envia dinheiro.
   */
  public async criarCheckout(token: string, tipo: TipoPagamento): Promise<CheckoutOutput | null> {
    try {
      return await firstValueFrom(
        this.http.post<CheckoutOutput>(`${this.api}/checkout`, { token, tipo })
      );
    } catch {
      return null;
    }
  }

  /** Pix DIRETO à pousada (fora do gateway): copia-e-cola/QR com o valor
   *  calculado no servidor pela mesma regra do checkout. `null` = chave não
   *  configurada — a UI esconde a opção. A confirmação é manual na recepção. */
  public async pixDireto(token: string, tipo: TipoPagamento): Promise<PixDireto | null> {
    try {
      return await firstValueFrom(
        this.http.get<PixDireto>(`${this.api}/pix`, {
          params: new HttpParams().set('token', token).set('tipo', tipo)
        })
      );
    } catch {
      return null;
    }
  }

  /** Estado persistido da reserva — reflete o que o webhook confirmou. */
  public async status(token: string): Promise<StatusReserva | null> {
    try {
      return await firstValueFrom(
        this.http.get<StatusReserva>(`${this.api}/status`, {
          params: new HttpParams().set('token', token)
        })
      );
    } catch {
      return null;
    }
  }

  public formatCentavos(centavos: number): string {
    return (centavos / 100).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });
  }
}
