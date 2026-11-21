import { Component, OnInit, OnDestroy, inject, signal } from '@angular/core';
import { ActivatedRoute, RouterLink } from '@angular/router';
import { PaymentService, StatusReserva } from '../../core/services/payment.service';
import { SeoService } from '../../core/services/seo.service';
import { IconComponent } from '../../shared/components/icons/icon.component';
import { HOTEL_CONFIG } from '../../core/config/hotel-config';

type Estado = 'carregando' | 'confirmado' | 'processando' | 'nao_concluido' | 'erro';

@Component({
  selector: 'app-payment-status',
  imports: [RouterLink, IconComponent],
  template: `
    <div class="bg-gradient-to-b from-[#DCE8ED] via-[#E6EFF2] to-[#EEF3F5] min-h-[100svh]">
      <section class="relative">
        <img
          src="https://images.unsplash.com/photo-1507525428034-b723cf961d3e?auto=format&fit=crop&w=1600&q=75"
          alt=""
          aria-hidden="true"
          class="absolute inset-0 h-full w-full object-cover object-center"
        />
        <div class="absolute inset-0 bg-gradient-to-b from-[#032B38]/72 via-[#032B38]/55 to-[#DCE8ED]" aria-hidden="true"></div>
        <div class="relative pt-40 sm:pt-44 pb-40 sm:pb-44 px-4 text-center">
          <p class="type-eyebrow !text-white/75">Pousada Espírito do Mar · Peró, Cabo Frio</p>
        </div>
      </section>

      <section class="relative px-4 -mt-20 sm:-mt-24 pb-24">
        <div
          class="pay-card max-w-lg mx-auto bg-white rounded-3xl shadow-[0_24px_70px_-28px_rgba(3,43,56,0.45)] p-8 sm:p-10 text-center"
          aria-live="polite"
        >
          @switch (estado()) {
            @case ('carregando') {
              <span class="pay-ring block w-12 h-12 mx-auto mb-6 rounded-full border-[3px] border-[#DCE6EA] border-t-[#054054]" aria-hidden="true"></span>
              <h1 class="font-serif text-3xl text-[#054054] mb-3">Consultando seu pagamento…</h1>
              <p class="type-body text-sm text-[#536B73]">Aguarde um instante enquanto confirmamos com o provedor.</p>
            }

            @case ('confirmado') {
              <span class="pay-pop w-14 h-14 rounded-full bg-[#054054] text-white flex items-center justify-center mx-auto mb-6">
                <app-icon name="check" [size]="26"></app-icon>
              </span>
              <span class="type-eyebrow text-[#8A5A1E] block mb-2">Pagamento confirmado</span>
              <h1 class="font-serif text-3xl sm:text-4xl text-[#054054] mb-3">Reserva garantida!</h1>
              <p class="type-body text-sm max-w-md mx-auto mb-6">
                Seu pagamento foi recebido e a reserva está confirmada.
                A recepção já foi notificada em tempo real.
              </p>
              @for (p of pagamentosPagos(); track p.tipo) {
                <div class="flex items-center justify-between rounded-2xl bg-[#F4F8F9] px-4 py-3 mb-2 text-left">
                  <span class="text-xs font-semibold text-[#054054]">
                    {{ p.tipo === 'sinal' ? 'Sinal' : p.tipo === 'saldo' ? 'Saldo' : 'Pagamento integral' }}
                  </span>
                  <span class="text-xs text-[#536B73]">
                    {{ paymentService.formatCentavos(p.valor_centavos) }} · {{ p.metodo === 'pix' ? 'Pix' : 'Cartão' }}
                  </span>
                </div>
              }
            }

            @case ('processando') {
              <span class="pay-ring block w-12 h-12 mx-auto mb-6 rounded-full border-[3px] border-[#DCE6EA] border-t-[#DDA554]" aria-hidden="true"></span>
              <span class="type-eyebrow text-[#8A5A1E] block mb-2">Pagamento em processamento</span>
              <h1 class="font-serif text-3xl sm:text-4xl text-[#054054] mb-3">Quase lá…</h1>
              <p class="type-body text-sm max-w-md mx-auto mb-6">
                Seu pagamento está sendo processado pelo provedor —
                Pix pode levar alguns minutos para compensar.
              </p>
              <div class="h-1 rounded-full bg-[#EEF3F5] overflow-hidden mb-3" aria-hidden="true">
                <div class="pay-bar h-full w-1/4 rounded-full bg-[#DDA554]"></div>
              </div>
              <p class="text-xs text-[#7A939C] flex items-center justify-center gap-2 mb-2">
                <span class="pay-dot w-1.5 h-1.5 rounded-full bg-[#DDA554]" aria-hidden="true"></span>
                Esta página atualiza sozinha — a confirmação também chega por e-mail.
              </p>
            }

            @case ('nao_concluido') {
              <span class="w-14 h-14 rounded-full bg-[#F7ECDA] text-[#8A5A1E] flex items-center justify-center mx-auto mb-6">
                <app-icon name="calendar" [size]="24"></app-icon>
              </span>
              <span class="type-eyebrow text-[#8A5A1E] block mb-2">Pagamento não concluído</span>
              <h1 class="font-serif text-3xl sm:text-4xl text-[#054054] mb-3">Reserva aguardando pagamento</h1>
              <p class="type-body text-sm max-w-md mx-auto mb-6">
                O pagamento não foi finalizado. Sua reserva provisória expira em breve —
                tente novamente ou fale com a recepção para garantir a data.
              </p>
            }

            @case ('erro') {
              <span class="w-14 h-14 rounded-full bg-[#EEF3F5] text-[#054054] flex items-center justify-center mx-auto mb-6">
                <app-icon name="search" [size]="22"></app-icon>
              </span>
              <h1 class="font-serif text-3xl sm:text-4xl text-[#054054] mb-3">Não encontramos esta reserva</h1>
              <p class="type-body text-sm max-w-md mx-auto mb-6">
                O link pode estar expirado ou incorreto. Se você já pagou, fale com a recepção —
                a confirmação chega de qualquer forma.
              </p>
            }
          }

          @if (mostrarResumo(); as st) {
            <div class="mt-6 rounded-2xl border border-[#DCE6EA] p-4 sm:p-5 text-left">
              <p class="type-eyebrow text-[#7A939C] mb-3">Sua estadia</p>
              <div class="flex items-center justify-between gap-3 mb-2">
                <span class="text-sm font-semibold text-[#054054]">{{ st.acomodacao }}</span>
                <span class="text-xs text-[#536B73]">{{ st.hospede }}</span>
              </div>
              <div class="flex items-center justify-between gap-3 text-sm text-[#536B73]">
                <span class="flex items-center gap-1.5">
                  <app-icon name="calendar" [size]="14"></app-icon>
                  {{ fmtData(st.entrada) }} → {{ fmtData(st.saida) }}
                </span>
                <span class="font-semibold text-[#054054]">{{ paymentService.formatCentavos(st.valor_total_centavos) }}</span>
              </div>
            </div>
          }

          <div class="flex flex-col sm:flex-row items-center justify-center gap-3 mt-8">
            @if (estado() === 'nao_concluido') {
              <a routerLink="/reservar" class="btn-primary w-full sm:w-auto">Tentar novamente</a>
            } @else {
              <a routerLink="/" class="btn-primary w-full sm:w-auto">Voltar ao Início</a>
            }
            <a [href]="'tel:' + hotelConfig.phoneHref" class="btn-secondary w-full sm:w-auto">
              <app-icon name="phone" [size]="14"></app-icon>
              {{ hotelConfig.phone }}
            </a>
          </div>
        </div>

        <p class="text-center text-xs text-[#7A939C] mt-6">
          Pagamento processado com segurança — o site nunca guarda dados do seu cartão.
        </p>
      </section>
    </div>
  `,
  styles: [`
    .pay-card { animation: pay-rise .45s cubic-bezier(.22,1,.36,1) both; }
    @keyframes pay-rise { from { opacity: 0; transform: translateY(16px); } }
    .pay-ring { animation: pay-spin 1s linear infinite; }
    @keyframes pay-spin { to { transform: rotate(360deg); } }
    .pay-bar { animation: pay-slide 1.6s ease-in-out infinite; }
    @keyframes pay-slide { from { transform: translateX(-110%); } to { transform: translateX(430%); } }
    .pay-dot { animation: pay-dot 1.4s ease-in-out infinite; }
    @keyframes pay-dot { 0%, 100% { opacity: .35; } 50% { opacity: 1; } }
    .pay-pop { animation: pay-pop .45s cubic-bezier(.22,1.4,.36,1) both; }
    @keyframes pay-pop { from { opacity: 0; transform: scale(.6); } }
    @media (prefers-reduced-motion: reduce) {
      .pay-card, .pay-ring, .pay-bar, .pay-dot, .pay-pop { animation: none; }
    }
  `]
})
export class PaymentStatusComponent implements OnInit, OnDestroy {
  public readonly hotelConfig = HOTEL_CONFIG;
  public readonly paymentService = inject(PaymentService);
  private readonly route = inject(ActivatedRoute);
  private readonly seoService = inject(SeoService);

