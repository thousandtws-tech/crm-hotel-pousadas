import { Component, OnInit, computed, inject, signal } from '@angular/core';
import { ActivatedRoute, RouterLink } from '@angular/router';
import { Meta } from '@angular/platform-browser';
import { PaymentService, PixDireto, StatusReserva, TipoPagamento } from '../../core/services/payment.service';
import { SeoService } from '../../core/services/seo.service';
import { tokenDoLink } from '../../core/utils/token-link';
import { HOTEL_CONFIG } from '../../core/config/hotel-config';

type Estado = 'carregando' | 'erro' | 'expirada' | 'encerrada' | 'recepcao' | 'ok';

/** Pagamento de reserva por link — enviado pela recepção (WhatsApp/e-mail).
 *  O token opaco identifica a reserva; o valor vem sempre do servidor. */
@Component({
  selector: 'app-pagar-reserva',
  imports: [RouterLink],
  template: `
    <header class="pt-32 pb-12 bg-[var(--color-ocean-dark)] text-white">
      <div class="max-w-2xl mx-auto px-6">
        <p class="text-sm text-[#8FBECB] mb-2">Pagamento seguro</p>
        <h1 class="text-3xl sm:text-4xl font-semibold">Sua reserva</h1>
      </div>
    </header>

    <main class="max-w-2xl mx-auto px-6 py-10">
      @switch (estado()) {
        @case ('carregando') {
          <p class="text-center text-gray-500 py-16">Carregando sua reserva…</p>
        }
        @case ('erro') {
          <div class="rounded-xl border border-red-200 bg-red-50 p-8 text-center">
            <h2 class="text-xl font-semibold text-red-800">Link inválido</h2>
            <p class="mt-2 text-red-700">
              Não encontramos esta reserva. Confira o link recebido ou fale com a recepção:
              <a [href]="'tel:' + hotelConfig.phoneHref" class="underline">{{ hotelConfig.phone }}</a>
            </p>
            <a routerLink="/" class="inline-block mt-6 text-[var(--color-ocean-dark)] underline">Voltar ao site</a>
          </div>
        }
        @case ('expirada') {
          <div class="rounded-xl border border-amber-200 bg-amber-50 p-8 text-center">
            <h2 class="text-xl font-semibold text-amber-900">Prazo de pagamento expirado</h2>
            <p class="mt-2 text-amber-800">
              O tempo para garantir esta reserva pelo link terminou. Fale com a recepção para
              verificar a disponibilidade novamente:
              <a [href]="'tel:' + hotelConfig.phoneHref" class="underline">{{ hotelConfig.phone }}</a>
            </p>
          </div>
        }
        @case ('recepcao') {
          @if (st(); as s) {
            <section class="rounded-xl border border-gray-200 p-6 space-y-3">
              <h2 class="text-xl font-semibold">{{ s.confirmada ? 'Reserva confirmada · pagamento na recepção' : 'Pré-reserva · pagamento na recepção' }}</h2>
              <p>{{ s.acomodacao }} · {{ dataBr(s.entrada) }} a {{ dataBr(s.saida) }}</p>
              <p>Entrada às {{ hotelConfig.checkInLabel }} · Saída às {{ hotelConfig.checkOutLabel }}</p>
              <p>Total da estadia: <strong>{{ reais(s.valor_total_centavos) }}</strong></p>
              @if (!s.confirmada && s.expira_em) {
                <p>Vaga temporária até {{ dataHoraBr(s.expira_em) }}. Fale com a recepção antes de viajar.</p>
              }
              <p>Nenhuma cobrança online neste link.</p>
              <a class="underline" [href]="'tel:' + hotelConfig.phoneHref">Falar com a recepção</a>
            </section>
          }
        }
        @case ('encerrada') {
          @if (st(); as s) {
            <div class="rounded-xl border border-emerald-200 bg-emerald-50 p-8 text-center">
              <h2 class="text-xl font-semibold text-emerald-900">
                {{ s.confirmada ? 'Reserva confirmada' : 'Reserva não está aguardando pagamento' }}
              </h2>
              <p class="mt-2 text-emerald-800">
                {{ s.acomodacao }} · {{ dataBr(s.entrada) }} a {{ dataBr(s.saida) }}
              </p>
              @if (s.confirmada) {
                <p class="mt-1 text-sm text-emerald-800">
                  Pagamento registrado — até breve, {{ primeiroNome(s.hospede) }}!
                </p>
              }
            </div>
          }
        }
        @default {
          @if (st(); as s) {
            <div class="rounded-xl border border-gray-200 p-6 space-y-4">
              <h2 class="text-lg font-semibold text-[var(--color-ocean-dark)]">Resumo da reserva</h2>
              <dl class="grid sm:grid-cols-2 gap-3 text-sm">
                <div><dt class="text-gray-500">Hóspede</dt><dd class="font-medium">{{ s.hospede }}</dd></div>
                <div><dt class="text-gray-500">Acomodação</dt><dd class="font-medium">{{ s.acomodacao }}</dd></div>
                <div><dt class="text-gray-500">Check-in</dt><dd class="font-medium">{{ dataBr(s.entrada) }} · {{ hotelConfig.checkInLabel }}</dd></div>
                <div><dt class="text-gray-500">Check-out</dt><dd class="font-medium">{{ dataBr(s.saida) }} · {{ hotelConfig.checkOutLabel }}</dd></div>
              </dl>
              <div class="border-t pt-3 flex items-baseline justify-between">
                <span class="text-gray-500 text-sm">Total da estadia</span>
                <span class="text-2xl font-semibold text-[var(--color-ocean-dark)]">{{ reais(s.valor_total_centavos) }}</span>
              </div>
              @if (s.pago_centavos > 0) {
                <p class="text-sm text-emerald-700">
                  Já pago: {{ reais(s.pago_centavos) }} — restam {{ reais(restante()) }}.
                </p>
              }
              @if (s.expira_em; as exp) {
                <p class="text-xs text-amber-700">Este link garante o quarto até {{ dataHoraBr(exp) }}.</p>
              }
            </div>

            @if (payment.online() === true && !s.pagamento) {
            <div class="rounded-xl border border-gray-200 p-6 mt-6 space-y-3">
              <h2 class="text-lg font-semibold text-[var(--color-ocean-dark)]">Como quer pagar?</h2>

              @if (s.pago_centavos === 0) {
                <label class="flex items-start gap-3 p-3 border rounded-lg cursor-pointer"
                  [class]="tipo() === 'integral' ? 'border-[var(--color-ocean-deep)] bg-white' : 'border-gray-200'">
                  <input type="radio" name="tipoPag" value="integral"
                    [checked]="tipo() === 'integral'" (change)="escolherTipo('integral')" class="mt-0.5" />
                  <span class="flex-1">
                    <span class="block text-sm font-medium text-[var(--color-ocean-dark)]">Pagamento integral</span>
                    <span class="block text-xs text-gray-500">{{ reais(s.valor_total_centavos) }} — reserva garantida</span>
                  </span>
                </label>
                <label class="flex items-start gap-3 p-3 border rounded-lg cursor-pointer"
                  [class]="tipo() === 'sinal' ? 'border-[var(--color-ocean-deep)] bg-white' : 'border-gray-200'">
                  <input type="radio" name="tipoPag" value="sinal"
                    [checked]="tipo() === 'sinal'" (change)="escolherTipo('sinal')" class="mt-0.5" />
                  <span class="flex-1">
                    <span class="block text-sm font-medium text-[var(--color-ocean-dark)]">Sinal de {{ s.sinal_percentual }}% agora</span>
                    <span class="block text-xs text-gray-500">
                      {{ reais(valorSinal()) }} — restante no check-in
                    </span>
                  </span>
                </label>
              } @else {
                <label class="flex items-start gap-3 p-3 border rounded-lg cursor-pointer border-[var(--color-ocean-deep)] bg-white">
                  <input type="radio" name="tipoPag" value="saldo" checked class="mt-0.5" />
                  <span class="flex-1">
                    <span class="block text-sm font-medium text-[var(--color-ocean-dark)]">Pagar o restante</span>
                    <span class="block text-xs text-gray-500">{{ reais(restante()) }}</span>
                  </span>
                </label>
              }

              @if (erroPag()) {
                <div class="p-3 bg-red-50 border border-red-200 text-red-700 text-xs rounded">
                  {{ erroPag() }}
                </div>
              }

              <button type="button" (click)="pagar()" [disabled]="pagando()"
                class="btn-primary w-full cursor-pointer">
                @if (pagando()) {
                  <span>Redirecionando ao pagamento seguro…</span>
                } @else {
                  <span>Pagar agora — cartão ou Pix</span>
                }
              </button>
              <p class="text-xs text-center text-gray-500">
                Ambiente seguro · Ou quite na recepção no check-in:
                <a [href]="'tel:' + hotelConfig.phoneHref" class="underline">{{ hotelConfig.phone }}</a>
              </p>
            </div>
            } @else {
            @if (payment.online() === false && recepcaoVisivel() && !s.pagamento) {
            <div class="rounded-xl border border-gray-200 p-6 mt-6 text-center">
              <h2 class="text-lg font-semibold text-[var(--color-ocean-dark)]">Pagamento na recepção</h2>
              <p class="mt-2 text-sm text-gray-600 whitespace-pre-line">
                {{ recepcaoMsg() }} Dúvidas?
                <a [href]="'tel:' + hotelConfig.phoneHref" class="underline font-semibold">{{ hotelConfig.phone }}</a>
              </p>
            </div>
            }
            }

            @if (pixDados(); as pix) {
              <div class="rounded-xl border border-emerald-200 bg-emerald-50/40 p-6 mt-6 space-y-4">
                <h2 class="text-lg font-semibold text-[var(--color-ocean-dark)]">{{ s.pagamento === 'pix' ? 'Pagar via Pix' : 'Ou pague direto no Pix da pousada' }}</h2>
                <p class="text-xs text-gray-600">
                  Sem taxa de gateway — o valor vai integralmente para a pousada.
                </p>

                @if (payment.online() !== true && !s.pagamento) {
                  <div class="flex flex-wrap gap-2">
                    @if (st()!.pago_centavos === 0) {
                      <button type="button" (click)="escolherTipo('integral')"
                        class="px-3 py-1.5 text-xs rounded-full border cursor-pointer"
                        [class]="tipo() === 'integral' ? 'border-[var(--color-ocean-deep)] bg-white font-semibold' : 'border-gray-300 text-gray-600'">
                        Integral — {{ reais(st()!.valor_total_centavos) }}
                      </button>
                      <button type="button" (click)="escolherTipo('sinal')"
                        class="px-3 py-1.5 text-xs rounded-full border cursor-pointer"
                        [class]="tipo() === 'sinal' ? 'border-[var(--color-ocean-deep)] bg-white font-semibold' : 'border-gray-300 text-gray-600'">
                        Sinal de {{ st()!.sinal_percentual }}%
                      </button>
                    }
                  </div>
                }

                <div class="flex flex-col sm:flex-row items-center gap-5">
                  <img [src]="pixSrc()" alt="QR Code Pix com o valor do pagamento"
                    class="w-44 h-44 rounded-lg border border-gray-200 bg-white p-2" width="176" height="176" />
                  <div class="flex-1 space-y-2 text-center sm:text-left">
                    <p class="text-2xl font-semibold text-[var(--color-ocean-dark)]">{{ reais(pix.valor_centavos) }}</p>
                    <p class="text-xs text-gray-600">Beneficiário: <strong>{{ pix.beneficiario }}</strong></p>
                    <button type="button" (click)="copiarPix()"
                      class="inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-[var(--color-ocean-deep)] text-white text-sm cursor-pointer">
                      {{ pixCopiado() ? '✓ Copiado!' : 'Copiar código Pix' }}
                    </button>
                  </div>
                </div>

                <div class="border-t border-emerald-200 pt-3 text-xs text-gray-700 space-y-1">
                  <p>
                    <strong>Importante:</strong> o Pix direto é confirmado manualmente pela recepção.
                    Após pagar, envie o comprovante pelo WhatsApp para agilizar a confirmação:
                  </p>
                  <a [href]="whatsappComprovante()" target="_blank" rel="noopener"
                    class="inline-flex items-center gap-1 font-semibold text-emerald-700 underline">
                    Enviar comprovante por WhatsApp
                  </a>
                </div>
              </div>
            }
          }
        }
      }
    </main>
  `,
})
export class PagarReservaComponent implements OnInit {
  private readonly route = inject(ActivatedRoute);
  public readonly payment = inject(PaymentService);
  private readonly seo = inject(SeoService);
  private readonly meta = inject(Meta);

