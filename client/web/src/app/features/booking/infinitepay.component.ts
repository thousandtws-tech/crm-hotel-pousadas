import { Component, DestroyRef, afterNextRender, inject, signal } from '@angular/core';
import { HttpClient } from '@angular/common/http';
import { ActivatedRoute } from '@angular/router';
import { firstValueFrom } from 'rxjs';
import { API_URL } from '../../core/config/api-url';
import { PaymentService } from '../../core/services/payment.service';

@Component({
  selector: 'app-infinitepay',
  template: ` <main class="mx-auto max-w-lg px-6 py-16 text-[var(--color-ocean-deep)]">
    <p>Pousada Espírito do Mar · InfinitePay</p>
    <h1 role="status" class="font-serif text-3xl my-5">{{ mensagem() }}</h1>
    @if (paga() && token()) {
      <a class="underline" [href]="'/portal#' + token()">Abrir portal e voucher</a>
    } @else if (falhou() && token()) {
      <p>A vaga depende de nova verificação de disponibilidade.</p>
      <button class="p-3 underline" (click)="retry(false)">Tentar de novo</button>
      @if (payment.recepcao()?.ativo) {
        <button class="p-3 underline" (click)="retry(true)">Pagar na recepção</button>
      }
    } @else if (!paga()) {
      <p>
        Se já pagou, não pague outra vez. Guarde o comprovante e fale com a recepção em caso de
        dúvida.
      </p>
    }
  </main>`,
})
export class InfinitepayComponent {
  readonly payment = inject(PaymentService);
  private readonly http = inject(HttpClient);
  private readonly api = inject(API_URL);
  private readonly params = inject(ActivatedRoute).snapshot.queryParamMap;
  private readonly destroy = inject(DestroyRef);
  readonly mensagem = signal('Confirmando pagamento…');
  readonly paga = signal(false);
  readonly falhou = signal(false);
  readonly token = signal('');
  constructor() {
    afterNextRender(() => void this.confirmar());
  }
  private async confirmar(): Promise<void> {
    const order = this.params.get('order_nsu');
    if (!order) {
      this.mensagem.set('Pedido não identificado.');
      return;
    }
    try {
      this.token.set(sessionStorage.getItem('ip:' + order) ?? '');
    } catch {
      /* A consulta da cobrança funciona sem acesso ao portal. */
    }
    history.replaceState(history.state, '', location.pathname);
    const data = {
      order_nsu: order,
      slug: this.params.get('slug'),
      transaction_nsu: this.params.get('transaction_nsu'),
      receipt_url: this.params.get('receipt_url'),
    };
    for (let i = 0; i < 30 && !this.destroy.destroyed; i++) {
      try {
        const r = await firstValueFrom(
          this.http.post<{ status: string; site: boolean }>(
            this.api + '/publico/infinitepay/status',
            i ? { order_nsu: order } : data,
          ),
        );
        if (r.status === 'paga') {
          this.paga.set(true);
          this.mensagem.set(
            r.site ? 'Pagamento recebido e reserva confirmada.' : 'Pagamento recebido.',
          );
          return;
        }
        if (['expirada', 'cancelada', 'falhou', 'estornada'].includes(r.status)) {
          this.mensagem.set(
            r.status === 'estornada' ? 'Pagamento estornado.' : 'Pagamento não concluído.',
          );
          this.falhou.set(r.site && ['expirada', 'falhou'].includes(r.status));
          return;
        }
      } catch {
        this.mensagem.set('Aguardando confirmação da pousada.');
      }
      await new Promise((resolve) => setTimeout(resolve, 3000));
    }
    this.mensagem.set('Confirmação pendente. Consulte a recepção.');
  }
  async retry(recepcao: boolean): Promise<void> {
    try {
      await this.payment.pagarInfinite(this.token(), recepcao);
    } catch {
      this.mensagem.set('Não foi possível reservar essa vaga. Fale com a recepção.');
    }
  }
}