  public readonly estado = signal<Estado>('carregando');
  public readonly status = signal<StatusReserva | null>(null);
  private timer: ReturnType<typeof setTimeout> | null = null;
  private tentativas = 0;

  public pagamentosPagos() {
    return this.status()?.pagamentos.filter((p) => p.status === 'pago') ?? [];
  }

  /** Resumo da estadia no card — útil em todo estado que já achou a reserva. */
  public mostrarResumo(): StatusReserva | null {
    const e = this.estado();
    return e === 'confirmado' || e === 'processando' || e === 'nao_concluido'
      ? this.status()
      : null;
  }

  /** "2026-11-21" -> "21/11/2026" */
  public fmtData(iso: string): string {
    const [a, m, d] = iso.split('-');
    return a && m && d ? `${d}/${m}/${a}` : iso;
  }

  public ngOnInit(): void {
    this.seoService.updateSeo({
      title: 'Status do Pagamento | Pousada Espírito do Mar',
      description: 'Acompanhamento do pagamento da sua reserva.',
      url: `${HOTEL_CONFIG.siteUrl}/reserva/pagamento`
    });
    const token = this.route.snapshot.queryParamMap.get('token');
    if (!token) {
      this.estado.set('erro');
      return;
    }
    // A página de sucesso NÃO confirma a reserva — apenas reflete o estado
    // persistido pelo webhook. Poll quase instantâneo no início (o webhook
    // costuma chegar em <1s) com backoff progressivo — o caso comum mostra
    // "confirmado" sem o hóspede perceber a espera.
    void this.consultar(token);
  }