  public readonly hotelConfig = HOTEL_CONFIG;
  public readonly estado = signal<Estado>('carregando');
  public readonly st = signal<StatusReserva | null>(null);
  public readonly tipo = signal<TipoPagamento>('integral');
  public readonly pagando = signal<boolean>(false);
  public readonly erroPag = signal<string>('');
  /** Pix direto à pousada — null = chave não configurada (bloco some). */
  public readonly pixDados = signal<PixDireto | null>(null);
  public readonly pixCopiado = signal<boolean>(false);
  public readonly pixSrc = computed(() => {
    const svg = this.pixDados()?.qr_svg;
    return svg ? `data:image/svg+xml;utf8,${encodeURIComponent(svg)}` : '';
  });

  public readonly restante = computed(() => {
    const s = this.st();
    if (!s) return 0;
    return Math.max(0, s.valor_total_centavos - s.pago_centavos);
  });

  public readonly valorSinal = computed(() => {
    const s = this.st();
    if (!s) return 0;
    return Math.round((s.valor_total_centavos * s.sinal_percentual) / 100);
  });

  private static readonly MSG_RECEPCAO_PADRAO =
    'O pagamento online está temporariamente indisponível. Sua reserva segue registrada — quite na chegada com Pix, cartão ou dinheiro.';

