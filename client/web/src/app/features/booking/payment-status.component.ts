import { Component, OnInit, OnDestroy, inject, signal } from '@angular/core';
import { ActivatedRoute, RouterLink } from '@angular/router';
import { MatBottomSheet } from '@angular/material/bottom-sheet';
import { PaymentService, StatusReserva } from '../../core/services/payment.service';
import { GuestService, GUEST_SHEET_LOADERS } from '../../core/services/guest.service';
import { SeoService } from '../../core/services/seo.service';
import { IconComponent } from '../../shared/components/icons/icon.component';
import { HOTEL_CONFIG } from '../../core/config/hotel-config';

type Estado = 'carregando' | 'confirmado' | 'processando' | 'nao_concluido' | 'erro';

@Component({
  selector: 'app-payment-status',
  imports: [RouterLink, IconComponent],
  template: `
    <header class="relative pt-28 pb-12 sm:pt-32 sm:pb-14 bg-[#032B38] text-white overflow-hidden">
      <div class="absolute inset-0 z-0">
        <img
          src="https://images.unsplash.com/photo-1507525428034-b723cf961d3e?auto=format&fit=crop&w=1800&q=80"
          alt=""
          aria-hidden="true"
          class="w-full h-full object-cover object-center filter brightness-[0.45]"
        />
        <div class="absolute inset-0 bg-gradient-to-t from-[#032B38] via-[#032B38]/60 to-transparent" aria-hidden="true"></div>
      </div>

      <div class="relative z-10 container-editorial">
        <span class="type-eyebrow !text-white block mb-2">
          {{ hotelConfig.businessName }} · Peró, Cabo Frio
        </span>
        @switch (estado()) {
          @case ('confirmado') {
            <h1 class="font-serif text-3xl sm:text-5xl text-white font-normal leading-tight">
              Sua reserva está confirmada!
            </h1>
            <p class="text-sm sm:text-base text-white/80 mt-2 max-w-2xl">
              Pagamento recebido com sucesso e recepção notificada em tempo real. Prepare as malas para Cabo Frio!
            </p>
          }
          @case ('processando') {
            <h1 class="font-serif text-3xl sm:text-5xl text-white font-normal leading-tight">
              Confirmando seu pagamento…
            </h1>
            <p class="text-sm sm:text-base text-white/80 mt-2 max-w-2xl">
              Estamos aguardando a confirmação automática do provedor. Esta página atualiza sozinha.
            </p>
          }
          @case ('nao_concluido') {
            <h1 class="font-serif text-3xl sm:text-5xl text-white font-normal leading-tight">
              Pagamento ainda não concluído
            </h1>
            <p class="text-sm sm:text-base text-white/80 mt-2 max-w-2xl">
              Sua pré-reserva continua registrada — conclua o pagamento para garantir a acomodação.
            </p>
          }
          @default {
            <h1 class="font-serif text-3xl sm:text-5xl text-white font-normal leading-tight">
              Status da sua reserva
            </h1>
          }
        }
      </div>
    </header>

    <section class="py-10 sm:py-14 bg-[#F7FAFB] min-h-[70svh]" aria-live="polite">
      <div class="container-editorial">
        <div class="max-w-5xl mx-auto">
          @if (estado() === 'carregando') {
            <div class="pay-card max-w-lg mx-auto bg-white rounded-2xl border border-[#DCE6EA] p-10 text-center shadow-sm">
              <span class="pay-ring block w-12 h-12 mx-auto mb-5 rounded-full border-[3px] border-[#DCE6EA] border-t-[#054054]" aria-hidden="true"></span>
              <h2 class="font-serif text-2xl text-[#054054] mb-2">Consultando seu pagamento…</h2>
              <p class="text-sm text-[#536B73]">Aguarde um instante enquanto sincronizamos sua reserva.</p>
            </div>
          } @else if (estado() === 'erro') {
            <div class="pay-card max-w-lg mx-auto bg-white rounded-2xl border border-[#DCE6EA] p-8 sm:p-10 text-center shadow-sm">
              <span class="w-14 h-14 rounded-full bg-[#EEF3F5] text-[#054054] inline-flex items-center justify-center mx-auto mb-5">
                <app-icon name="search" [size]="22"></app-icon>
              </span>
              <h2 class="font-serif text-2xl sm:text-3xl text-[#054054] mb-2">Não encontramos esta reserva</h2>
              <p class="text-sm text-[#536B73] mb-6">
                O link pode estar incompleto. Se você já realizou o pagamento, fique tranquilo — nossa recepção recebe a confirmação automaticamente.
              </p>
              <div class="flex flex-wrap items-center justify-center gap-3">
                <a routerLink="/" class="btn-primary px-6 py-2.5 text-sm rounded-xl">Voltar ao Início</a>
                <a [href]="'tel:' + hotelConfig.phoneHref" class="btn-secondary px-5 py-2.5 text-sm rounded-xl">
                  <app-icon name="phone" [size]="14"></app-icon>
                  {{ hotelConfig.phone }}
                </a>
              </div>
            </div>
          } @else {
            <!-- Layout 2 colunas estilo Airbnb Trip Confirmation -->
            <div class="pay-card grid grid-cols-1 lg:grid-cols-12 gap-8 lg:gap-10 items-start">
              <!-- Coluna Esquerda (7 cols): Status do pagamento + Próximos passos + Informações de chegada -->
              <div class="lg:col-span-7 space-y-6">
                <!-- Card principal de status -->
                <div class="bg-white border border-[#DCE6EA] rounded-2xl p-6 sm:p-7 shadow-sm">
                  @if (estado() === 'confirmado') {
                    <div class="flex items-start gap-4 pb-5 border-b border-[#EEF3F5]">
                      <span class="pay-pop w-12 h-12 rounded-full bg-[#054054] text-white shrink-0 inline-flex items-center justify-center">
                        <app-icon name="check" [size]="22"></app-icon>
                      </span>
                      <div>
                        <span class="type-eyebrow text-[#1a6f4a] block mb-0.5">Pagamento Confirmado</span>
                        <h2 class="font-serif text-2xl text-[#054054]">Reserva garantida!</h2>
                        <p class="text-xs sm:text-sm text-[#536B73] mt-1 leading-relaxed">
                          Seu pagamento foi aprovado e sua acomodação está reservada. Nossa recepção já recebeu sua confirmação em tempo real.
                        </p>
                      </div>
                    </div>

                    @if (pagamentosPagos().length) {
                      <div class="pt-5 space-y-2.5">
                        <span class="block text-xs font-semibold uppercase tracking-wider text-[#536B73]">
                          Comprovante de pagamento
                        </span>
                        @for (p of pagamentosPagos(); track p.tipo + $index) {
                          <div class="flex items-center justify-between rounded-xl bg-[#F4F8FA] border border-[#DCE6EA] px-4 py-3">
                            <div>
                              <span class="block text-sm font-semibold text-[#054054]">
                                {{ p.tipo === 'sinal' ? 'Sinal da reserva (30%)' : p.tipo === 'saldo' ? 'Quitação de saldo' : 'Pagamento integral da estadia' }}
                              </span>
                              <span class="block text-xs text-[#536B73]">
                                Método: {{ p.metodo === 'pix' ? 'Pix' : 'Cartão de crédito' }} · Confirmado
                              </span>
                            </div>
                            <strong class="text-base font-semibold text-[#054054] tabular-nums">
                              {{ paymentService.formatCentavos(p.valor_centavos) }}
                            </strong>
                          </div>
                        }
                      </div>
                    }
                  } @else if (estado() === 'processando') {
                    <div class="flex items-start gap-4 pb-5 border-b border-[#EEF3F5]">
                      <span class="pay-ring block w-11 h-11 shrink-0 rounded-full border-[3px] border-[#DCE6EA] border-t-[#DDA554]" aria-hidden="true"></span>
                      <div>
                        <span class="type-eyebrow text-[#8A5A1E] block mb-0.5">Em Processamento</span>
                        <h2 class="font-serif text-2xl text-[#054054]">Aguardando compensação</h2>
                        <p class="text-xs sm:text-sm text-[#536B73] mt-1 leading-relaxed">
                          Pagamentos via Pix ou cartão podem levar alguns segundos para compensar. Não feche esta página — ela atualiza sozinha.
                        </p>
                      </div>
                    </div>
                    <div class="pt-4">
                      <div class="h-1.5 rounded-full bg-[#EEF3F5] overflow-hidden mb-2.5" aria-hidden="true">
                        <div class="pay-bar h-full w-1/4 rounded-full bg-[#DDA554]"></div>
                      </div>
                      <p class="text-xs text-[#536B73] flex items-center gap-2">
                        <span class="pay-dot w-2 h-2 rounded-full bg-[#DDA554]" aria-hidden="true"></span>
                        Sincronizando automaticamente com o provedor de pagamento…
                      </p>
                    </div>
                  } @else if (estado() === 'nao_concluido') {
                    <div class="flex items-start gap-4 pb-5 border-b border-[#EEF3F5]">
                      <span class="w-12 h-12 rounded-full bg-[#FAF3E6] text-[#8A5A1E] shrink-0 inline-flex items-center justify-center">
                        <app-icon name="calendar" [size]="22"></app-icon>
                      </span>
                      <div>
                        <span class="type-eyebrow text-[#8A5A1E] block mb-0.5">Aguardando Pagamento</span>
                        <h2 class="font-serif text-2xl text-[#054054]">Finalize para garantir a reserva</h2>
                        <p class="text-xs sm:text-sm text-[#536B73] mt-1 leading-relaxed">
                          O pagamento não foi concluído. Você pode retomar agora mesmo com Cartão ou Pix para confirmar sua estadia.
                        </p>
                      </div>
                    </div>
                    @if (tokenAtual()) {
                      <div class="pt-5">
                        <a
                          [routerLink]="['/pagar', tokenAtual()]"
                          class="btn-primary w-full py-3 text-sm font-semibold rounded-xl inline-flex items-center justify-center"
                        >
                          Retomar pagamento agora — Cartão ou Pix
                        </a>
                      </div>
                    }
                  }
                </div>

                <!-- Próximos passos / Autoatendimento (estilo Airbnb) -->
                @if (tokenAtual(); as tok) {
                  <div class="bg-white border border-[#DCE6EA] rounded-2xl p-6 sm:p-7 shadow-sm">
                    <span class="type-eyebrow text-[#8A5A1E] block mb-1">Sua Estadia Digital</span>
                    <h3 class="font-serif text-xl text-[#054054] mb-1">Tudo pronto para a sua chegada</h3>
                    <p class="text-xs text-[#536B73] mb-5">
                      Use os atalhos abaixo para acessar seu voucher, adiantar a ficha de check-in ou gerenciar sua estadia:
                    </p>

                    <div class="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                      <button
                        type="button"
                        (click)="abrirVoucher(tok)"
                        class="text-left p-4 rounded-xl border border-[#DCE6EA] hover:border-[#054054] hover:bg-[#F8FAFB] transition-all flex flex-col justify-between gap-2 cursor-pointer"
                      >
                        <div>
                          <span class="block text-sm font-semibold text-[#054054]">Voucher da Reserva</span>
                          <span class="block text-xs text-[#536B73] mt-0.5">
                            Comprovante completo para apresentar ou imprimir
                          </span>
                        </div>
                        <span class="text-xs font-semibold text-[#8A5A1E]">Abrir voucher →</span>
                      </button>

                      <button
                        type="button"
                        (click)="abrirPortal(tok)"
                        class="text-left p-4 rounded-xl border border-[#DCE6EA] hover:border-[#054054] hover:bg-[#F8FAFB] transition-all flex flex-col justify-between gap-2 cursor-pointer"
                      >
                        <div>
                          <span class="block text-sm font-semibold text-[#054054]">Portal do Hóspede</span>
                          <span class="block text-xs text-[#536B73] mt-0.5">
                            Acompanhe sua reserva, serviços e informações
                          </span>
                        </div>
                        <span class="text-xs font-semibold text-[#8A5A1E]">Acessar portal →</span>
                      </button>
                    </div>
                  </div>
                }

                <!-- Como chegar e atendimento -->
                <div class="bg-white border border-[#DCE6EA] rounded-2xl p-6 sm:p-7 shadow-sm">
                  <h3 class="font-serif text-xl text-[#054054] mb-3">Informações da Pousada</h3>
                  <div class="grid grid-cols-1 sm:grid-cols-2 gap-4 text-xs sm:text-sm text-[#536B73]">
                    <div>
                      <span class="block font-semibold text-[#054054] mb-0.5">Endereço</span>
                      <p>{{ hotelConfig.address.fullFormatted }}</p>
                    </div>
                    <div>
                      <span class="block font-semibold text-[#054054] mb-0.5">Horários de referência</span>
                      <p>Check-in a partir das 14h · Check-out até as 12h</p>
                    </div>
                  </div>
                  <div class="mt-5 pt-4 border-t border-[#EEF3F5] flex flex-wrap items-center gap-3">
                    <a routerLink="/" class="btn-secondary px-5 py-2.5 text-xs sm:text-sm rounded-xl">
                      Voltar ao Início
                    </a>
                    <a
                      [href]="'tel:' + hotelConfig.phoneHref"
                      class="px-5 py-2.5 text-xs sm:text-sm font-semibold text-[#054054] border border-[#DCE6EA] rounded-xl hover:bg-[#F8FAFB] inline-flex items-center gap-2"
                    >
                      <app-icon name="phone" [size]="14"></app-icon>
                      {{ hotelConfig.phone }}
                    </a>
                  </div>
                </div>
              </div>

              <!-- Coluna Direita (5 cols, sticky): Card da Estadia + Resumo Financeiro estilo Airbnb -->
              @if (mostrarResumo(); as st) {
                <aside class="lg:col-span-5 lg:sticky lg:top-28 bg-white border border-[#DCE6EA] rounded-2xl p-6 shadow-sm">
                  <div class="pb-4 border-b border-[#DCE6EA]">
                    <span class="type-eyebrow text-[#8A5A1E] block mb-1">Resumo da sua estadia</span>
                    <h3 class="font-serif text-2xl text-[#054054]">{{ st.acomodacao }}</h3>
                    <p class="text-xs text-[#536B73] mt-0.5">Hóspede titular: <strong class="text-[#054054]">{{ st.hospede }}</strong></p>
                  </div>

                  <!-- Check-in / Check-out lado a lado estilo Airbnb -->
                  <div class="grid grid-cols-2 gap-3 py-4 border-b border-[#DCE6EA] text-sm">
                    <div class="p-3 rounded-xl bg-[#F8FAFB] border border-[#EEF3F5]">
                      <span class="block text-[10px] font-semibold uppercase tracking-wider text-[#536B73]">Check-in</span>
                      <strong class="block text-[#054054] font-semibold mt-0.5">{{ fmtData(st.entrada) }}</strong>
                      <span class="block text-[11px] text-[#536B73]">A partir das 14h</span>
                    </div>
                    <div class="p-3 rounded-xl bg-[#F8FAFB] border border-[#EEF3F5]">
                      <span class="block text-[10px] font-semibold uppercase tracking-wider text-[#536B73]">Check-out</span>
                      <strong class="block text-[#054054] font-semibold mt-0.5">{{ fmtData(st.saida) }}</strong>
                      <span class="block text-[11px] text-[#536B73]">Até as 12h</span>
                    </div>
                  </div>

                  <!-- Valores -->
                  <div class="py-4 border-b border-[#DCE6EA] space-y-2.5 text-sm">
                    <div class="flex items-center justify-between text-[#536B73]">
                      <span>Valor total da reserva</span>
                      <span class="font-semibold text-[#054054] tabular-nums">
                        {{ paymentService.formatCentavos(st.valor_total_centavos) }}
                      </span>
                    </div>
                    <div class="flex items-center justify-between text-[#1a6f4a]">
                      <span>Total pago</span>
                      <span class="font-semibold tabular-nums">
                        {{ paymentService.formatCentavos(st.pago_centavos) }}
                      </span>
                    </div>
                    @if (st.valor_total_centavos > st.pago_centavos) {
                      <div class="pt-2.5 border-t border-[#EEF3F5] flex items-center justify-between font-semibold text-[#054054]">
                        <span>Saldo para o check-in</span>
                        <span class="tabular-nums">
                          {{ paymentService.formatCentavos(st.valor_total_centavos - st.pago_centavos) }}
                        </span>
                      </div>
                    } @else {
                      <div class="pt-2.5 border-t border-[#EEF3F5] flex items-center justify-between font-semibold text-[#1a6f4a]">
                        <span>Situação</span>
                        <span>100% quitada</span>
                      </div>
                    }
                  </div>

                  @if (tokenAtual(); as tok) {
                    <div class="pt-4">
                      <button
                        type="button"
                        (click)="abrirVoucher(tok)"
                        class="btn-primary w-full py-3 text-sm font-semibold rounded-xl inline-flex items-center justify-center cursor-pointer"
                      >
                        Visualizar Voucher da Reserva
                      </button>
                    </div>
                  }

                  <p class="text-[11px] text-center text-[#7A939C] mt-3">
                    Pagamento processado com segurança — o site nunca armazena dados do seu cartão.
                  </p>
                </aside>
              }
            </div>
          }
        </div>
      </div>
    </section>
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
  private readonly guestService = inject(GuestService);
  private readonly sheet = inject(MatBottomSheet);
  private readonly loaders = inject(GUEST_SHEET_LOADERS, { optional: true });
  private readonly route = inject(ActivatedRoute);
  private readonly seoService = inject(SeoService);

  public readonly estado = signal<Estado>('carregando');
  public readonly status = signal<StatusReserva | null>(null);
  public readonly tokenAtual = signal<string | null>(null);
  private timer: ReturnType<typeof setTimeout> | null = null;
  private tentativas = 0;

  public async abrirVoucher(token: string): Promise<void> {
    if (this.loaders) {
      const cmp = await this.loaders.voucher();
      this.sheet.open(cmp, {
        data: token,
        panelClass: ['qt-sheet-pane', 'qt-sheet-wide'],
        disableClose: false,
        ariaLabel: 'Voucher da Reserva',
      });
      return;
    }
    void this.guestService.abrirVoucherSheet(this.sheet, token);
  }

  public async abrirPortal(token: string): Promise<void> {
    if (this.loaders) {
      const cmp = await this.loaders.portal();
      this.sheet.open(cmp, {
        data: token,
        panelClass: ['qt-sheet-pane', 'qt-sheet-wide'],
        disableClose: false,
        ariaLabel: 'Portal do Hóspede',
      });
      return;
    }
    void this.guestService.abrirPortalSheet(this.sheet, token);
  }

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
    this.tokenAtual.set(token);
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