  public ngOnDestroy(): void {
    if (this.timer) clearTimeout(this.timer);
  }

  /** Backoff: 800ms nas 5 primeiras tentativas (~4s de janela quente do
   *  webhook), 2s até a 15ª e 4s em diante — ~90s de acompanhamento. */
  private proximoDelay(): number {
    if (this.tentativas <= 5) return 800;
    if (this.tentativas <= 15) return 2000;
    return 4000;
  }

  private agendar(token: string): void {
    this.timer = setTimeout(() => void this.consultar(token), this.proximoDelay());
  }

  private async consultar(token: string): Promise<void> {
    this.tentativas += 1;
    const st = await this.paymentService.status(token);
    if (!st) {
      if (this.tentativas > 30) return this.parar('erro');
      return this.agendar(token);
    }
    this.status.set(st);
    const pago = st.pagamentos.some((p) => p.status === 'pago');
    const processando = st.pagamentos.some((p) => p.status === 'pendente');
    if (pago || st.confirmada) return this.parar('confirmado');
    if (st.status_reserva === 'c') return this.parar('nao_concluido');
    // Sem pagamento em andamento após a janela quente → não concluído.
    if (!processando && this.tentativas > 5) return this.parar('nao_concluido');
    this.estado.set('processando');
    if (this.tentativas > 40) return this.parar('processando');
    this.agendar(token);
  }

  private parar(e: Estado): void {
    if (this.timer) clearTimeout(this.timer);
    this.timer = null;
    this.estado.set(e);
  }
}