  /** Visível salvo quando o dono desativa nas configurações da pousada. */
  public readonly recepcaoVisivel = computed(() => this.payment.recepcao()?.ativo !== false);
  /** Texto personalizado do dono ou o padrão do site. */
  public readonly recepcaoMsg = computed(
    () => this.payment.recepcao()?.msg?.trim() || PagarReservaComponent.MSG_RECEPCAO_PADRAO
  );

  public ngOnInit(): void {
    this.seo.updateSeo({ title: 'Pagamento da reserva', description: 'Pagamento seguro da sua reserva' });
    this.meta.updateTag({ name: 'robots', content: 'noindex' });
    const token = tokenDoLink(this.route);
    this.payment
      .status(token)
      .then((s) => {
        if (!s) {
          this.estado.set('erro');
          return;
        }
        this.st.set(s);
        if (s.prazo_expirado) {
          this.estado.set('expirada');
          return;
        }
        if (s.pagamento === 'recepcao' && s.status_reserva === 'p') {
          this.estado.set('recepcao');
          return;
        }
        if (s.status_reserva !== 'p' || s.valor_total_centavos <= 0 || this.restanteCalc(s) <= 0) {
          this.estado.set('encerrada');
          return;
        }
        if (s.expira_em && new Date(s.expira_em).getTime() < Date.now()) {
          this.estado.set('expirada');
          return;
        }
        if (s.pago_centavos > 0) this.tipo.set('saldo');
        this.estado.set('ok');
        void this.carregarPix();
      })
      .catch(() => this.estado.set('erro'));
  }

  private restanteCalc(s: StatusReserva): number {
    return Math.max(0, s.valor_total_centavos - s.pago_centavos);
  }

  /** Recarrega o copia-e-cola/QR do Pix direto para o tipo escolhido —
   *  o valor é calculado no servidor pela mesma regra do checkout online. */
  public async carregarPix(): Promise<void> {
    const token = tokenDoLink(this.route);
    if (!token || this.st()?.pagamento === 'recepcao') return;
    this.pixDados.set(await this.payment.pixDireto(token, this.tipo()));
  }

  /** Troca o tipo de pagamento e re-gera o Pix com o novo valor. */
  public escolherTipo(t: TipoPagamento): void {
    if (this.tipo() === t) return;
    this.tipo.set(t);
    void this.carregarPix();
  }

  public copiarPix(): void {
    const copia = this.pixDados()?.copia_cola;
    if (!copia) return;
    void navigator.clipboard.writeText(copia).then(() => {
      this.pixCopiado.set(true);
      setTimeout(() => this.pixCopiado.set(false), 2000);
    });
  }

  /** WhatsApp da recepção para envio do comprovante — confirmação manual. */
  public whatsappComprovante(): string {
    const nome = this.st()?.hospede?.trim();
    const msg = nome
      ? `Olá, sou ${nome}! Acabei de concluir o pagamento da minha reserva e vou enviar o comprovante.`
      : 'Olá! Acabei de concluir o pagamento da minha reserva e vou enviar o comprovante.';
    return `https://wa.me/${HOTEL_CONFIG.whatsapp}?text=${encodeURIComponent(msg)}`;
  }

  public async pagar(): Promise<void> {
    const s = this.st();
    if (!s || s.pagamento || this.pagando()) return;
    this.pagando.set(true);
    this.erroPag.set('');
    const token = tokenDoLink(this.route);
    const out = await this.payment.criarCheckout(token, this.tipo());
    if (!out?.checkout_url) {
      this.pagando.set(false);
      this.erroPag.set(
        'Não foi possível iniciar o pagamento agora. Tente novamente ou quite na recepção no check-in.'
      );
      return;
    }
    window.location.href = out.checkout_url;
  }

  public primeiroNome(nome: string): string {
    return nome.trim().split(' ')[0] ?? nome;
  }

  public dataBr(iso: string): string {
    if (!iso) return '—';
    const [y, m, d] = iso.split('T')[0].split('-');
    return `${d}/${m}/${y}`;
  }

  public dataHoraBr(iso: string): string {
    const d = new Date(iso);
    if (Number.isNaN(d.getTime())) return '—';
    return d.toLocaleString('pt-BR', { dateStyle: 'short', timeStyle: 'short' });
  }

  public reais(centavos: number): string {
    return (centavos / 100).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });
  }
}
