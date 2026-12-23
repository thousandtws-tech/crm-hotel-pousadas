import { IdentidadeVisualService } from '../../core/services/identidade-visual.service';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { firstValueFrom, fromEvent, merge, timer, filter, timeout } from 'rxjs';
import { Component, DestroyRef, OnInit, inject, signal } from '@angular/core';
import { ActivatedRoute, RouterLink } from '@angular/router';
import { CurrencyPipe, DatePipe } from '@angular/common';
import { Meta } from '@angular/platform-browser';
import { MAT_BOTTOM_SHEET_DATA, MatBottomSheetRef } from '@angular/material/bottom-sheet';
import { GuestService, VoucherInfo } from '../../core/services/guest.service';
import { HOTEL_CONFIG } from '../../core/config/hotel-config';
import { SeoService } from '../../core/services/seo.service';
import { tokenDoLink } from '../../core/utils/token-link';
import { IconComponent } from '../../shared/components/icons/icon.component';

type Estado = 'carregando' | 'ok' | 'erro';

/** Voucher público da reserva — documento para o hóspede (link da recepção).
 *  Funciona tanto como rota standalone (`/voucher/:token`) quanto dentro de um `MatBottomSheet`. */
@Component({
  selector: 'app-voucher',
  imports: [RouterLink, DatePipe, CurrencyPipe, IconComponent],
  host: {
    '[class]': 'emSheet ? "flex flex-col max-h-[92dvh] w-full bg-[#eef3f5]" : ""',
    'data-lenis-prevent': '',
  },
  template: `
    @if (emSheet) {
      <div class="shrink-0 bg-white border-b border-[#DCE6EA] px-5 sm:px-7 pt-2.5 pb-3">
        <div class="flex justify-center pb-2" aria-hidden="true">
          <span class="w-9 h-1 rounded-full bg-[#DCE6EA]"></span>
        </div>
        <div class="flex items-center justify-between gap-4">
          <div class="min-w-0">
            <span class="type-eyebrow text-[#8A5A1E] block text-[10px]">Comprovante Oficial</span>
            <h2 class="font-serif text-lg sm:text-xl text-[var(--color-ocean-deep)] leading-tight truncate">
              Voucher da Reserva
              @if (v(); as vx) { · #{{ vx.reserva.id }} }
            </h2>
          </div>
          <div class="flex items-center gap-2 shrink-0">
            @if (estado() === 'ok') {
              <button
                type="button"
                (click)="imprimir()"
                class="px-3.5 py-2 rounded-full bg-[var(--color-ocean-dark)] text-white text-xs font-semibold hover:bg-[var(--color-ocean-deep)] transition cursor-pointer"
              >
                Imprimir / PDF
              </button>
            }
            <button
              type="button"
              class="w-9 h-9 p-0 leading-none rounded-full bg-[#EEF3F5] text-[var(--color-ocean-deep)] inline-flex items-center justify-center hover:bg-[#DCE6EA] cursor-pointer"
              aria-label="Fechar voucher"
              (click)="fechar()"
            >
              <app-icon name="x" [size]="16"></app-icon>
            </button>
          </div>
        </div>
      </div>
    }

    <div
      [class]="emSheet
        ? 'qt-corpo flex-1 min-h-0 overflow-y-auto overscroll-contain bg-[#eef3f5] py-5 sm:py-6 print:bg-white print:py-0'
        : 'relative min-h-screen overflow-hidden bg-[var(--color-ocean-dark)] pt-28 pb-10 sm:pt-32 print:bg-white print:pt-0 print:pb-0'"
      data-lenis-prevent
    >
      @if (!emSheet) {
        <div class="absolute inset-0 z-0 print:hidden" aria-hidden="true">
          <img
            src="https://images.unsplash.com/photo-1507525428034-b723cf961d3e?auto=format&fit=crop&w=1600&q=80"
            srcset="https://images.unsplash.com/photo-1507525428034-b723cf961d3e?auto=format&fit=crop&w=800&q=80 800w,
                    https://images.unsplash.com/photo-1507525428034-b723cf961d3e?auto=format&fit=crop&w=1600&q=80 1600w,
                    https://images.unsplash.com/photo-1507525428034-b723cf961d3e?auto=format&fit=crop&w=2400&q=80 2400w"
            sizes="100vw"
            alt=""
            class="h-full w-full object-cover object-center brightness-[0.8]"
          />
          <div class="absolute inset-0 bg-gradient-to-b from-[var(--color-ocean-dark)]/70 via-[var(--color-ocean-dark)]/45 to-[var(--color-ocean-dark)]/80"></div>
        </div>
      }
      <main class="relative z-10 mx-auto max-w-5xl px-4 sm:px-6">
        @if (desatualizado() && v()) {
          <p role="alert" class="p-3 text-center">Não foi possível conferir o pagamento. Os valores podem estar desatualizados.
            <button class="underline" (click)="atualizar()">Tentar novamente</button>
          </p>
        }
        @switch (estado()) {
          @case ('carregando') {
            <p [class]="'py-24 text-center ' + (emSheet ? 'text-gray-600' : 'text-white/80')" role="status">Carregando voucher…</p>
          }
          @case ('erro') {
            <div class="rounded-2xl border border-red-200 bg-white p-10 text-center shadow-sm">
              <h1 class="text-xl font-semibold text-red-800">Voucher não encontrado</h1>
              <p class="mt-2 text-sm text-red-700">
                Este link é inválido ou expirou. Fale com a recepção da pousada.
              </p>
              <a routerLink="/"
                 class="mt-6 inline-block rounded-lg bg-[var(--color-ocean-dark)] px-6 py-2.5 text-sm font-medium text-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--color-ocean-dark)] focus-visible:ring-offset-2">
                Voltar ao site
              </a>
            </div>
          }
          @default {
            @if (v(); as v) {
              <article class="overflow-hidden rounded-2xl bg-white px-7 py-8 sm:px-12 sm:py-10 shadow-xl border border-[#D8E4E6] print:rounded-none print:border-0 print:shadow-none print:px-6 print:py-4">

                <!-- Cabeçalho estilo Orçamento/Proposta Espírito do Mar: Logo à esquerda + Bloco de título à direita -->
                <header class="flex flex-col sm:flex-row sm:items-center gap-6 sm:gap-10 pb-6 border-b-2 border-[#F4B55B]">
                  <div class="shrink-0 flex items-center justify-start">
                    <img
                      [src]="identidade.logo()" (error)="identidade.usarLogoPadrao()"
                      [alt]="identidade.nome()"
                      class="h-24 sm:h-28 w-auto object-contain logo-original"
                    />
                  </div>

                  <div class="min-w-0 flex-1">
                    <div class="flex flex-wrap items-center gap-2.5">
                      <p class="text-xs font-bold uppercase tracking-wider text-[#075167]">
                        Voucher de Hospedagem
                      </p>
                      <span
                        class="inline-block rounded-full px-2.5 py-0.5 text-[11px] font-bold uppercase tracking-wide
                        {{ v.reserva.status === 'Cancelada'
                          ? 'bg-red-100 text-red-800'
                          : 'bg-[#EDF4F6] text-[#075167]' }}"
                      >
                        {{ v.reserva.status }}
                      </span>
                    </div>

                    <h1 class="mt-1 text-2xl sm:text-3xl font-bold text-[#075167] leading-tight">
                      Reserva #{{ v.reserva.id }}
                      @if (v.acomodacao.nome) { · {{ v.acomodacao.nome }} }
                    </h1>

                    <p class="mt-2 text-base font-bold text-[#183D47]">
                      Para: {{ v.hospede.nome }}
                    </p>
                    <p class="mt-0.5 text-sm text-[#577079]">
                      {{ v.estabelecimento.nome ?? 'Pousada Espírito do Mar' }}
                      @if (v.estabelecimento.cnpj) { · CNPJ {{ v.estabelecimento.cnpj }} }
                    </p>
                    @for (contato of contatos(v); track $index) {
                      <p class="text-sm break-words text-[#304F59]">{{ contato }}</p>
                    }
                  </div>
                </header>

                @if (v.reserva.status === 'Cancelada') {
                  <p class="mt-5 rounded-xl bg-red-50 border border-red-200 px-5 py-3 text-sm font-semibold text-red-700" role="alert">
                    Esta reserva foi cancelada — voucher apenas para referência.
                  </p>
                }

                <!-- Caixa de Entrada / Saída / Duração em #EDF4F6 -->
                <section class="mt-6 rounded-2xl bg-[#EDF4F6] px-6 py-5 grid grid-cols-1 sm:grid-cols-3 gap-5">
                  <div>
                    <p class="text-[11px] font-bold uppercase tracking-wider text-[#577079]">Entrada</p>
                    <p class="mt-1 text-xl sm:text-2xl font-bold text-[#075167] tabular-nums">
                      {{ v.reserva.entrada | date: 'dd/MM/yyyy' }}
                    </p>
                    <p class="text-xs capitalize text-[#577079]">{{ v.reserva.entrada | date: 'EEEE' }}</p>
                  </div>
                  <div>
                    <p class="text-[11px] font-bold uppercase tracking-wider text-[#577079]">Saída</p>
                    <p class="mt-1 text-xl sm:text-2xl font-bold text-[#075167] tabular-nums">
                      {{ v.reserva.saida | date: 'dd/MM/yyyy' }}
                    </p>
                    <p class="text-xs capitalize text-[#577079]">{{ v.reserva.saida | date: 'EEEE' }}</p>
                  </div>
                  <div>
                    <p class="text-[11px] font-bold uppercase tracking-wider text-[#577079]">Duração</p>
                    <p class="mt-1 text-xl sm:text-2xl font-bold text-[#075167]">
                      {{ v.reserva.noites }} noite{{ v.reserva.noites > 1 ? 's' : '' }}
                    </p>
                    <p class="text-xs text-[#577079]">
                      Reservada em {{ v.reserva.criado_em | date: 'dd/MM/yyyy' }}
                    </p>
                  </div>
                </section>

                <!-- Linha resumo em negrito (#183D47) -->
                <p class="mt-5 text-sm sm:text-base font-bold text-[#183D47]">
                  {{ v.reserva.hospedes }} hóspede{{ v.reserva.hospedes > 1 ? 's' : '' }}
                  <span class="mx-2 text-[#577079] font-normal">|</span>
                  {{ v.acomodacao.nome ?? 'Acomodação' }}
                  @if (v.acomodacao.quarto) {
                    <span class="mx-2 text-[#577079] font-normal">|</span>
                    Quarto {{ v.acomodacao.quarto }}
                  }
                  @if (v.reserva.metodo_pagamento) {
                    <span class="mx-2 text-[#577079] font-normal">|</span>
                    {{ v.reserva.metodo_pagamento }} ({{ v.reserva.status_pagamento }})
                  }
                </p>

                <!-- Tabela de Acomodação e Hóspede com barra #075067 -->
                <section class="mt-6" aria-labelledby="v-acom">
                  <h2 id="v-acom" class="text-xs sm:text-sm font-bold uppercase tracking-wider text-[#075167] mb-2.5">
                    Acomodação e ocupação
                  </h2>

                  <div class="rounded-lg bg-[#075067] text-white px-5 py-2.5 grid grid-cols-12 text-xs sm:text-sm font-bold">
                    <span class="col-span-6 sm:col-span-7">Categoria e ocupação</span>
                    <span class="col-span-3 sm:col-span-2 text-right">Quarto</span>
                    <span class="col-span-3 text-right">Pessoas</span>
                  </div>

                  <div class="divide-y divide-[#D8E4E6] border-b border-[#D8E4E6] text-sm text-[#183D47]">
                    <div class="px-5 py-3.5 grid grid-cols-12 items-center">
                      <span class="col-span-6 sm:col-span-7 font-medium">
                        {{ v.acomodacao.nome ?? 'Suíte' }}
                        @if (v.acomodacao.early_checkin || v.acomodacao.late_checkout) {
                          <span class="block text-xs text-[#577079]">
                            @if (v.acomodacao.early_checkin) { Early check-in }
                            @if (v.acomodacao.early_checkin && v.acomodacao.late_checkout) { · }
                            @if (v.acomodacao.late_checkout) { Late check-out }
                          </span>
                        }
                      </span>
                      <span class="col-span-3 sm:col-span-2 text-right font-bold">
                        {{ v.acomodacao.quarto || 'A definir' }}
                      </span>
                      <span class="col-span-3 text-right font-bold">
                        {{ v.reserva.hospedes }}
                      </span>
                    </div>
                  </div>

                  <!-- Dados do titular em linhas limpas -->
                  <div class="mt-3 grid grid-cols-1 sm:grid-cols-2 gap-x-6 gap-y-2 text-base sm:text-lg break-words text-[#304F59] px-1">
                    <div>
                      <span class="font-semibold text-[#183D47]">Titular:</span> {{ v.hospede.nome }}
                    </div>
                    <div>
                      <span class="font-semibold text-[#183D47]">Canal:</span> {{ v.reserva.canal }}
                    </div>
                    @if (v.hospede.acompanhantes; as nomes) {
                      <div class="sm:col-span-2">
                        <span class="font-semibold text-[#183D47]">Acompanhantes:</span> {{ nomes }}
                      </div>
                    }
                  </div>

                </section>

                <!-- Card de valores em #075067 com duas colunas e divisória #448090 -->
                <section
                  aria-label="Valores da reserva"
                  class="mt-6 rounded-2xl bg-[#075067] text-white p-6 sm:p-8 grid grid-cols-1 sm:grid-cols-2 gap-6 sm:gap-8"
                >
                  <div class="sm:pr-6 sm:border-r sm:border-[#448090]">
                    <p class="text-xs font-bold uppercase tracking-wider text-[#CDE2E7]">
                      Valor da diária média
                    </p>
                    <p class="mt-1 text-3xl sm:text-4xl font-bold text-white tabular-nums">
                      {{ v.valores.diaria_media | currency: 'BRL' }}
                    </p>

                    <p class="mt-4 text-xs text-[#CDE2E7]">
                      {{ v.reserva.status_pagamento }} · {{ percentual(v) }} do total pago
                    </p>
                    <p class="mt-0.5 text-xl sm:text-2xl font-bold text-white tabular-nums">
                      {{ v.valores.total_pago | currency: 'BRL' }}
                    </p>
                  </div>

                  <div class="flex flex-col justify-between">
                    <div>
                      <p class="text-xs font-bold uppercase tracking-wider text-[#CDE2E7]">
                        Total da reserva
                      </p>
                      <p class="mt-1 text-3xl sm:text-4xl font-bold text-white tabular-nums">
                        {{ v.valores.total_reserva | currency: 'BRL' }}
                      </p>
                    </div>

                    <div class="mt-4 space-y-2 text-base sm:text-lg text-white">
                      <p class="text-white font-medium">
                        {{ v.valores.noites }} noite{{ v.valores.noites > 1 ? 's' : '' }} × {{ v.valores.diaria_media | currency: 'BRL' }}
                        @if (v.valores.taxas_horario > 0) { + {{ v.valores.taxas_horario | currency: 'BRL' }} (horário) }
                        @if (v.valores.extras > 0) { + {{ v.valores.extras | currency: 'BRL' }} (extras) }
                        @if (v.valores.desconto > 0) { − {{ v.valores.desconto | currency: 'BRL' }} (desconto) }
                      </p>
                      @if (v.valores.saldo > 0) {
                        <p class="text-lg sm:text-xl font-bold text-[#FFD287]">
                          Saldo restante: {{ v.valores.saldo | currency: 'BRL' }}
                        </p>
                      } @else {
                        <p class="text-[#CDE2E7]">
                          Reserva quitada · Sem saldo pendente.
                        </p>
                      }
                    </div>
                  </div>
                </section>

                <!-- Café da manhã e horários -->
                <section class="mt-6">
                  <h2 class="text-xs sm:text-sm font-bold uppercase tracking-wider text-[#075167]">
                    Café da manhã e horários
                  </h2>
                  <p class="mt-1.5 text-sm text-[#577079] leading-relaxed">
                    Check-in a partir das {{ v.condicoes.checkin || hotelConfig.checkInLabel }} · Check-out até as {{ v.condicoes.checkout || hotelConfig.checkOutLabel }}.
                    @if (v.condicoes.cafe) {
                      Café da manhã: {{ v.condicoes.cafe }}.
                    }
                  </p>
                </section>

                <!-- Condições da reserva -->
                <section class="mt-5">
                  <h2 class="text-xs sm:text-sm font-bold uppercase tracking-wider text-[#075167]">
                    Condições da reserva
                  </h2>
                  <div class="mt-1.5 space-y-1 text-sm text-[#577079] leading-relaxed">
                    @for (texto of condicoesPublicas(v); track $index) {
                      <p class="whitespace-pre-line break-words mb-3">{{ texto }}</p>
                    }
                  </div>
                </section>

                <section class="mt-5 rounded-xl bg-[#f2f7f8] p-4 text-[#183D47] print:hidden" aria-label="Solicitações">
                  @if (protocolo(); as numero) {
                    <p role="status">Recebemos sua solicitação para a reserva #{{ v.reserva.id }}. Guarde o protocolo <strong>{{ numero }}</strong>. A recepção acompanhará o pedido.</p>
                  } @else if (pedido()) {
                    <p class="font-bold">{{ pedido() === 'arrependimento' ? 'Exercer o direito de arrependimento' : 'Solicitar cancelamento' }} · Reserva #{{ v.reserva.id }}</p>
                    <p class="mt-2">O pedido será registrado para esta reserva. O envio não libera o quarto nem processa estorno automático.</p>
                    <div class="mt-3 flex flex-wrap gap-3">
                      <button type="button" class="rounded-lg bg-[#075167] px-4 py-2 text-white" [disabled]="enviando()" (click)="solicitar()">{{ enviando() ? 'Registrando…' : 'Confirmar solicitação' }}</button>
                      <button type="button" class="p-2 underline" [disabled]="enviando()" (click)="pedido.set(null)">Voltar</button>
                    </div>
                    @if (erroPedido()) {
                      <p role="alert">Não foi possível confirmar o registro. Entre em contato com a recepção para conferir o pedido.</p>
                    }
                  } @else {
                    <div class="flex flex-wrap gap-4">
                      <button type="button" class="font-semibold underline" (click)="pedido.set('arrependimento')">Exercer direito de arrependimento</button>
                      <button type="button" class="font-semibold underline" (click)="pedido.set('cancelamento')">Solicitar cancelamento</button>
                    </div>
                  }
                </section>

                <!-- Rodapé institucional com linha #D8E4E6 -->
                <footer class="mt-8 pt-4 border-t border-[#D8E4E6] flex flex-wrap items-center justify-between gap-3 text-xs">
                  <div class="font-bold uppercase tracking-wider text-[#075167]">
                    {{ v.estabelecimento.nome ?? 'Pousada Espírito do Mar' }}
                    @if (v.estabelecimento.telefone || v.estabelecimento.celular) {
                      <span class="font-normal normal-case text-[#577079] ml-2">
                        · {{ v.estabelecimento.telefone ?? v.estabelecimento.celular }}
                      </span>
                    }
                  </div>
                  <div class="text-[#577079]">
                    Voucher de hospedagem | #{{ v.reserva.id }}
                  </div>
                </footer>
              </article>

              @if (!emSheet) {
                <div class="mt-6 flex justify-center gap-3 print:hidden">
                  <button type="button"
                          class="rounded-lg bg-[var(--color-ocean-dark)] px-6 py-2.5 text-sm font-medium text-white hover:bg-[#043d4f] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--color-ocean-dark)] focus-visible:ring-offset-2"
                          (click)="imprimir()">
                    Imprimir voucher
                  </button>
                  <a routerLink="/"
                     class="rounded-lg border border-[var(--color-ocean-dark)]/20 bg-white px-6 py-2.5 text-sm font-medium text-[var(--color-ocean-dark)] hover:bg-gray-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--color-ocean-dark)] focus-visible:ring-offset-2">
                    Voltar ao site
                  </a>
                </div>
              }
            }
          }
        }
      </main>
    </div>
  `,
  // Voucher "deitado": paisagem na impressão também (A4 landscape).
  styles: `
    article {
      -webkit-print-color-adjust: exact;
      print-color-adjust: exact;
    }
    @media print {
      @page {
        size: A4 portrait;
        margin: 10mm;
      }
    }
  `,
})
export class VoucherComponent implements OnInit {
  protected readonly hotelConfig = HOTEL_CONFIG;
  protected readonly identidade = inject(IdentidadeVisualService);
  private readonly route = inject(ActivatedRoute, { optional: true });
  private readonly sheetRef = inject(MatBottomSheetRef<VoucherComponent>, { optional: true });
  private readonly sheetToken = inject<string>(MAT_BOTTOM_SHEET_DATA, { optional: true });
  private readonly guest = inject(GuestService);
  private readonly seo = inject(SeoService);
  private readonly meta = inject(Meta);

  protected readonly emSheet = !!this.sheetRef;
  protected readonly estado = signal<Estado>('carregando');
  protected readonly v = signal<VoucherInfo | null>(null);

  protected contatos(v: VoucherInfo): string[] {
    const e = v.estabelecimento;
    return [e.endereco || HOTEL_CONFIG.address.fullFormatted, [
      e.email, e.telefone || HOTEL_CONFIG.phone, e.celular || (HOTEL_CONFIG.whatsapp ? 'WhatsApp +' + HOTEL_CONFIG.whatsapp : ''),
    ].filter(Boolean).join(' · ')];
  }

  protected condicoesPublicas(v: VoucherInfo): string[] {
    return [...(v.condicoes.pagamento ?? []), ...(v.condicoes.orientacoes ?? [])];
  }

  private readonly destroyRef = inject(DestroyRef);
  protected readonly protocolo = signal('');
  protected readonly pedido = signal<'cancelamento' | 'arrependimento' | null>(null);
  protected readonly enviando = signal(false);
  protected readonly erroPedido = signal(false);

  protected async solicitar(): Promise<void> {
    if (!this.pedido() || this.enviando() || this.protocolo()) return;
    this.enviando.set(true);
    this.erroPedido.set(false);
    try {
      const retorno = await firstValueFrom(this.guest.pedidoVoucher(this.token, this.pedido() === 'arrependimento').pipe(timeout(25000)));
      if (!retorno.protocolo) throw Error('Protocolo ausente');
      this.protocolo.set(retorno.protocolo);
    } catch {
      this.erroPedido.set(true);
    } finally {
      this.enviando.set(false);
    }
  }

  private token = '';
  private consulta?: Promise<VoucherInfo | null>;
  protected readonly desatualizado = signal(false);

  protected percentual(v: VoucherInfo): string {
    const total = Math.round(Number(v.valores.total_reserva) * 100);
    const pago = Math.round(Number(v.valores.total_pago) * 100);
    const pct = total > 0 && pago < total ? Math.min(99.99, Math.floor(pago * 10000 / total) / 100) : 100;
    return pct.toLocaleString('pt-BR') + '%';
  }

  protected atualizar(): Promise<VoucherInfo | null> {
    if (this.consulta) return this.consulta;
    this.consulta = firstValueFrom(this.guest.voucher(this.token).pipe(timeout(15000)))
      .then(v => {
        this.v.set(v);
        this.estado.set('ok');
        this.desatualizado.set(false);
        return v;
      }).catch(() => {
        if (!this.v()) this.estado.set('erro');
        this.desatualizado.set(true);
        return null;
      }).finally(() => { this.consulta = undefined; });
    return this.consulta;
  }

  ngOnInit(): void {
    if (!this.emSheet) {
      this.seo.updateSeo({ title: 'Voucher da reserva', description: 'Documento da sua reserva' });
      this.meta.updateTag({ name: 'robots', content: 'noindex' });
    }
    const token = this.sheetToken || tokenDoLink(this.route);
    if (!token) {
      this.estado.set('erro');
      return;
    }
    this.token = token;
    void this.atualizar();
    if (typeof document !== 'undefined') {
      merge(timer(30000, 30000), fromEvent(document, 'visibilitychange')).pipe(
        filter(() => !document.hidden),
        takeUntilDestroyed(this.destroyRef),
      ).subscribe(() => void this.atualizar());
    }
  }

  fechar(): void {
    this.sheetRef?.dismiss();
  }

  async imprimir(): Promise<void> {
    if (!this.v() || typeof window === 'undefined') {
      return;
    }
    const leitor = window.open('', '_blank');
    if (leitor) leitor.opener = null;
    const dados = await this.atualizar();
    if (!dados) {
      leitor?.close();
      return;
    }
    const marca = this.identidade.configuracao();
    const logo = this.identidade.logoPersonalizada()
      ? await carregarLogoPdf(this.identidade.logo())
      : null;
    const primaria = corPdf(marca?.primaria, '#054054');
    const secundaria = corPdf(marca?.secundaria, '#1a6f8a');
    const destaque = corPdf(marca?.destaque, '#efc372');
    const superficie = corPdf(marca?.aparencia?.fundo_cartoes, '#eef5f6', 0.13);
    const borda = corPdf(marca?.aparencia?.borda_cartoes, '#d9e4e7');

    const escPdf = (s: unknown): string => {
      const txt = String(s ?? '');
      let out = '';
      for (let i = 0; i < txt.length; i++) {
        const code = txt.charCodeAt(i);
        const ch = txt[i];
        if (code === 40 || code === 41 || code === 92) {
          out += '\\' + ch;
        } else if (code >= 0x20 && code <= 0x7e) {
          out += ch;
        } else if (code === 0x2013) {
          out += '\\226';
        } else if (code === 0x2014) {
          out += '\\227';
        } else if (code === 0x2022) {
          out += '\\225';
        } else if (code >= 0xa0 && code <= 0xff) {
          out += '\\' + code.toString(8).padStart(3, '0');
        } else {
          out += ' ';
        }
      }
      return out;
    };

    const brl = (v: number): string =>
      new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' }).format(v ?? 0);

    const fmtData = (iso: string): string => {
      const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(iso ?? '');
      return m ? `${m[3]}/${m[2]}/${m[1]}` : String(iso ?? '');
    };

    const pousada = marca?.nome || dados.estabelecimento.nome || this.identidade.nome();
    const cnpj = dados.estabelecimento.cnpj ? `CNPJ ${dados.estabelecimento.cnpj}` : '';
    const acomNome = dados.acomodacao.nome ?? 'Acomodação';
    const quartoNum = dados.acomodacao.quarto || 'A definir';
    const noitesTxt = `${dados.reserva.noites} noite${dados.reserva.noites > 1 ? 's' : ''}`;
    const hospTxt = `${dados.reserva.hospedes} hóspede${dados.reserva.hospedes > 1 ? 's' : ''}`;
    const pagTxt = dados.reserva.metodo_pagamento
      ? `${dados.reserva.metodo_pagamento} (${dados.reserva.status_pagamento})`
      : dados.reserva.status_pagamento;

    const partesTitular: string[] = [`Titular: ${dados.hospede.nome}`];
    // A4 em pontos. Arial tem métricas próximas às da Helvetica do PDF.
    const medida = document.createElement('canvas').getContext('2d');
    const quebrar = (texto: string, largura: number, tamanho: number): string[] => {
      if (medida) medida.font = tamanho + 'px Arial';
      const linhas: string[] = [];
      let linha = '';
      for (const ch of texto.replace(/\s+/g, ' ').trim()) {
        const proxima = linha + ch;
        if ((medida?.measureText(proxima).width ?? proxima.length * tamanho) > largura) {
          const corte = linha.lastIndexOf(' ');
          linhas.push(corte > 0 ? linha.slice(0, corte) : linha);
          linha = corte > 0 ? linha.slice(corte + 1) : '';
        }
        linha = (linha + ch).trimStart();
      }
      if (linha) linhas.push(linha);
      return linhas;
    };

    const extrasPartes: string[] = [`${noitesTxt} × ${brl(dados.valores.diaria_media)}`];
    if (dados.valores.taxas_horario > 0) extrasPartes.push(`+ ${brl(dados.valores.taxas_horario)} (horário)`);
    if (dados.valores.extras > 0) extrasPartes.push(`+ ${brl(dados.valores.extras)} (extras)`);
    if (dados.valores.desconto > 0) extrasPartes.push(`- ${brl(dados.valores.desconto)} (desconto)`);

    const saldoLinha =
      dados.valores.saldo > 0
        ? `Saldo restante: ${brl(dados.valores.saldo)}`
        : 'Reserva quitada · Saldo zero';

    const cafeTxt = [
      `Check-in a partir das ${dados.condicoes.checkin || HOTEL_CONFIG.checkInLabel} · Check-out até as ${dados.condicoes.checkout || HOTEL_CONFIG.checkOutLabel}.`,
      dados.condicoes.cafe ? `Café da manhã: ${dados.condicoes.cafe}.` : 'Café da manhã conforme a oferta.',
    ]
      .filter(Boolean)
      .join(' ');

    const condLines = [...this.contatos(dados), 'Consulte as condições e os pagamentos na página seguinte.']
      .flatMap(t => quebrar(t, 490, 10));
    const condCmds = condLines.slice(0, 4)
      .map((l, idx) => `BT 1 0 0 1 42 ${144 - idx * 15} Tm /F1 10 Tf (${escPdf(l)}) Tj ET`)
      .join('\n');

    const tituloFull = `Reserva #${dados.reserva.id} · ${acomNome}`;
    const tituloSize = tituloFull.length <= 27 ? 22 : tituloFull.length <= 33 ? 18 : 15;
    const tituloDoc =
      tituloFull.length <= 41 ? tituloFull : `${tituloFull.slice(0, 40).trimEnd()}…`;
    const resumoLinha = `${hospTxt}  |  ${acomNome}  |  Quarto ${quartoNum}  |  ${pagTxt}`;

    const linhas = quebrar(partesTitular.join(' · '), 498, 12);
    if (dados.hospede.acompanhantes) {
      linhas.push(...quebrar('Acompanhantes: ' + dados.hospede.acompanhantes, 498, 12));
    }
    const resumo = linhas.slice(0, 3);
    const detalhes = quebrar(extrasPartes.join(' '), 202, 12);
    const adicionais = [
      'Reserva #' + dados.reserva.id + ' · ' + dados.reserva.status + ' · ' + fmtData(dados.reserva.entrada) + ' a ' + fmtData(dados.reserva.saida),
      ...quebrar(dados.estabelecimento.nome || pousada, 498, 12),
      ...(cnpj ? [cnpj] : []),
      ...this.contatos(dados).flatMap(t => quebrar(t, 498, 12)),
      ...linhas.slice(3),
      '',
      'Condições da reserva',
      ...this.condicoesPublicas(dados).flatMap(t => [...quebrar(t, 498, 12), '']),
    ];
    if (detalhes.length > 3) adicionais.push(...quebrar('Diárias e ajustes: ' + extrasPartes.join(' '), 498, 12));
    const anexos: string[][] = [];
    for (let i = 0; i < adicionais.length; i += 44) anexos.push(adicionais.slice(i, i + 44));
    const stream = [
      '1 0 0 1 0 0 cm',
      'q',
      logo ? logo.posicao : '155 0 0 155 33 689 cm',
      '/Logo Do',
      'Q',
      `${secundaria} rg`,
      `BT 1 0 0 1 222 793 Tm /F2 9 Tf (${escPdf(`VOUCHER DE HOSPEDAGEM · ${dados.reserva.status.toUpperCase()}`)}) Tj ET`,
      `BT 1 0 0 1 222 760 Tm /F2 ${tituloSize} Tf (${escPdf(tituloDoc)}) Tj ET`,
      '.094118 .239216 .278431 rg',
      `BT 1 0 0 1 222 732 Tm /F2 12 Tf (${escPdf(`Para: ${dados.hospede.nome}`)}) Tj ET`,
      '.341176 .439216 .47451 rg',
      `BT 1 0 0 1 222 715 Tm /F1 ${Math.min(10, 321 / (pousada.length * 0.65)).toFixed(1)} Tf (${escPdf(pousada)}) Tj ET`,
      cnpj ? `BT 1 0 0 1 222 704 Tm /F1 8 Tf (${escPdf(cnpj)}) Tj ET` : '',
      `${destaque} RG`,
      '2 w',
      'n 42 694 m 553.2756 694 l S',
      `${superficie} rg`,
      'n 51 615 m 544.2756 615 l 549.2508 615 553.2756 619.0248 553.2756 624 c 553.2756 665 l 553.2756 669.9752 549.2508 674 544.2756 674 c 51 674 l 46.0248 674 42 669.9752 42 665 c 42 624 l 42 619.0248 46.0248 615 51 615 c h f*',
      '.341176 .439216 .47451 rg',
      `BT 1 0 0 1 58 653 Tm /F2 8.5 Tf (${escPdf('ENTRADA')}) Tj ET`,
      `BT 1 0 0 1 228.4252 653 Tm /F2 8.5 Tf (${escPdf('SAÍDA')}) Tj ET`,
      `BT 1 0 0 1 398.8504 653 Tm /F2 8.5 Tf (${escPdf('DURAÇÃO')}) Tj ET`,
      `${primaria} rg`,
      `BT 1 0 0 1 58 631 Tm /F2 15 Tf (${escPdf(fmtData(dados.reserva.entrada))}) Tj ET`,
      `BT 1 0 0 1 228.4252 631 Tm /F2 15 Tf (${escPdf(fmtData(dados.reserva.saida))}) Tj ET`,
      `BT 1 0 0 1 398.8504 631 Tm /F2 15 Tf (${escPdf(noitesTxt)}) Tj ET`,
      '.094118 .239216 .278431 rg',
      `BT 1 0 0 1 42 591 Tm /F2 11 Tf (${escPdf(resumoLinha)}) Tj ET`,
      `${secundaria} rg`,
      `BT 1 0 0 1 42 555 Tm /F2 10 Tf (${escPdf('ACOMODAÇÃO E OCUPAÇÃO')}) Tj ET`,
      'n 47 514 m 548.2756 514 l 551.0396 514 553.2756 516.236 553.2756 519 c 553.2756 535 l 553.2756 537.764 551.0396 540 548.2756 540 c 47 540 l 44.236 540 42 537.764 42 535 c 42 519 l 42 516.236 44.236 514 47 514 c h f*',
      '1 1 1 rg',
      `BT 1 0 0 1 55 523 Tm /F2 10 Tf (${escPdf('Categoria e ocupação')}) Tj ET`,
      `BT 1 0 0 1 402.9357 523 Tm /F2 10 Tf (${escPdf('Quarto')}) Tj ET`,
      `BT 1 0 0 1 496.6897 523 Tm /F2 10 Tf (${escPdf('Pessoas')}) Tj ET`,
      '.094118 .239216 .278431 rg',
      `BT 1 0 0 1 55 486 Tm /F1 11 Tf (${escPdf(acomNome)}) Tj ET`,
      `BT 1 0 0 1 430 486 Tm /F2 11 Tf (${escPdf(String(quartoNum))}) Tj ET`,
      `BT 1 0 0 1 531 486 Tm /F2 11 Tf (${escPdf(String(dados.reserva.hospedes))}) Tj ET`,
      `${borda} RG`,
      '.5 w',
      'n 42 476 m 553.2756 476 l S',
      '.341176 .439216 .47451 rg',
      ...resumo.map((linha, i) =>
        `BT 1 0 0 1 42 ${460 - i * 16} Tm /F1 12 Tf (${escPdf(linha)}) Tj ET`),
      `${primaria} rg`,
      'n 51 284 m 544.2756 284 l 549.2508 284 553.2756 288.0248 553.2756 293 c 553.2756 410 l 553.2756 414.9752 549.2508 419 544.2756 419 c 51 419 l 46.0248 419 42 414.9752 42 410 c 42 293 l 42 288.0248 46.0248 284 51 284 c h f*',
      '1 1 1 rg',
      `BT 1 0 0 1 61 395 Tm /F2 8.5 Tf (${escPdf('VALOR DA DIÁRIA MÉDIA')}) Tj ET`,
      '1 1 1 rg',
      `BT 1 0 0 1 61 367 Tm /F2 25 Tf (${escPdf(brl(dados.valores.diaria_media))}) Tj ET`,
      '1 1 1 rg',
      `BT 1 0 0 1 61 342 Tm /F1 9.5 Tf (${escPdf(`${dados.reserva.status_pagamento} | ${this.percentual(dados)} do total pago`)}) Tj ET`,
      '1 1 1 rg',
      `BT 1 0 0 1 61 320 Tm /F2 17 Tf (${escPdf(brl(dados.valores.total_pago))}) Tj ET`,
      `${borda} RG`,
      'n 307 304 m 307 398 l S',
      '1 1 1 rg',
      `BT 1 0 0 1 328 395 Tm /F2 9 Tf (${escPdf('TOTAL DA RESERVA')}) Tj ET`,
      '1 1 1 rg',
      `BT 1 0 0 1 328 359 Tm /F2 25 Tf (${escPdf(brl(dados.valores.total_reserva))}) Tj ET`,
      ...(detalhes.length > 3 ? [extrasPartes[0], 'Ajustes na página seguinte'] : detalhes).map((linha, i) =>
        `BT 1 0 0 1 328 ${341 - i * 14} Tm /F1 12 Tf (${escPdf(linha)}) Tj ET`),
      '1 1 1 rg',
      `BT 1 0 0 1 328 295 Tm /F2 12 Tf (${escPdf(saldoLinha)}) Tj ET`,
      `${secundaria} rg`,
      `BT 1 0 0 1 42 246 Tm /F2 10 Tf (${escPdf('CAFÉ DA MANHÃ E HORÁRIOS')}) Tj ET`,
      '.341176 .439216 .47451 rg',
      ...quebrar(cafeTxt, 490, 10).slice(0,3).map((linha,i) =>
        `BT 1 0 0 1 42 ${226-i*14} Tm /F1 10 Tf (${escPdf(linha)}) Tj ET`),
      `${secundaria} rg`,
      `BT 1 0 0 1 42 167 Tm /F2 10 Tf (${escPdf('ATENDIMENTO E CONDIÇÕES')}) Tj ET`,
      '.341176 .439216 .47451 rg',
      condCmds,
      `${borda} RG`,
      'n 42 70 m 553.2756 70 l S',
      `${primaria} rg`,
      `BT 1 0 0 1 42 51 Tm /F2 ${Math.min(9, 370 / (pousada.length * 0.68)).toFixed(1)} Tf (${escPdf(pousada.toUpperCase())}) Tj ET`,
      '.341176 .439216 .47451 rg',
      `BT 1 0 0 1 429.1582 51 Tm /F1 8.5 Tf (${escPdf('Voucher de hospedagem | 1/' + (1 + anexos.length))}) Tj ET`,
    ].join('\n');

    const objs = [
      '<< /Type /Catalog /Pages 2 0 R >>',
      `<< /Type /Pages /Kids [5 0 R ${anexos.map((_, i) => `${9 + i * 2} 0 R`).join(' ')}] /Count ${1 + anexos.length} >>`,
      logo?.objeto ?? `<< /Type /XObject /Subtype /Image /Width 1081 /Height 1080 /ColorSpace /DeviceRGB /BitsPerComponent 8 /SMask 4 0 R /Filter [/ASCII85Decode /FlateDecode] /Length ${LOGO_RGB_A85.length} >>\nstream\n${LOGO_RGB_A85}\nendstream`,
      logo ? 'null' : `<< /Type /XObject /Subtype /Image /Width 1081 /Height 1080 /ColorSpace /DeviceGray /Decode [0 1] /BitsPerComponent 8 /Filter [/ASCII85Decode /FlateDecode] /Length ${LOGO_MASK_A85.length} >>\nstream\n${LOGO_MASK_A85}\nendstream`,
      '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595.2756 841.8898] /Resources << /Font << /F1 6 0 R /F2 7 0 R >> /XObject << /Logo 3 0 R >> >> /Contents 8 0 R >>',
      '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>',
      '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold /Encoding /WinAnsiEncoding >>',
      `<< /Length ${stream.length} >>\nstream\n${stream}\nendstream`,
    ];

    anexos.forEach((pagina, i) => {
      const conteudo = [
        `BT 1 0 0 1 42 790 Tm /F2 12 Tf (Voucher | ${i + 2}/${1 + anexos.length}) Tj ET`,
        ...pagina.map((linha, j) =>
          `BT 1 0 0 1 42 ${760 - j * 16} Tm /F1 12 Tf (${escPdf(linha)}) Tj ET`),
      ].join('\n');
      objs.push(
        `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595.2756 841.8898] /Resources << /Font << /F1 6 0 R /F2 7 0 R >> >> /Contents ${10 + i * 2} 0 R >>`,
        `<< /Length ${conteudo.length} >>\nstream\n${conteudo}\nendstream`,
      );
    });

    let pdf = '%PDF-1.4\n';
    const offsets: number[] = [0];
    for (let i = 0; i < objs.length; i++) {
      offsets.push(pdf.length);
      pdf += `${i + 1} 0 obj\n${objs[i]}\nendobj\n`;
    }
    const xrefPos = pdf.length;
    pdf += `xref\n0 ${objs.length + 1}\n0000000000 65535 f \n`;
    for (let i = 1; i < offsets.length; i++) {
      pdf += `${String(offsets[i]).padStart(10, '0')} 00000 n \n`;
    }
    pdf += `trailer\n<< /Size ${objs.length + 1} /Root 1 0 R >>\nstartxref\n${xrefPos}\n%%EOF\n`;

    const bytes = new Uint8Array(pdf.length);
    for (let i = 0; i < pdf.length; i++) {
      bytes[i] = pdf.charCodeAt(i) & 0xff;
    }
    const blob = new Blob([bytes], { type: 'application/pdf' });
    const url = URL.createObjectURL(blob);
    if (leitor && !leitor.closed) {
      leitor.location.href = url;
    } else {
      const a = document.createElement('a');
      a.href = url;
      a.download = `Voucher-Reserva-${dados.reserva.id}.pdf`;
      a.click();
    }
    setTimeout(() => URL.revokeObjectURL(url), 60_000);
  }
}

function corPdf(cor: string | null | undefined, padrao: string, intensidade = 1): string {
  const personalizada = cor && /^#[0-9a-f]{6}$/i.test(cor) ? cor : null;
  return [1, 3, 5].map((i) => {
    const canal = Number.parseInt((personalizada ?? padrao).slice(i, i + 2), 16) / 255;
    return (1 - (1 - canal) * (personalizada ? intensidade : 1)).toFixed(4);
  }).join(' ');
}

async function carregarLogoPdf(url: string): Promise<{ objeto: string; posicao: string } | null> {
  const imagem = new Image();
  imagem.crossOrigin = 'anonymous';
  imagem.src = url;
  let temporizador: ReturnType<typeof setTimeout> | undefined;
  try {
    const carregou = await Promise.race([
      imagem.decode().then(() => true),
      new Promise<false>((resolve) => { temporizador = setTimeout(() => resolve(false), 1800); }),
    ]);
    if (!carregou || !imagem.naturalWidth || !imagem.naturalHeight) return null;
    const escala = Math.min(1, 480 / Math.max(imagem.naturalWidth, imagem.naturalHeight));
    const canvas = document.createElement('canvas');
    canvas.width = Math.max(1, Math.round(imagem.naturalWidth * escala));
    canvas.height = Math.max(1, Math.round(imagem.naturalHeight * escala));
    const contexto = canvas.getContext('2d');
    if (!contexto) return null;
    contexto.fillStyle = '#ffffff';
    contexto.fillRect(0, 0, canvas.width, canvas.height);
    contexto.drawImage(imagem, 0, 0, canvas.width, canvas.height);
    const jpeg = atob(canvas.toDataURL('image/jpeg', 0.88).split(',')[1]);
    const fator = Math.min(145 / canvas.width, 95 / canvas.height);
    const w = canvas.width * fator;
    const h = canvas.height * fator;
    return {
      objeto: `<< /Type /XObject /Subtype /Image /Width ${canvas.width} /Height ${canvas.height} /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length ${jpeg.length} >>\nstream\n${jpeg}\nendstream`,
      posicao: `${w.toFixed(2)} 0 0 ${h.toFixed(2)} ${(42 + (145 - w) / 2).toFixed(2)} ${(704 + (95 - h) / 2).toFixed(2)} cm`,
    };
  } catch {
    return null;
  } finally {
    clearTimeout(temporizador);
  }
}

const LOGO_RGB_A85 = "Gb\"-Vc)[Ad]eB/KLA0P]Bl8tpm%OF^cd(GY`!NrccQL<%HQ(@NCZ#<g`&Lj$%q7*;!tfgOTHHRRO!R=BU^/4f#n(0P&Li_o8?kU8j2`>_[,GQ]Xad0Y=\"75C4S@4qrpolh398/-f7)S\"mIdTheo*^\"$31&+zzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzz!!\"]MHOh0HnVqbQruO4DpA1>l>osOV!5QhW#<OTOqUV8<YqNNJ?[b-n9Di;O`ruGCN6o<55Bu^XGGE.WGl,G$A*5LN]Q#IfM^+V-Qd*uOC@NraIWM^;@g2o57doE'CX9cnqGR0Gp;3kK70\\V0Z8ulDi96$JYE,oOPApR&!(r&<Z8Sr2A&qP[M>qee=7/4rfE_ib!)TF],&;s,QKEM<(Y!)oQ\"Y*.38*]0!!!!DF7I8Pk?`H\\5HrApHKCrf(LDM_Q*BuKmQCLBo6G\\)lbg,Ip[UD(mGV\\JeplfK1\\6rZo%dAQT,Rb1I..&eSHpJ9Bk9K[.jqGejGEojp\">9l7#\"if\\GPeI9&)Q.IG?gVg>>[(95EqlJ91CsP\\;+frFm6LUnk/s%0-CWo(Ip()q.EJl]mZ7d[[SF:M!pGOlYh(,7?X3lpsNs^Ra6=Af`Ch@P5;2LDh%F(1FrUr5jul8cSiJW5rMR[)#B6.*N(&^1I2,/@4;uB4E7TO-6l3?d]oMi<943g+@1==Lq'SF-00<h*1H/Le634U=FF5s(pcXfuu1m\"TX'VCoe$lXlS0kR8)mk[_S^9][39oHN.g7bHiMm?/He*!!_fNQ\"rf8K1RT8PF[&]ms[A<3k=`lpRtt#mJ?o#Ylt,Xm9RJJ\\,'X>0rL<4k_XO^4gs-0UJ<QE!6%CLf_>@M(\":=HC4`:i-RO$pdSB7\\pt:eMG<]+@)$$<sOTI/l\\@'u'r2(9'Nt7dBqt>l1-a-cZr0N:T-!m:_1TJFg\"\"<30g\"#8oHf<6&:lG#A!!#a)Icp.(o9Tq,4n7MNmhVEk'jhh1^*QZEUmO&!Jrdj7No@O8?J5)P#:Vo<?b/#>^$Hu;4T+P:htB+Qgjji^ht`6`F)1ZE`N`QX\\U!!&0E?VA76K7Mn8S'>l&5?`_FqOXe)N)SgHij*N?9'AUWU,0s75IX>-u_'6A`AEpE];s!,6^^e>u]d6E#0Sot>6eW/PL9ZN(!T,(H6'MCj/Rqqh>q&k#+cs4,Mha=.j*fgj>&i_XD)h=C7Q8kLE$82>uM:U?$3T1,,Bp5:Xa$ils3lZ_bds#aaZF.\">6H5ntg[bd^D](U_\\CAjY,(7j=8%&gT]50\\]$c/XlRIQXK*]kIc7qs`$78[Q!jf&-W1<7FZTfmE4-NT2QaUm4JN[2`CVU8-J[TYN[Z9PX.H/@jP\"1J9>pB>A/&_^9MC!<AS86=sA*%UW)/PoA9.U_[C=qLMX')b.A`]YTG2G%P+0arWD0iW`Nc!30fXZg9i\"pu79;eW7&nZkB9Ab69Gp_-rQMie``j2jt2c1`'@)Z2amSV!6*$I>$_CQ\"u!o=P;MEBJmqKM>++_NLlC,Cp^%48RgS\\A,u\\'ZK<pcF\"b5tp5+u5Nii.1OGg6c'e<('m`gW82=S/i\\OQ7<o%dB.DP*nVW+B#hq\">SL$36_7%:thA?@AkH!Npk>Io,1AZqq+rn[G.B44buD]sEC_oqtM+q:+g\"6k\"Hfot>\\#jeH$%Wc&:G:sm6$\\\"]]>,\\nK13HXP&kl[u+CaF[/NE9pfUkp!WMOau6dm.N5/RoAp!!'G>.A2NG9\\-XC5c\"i,f<qgDF\"b5T`9*>k<V(@8H:YBT/4/TR\\hf8[!WZ&%m=i\">>K!7VC[GomCo-\"-oehJgkRsBHePEM$e+KhU&Qf#5$B\"1Hf9f\"CEK/rc7S[:#2P3!1='F:(n8Ku2Xfda@X6!pkoftY8m]0KuKK=:r&Qf#5$G(KB<kSmnCIp$pT/aCE=lleC(/mk0M4\\,E>0Ri.<t?agi>Al32TcV6!!!@`/9'tRV&!+8'ML%K\"nhEY-a-d%>15t7V0Al>V7N!K[\\NA@8a=HN/<=ZipH/EU'U/q@2nFsE86UjXZM6$KhZ\"_tV>C%W'\"bj$3i/+.=3jpB=>)m&]0!?a//8EDSs;/K=9&>Y4*fpk'=E`s/$^P_d^6Bg0YcU:p=ns<)'.+oa(q(.AY.6#<NfFDH,i\\S!!$66s'Va]ZGt5(oZG/\\`n0\\7?2^q5gqLpl/pQB:DP*mb]uNY)e+<Odq^R0YniK=u!!'IX`/aPRJF\\3Rg&bi*(fd<Zk*7^64&q0eIfJrJO>9hn04Usm=Q8'u56([0e=0V#V/h%9Z1F=I*R389@!@marCh9WR%%s6Eq=POJ[mTe#6;P#dA;?i`6#[t&&7nZ]CXUlEr5d7>kO-;lm]0E^-q]n87B3fSOa`s\"3^+d2pDR0!*FC%k_\\\"lak@M=,\\PLsm/nl.UPb.\"]lnV\"9F3Ks$ij[8`<GVI>Q-I`H3[J/('30!MU(TF[9ddkXO8#Qe,(5:rFskr!!(A!fC.L3@:.)=\\Z=QP*E]9aWi5>S=V4b.QSj5:of\\#4!<AFuIH\"e4RmM!d&2as!</`;=j&\"RlDa,lm=H)>B!3GtdRsReT1=k<&f%4!Yq6?6a&q*EFBiCeIG<[^he%J6`!+8g%JL*NKXPIB_SZ\";J40K2/9h6SIXBko-W(D&]-\"k3>`>c9ILaojBTR!jYpK-6&[sH#86i_a;9a$c,_47-\"bJ;9_W:IhY(fiB?VV)$:mH9*>ncJm5&qQn97JAfhXOK#0Z8&@Aq<k:R[luX\\L(9H=%qb/=!$FqqMn/u5Ti5T*?iSdS9Bgq*+'@25<M3P.Q:o^4gV**R5sPF##S,8@T=5(TWR\\;jr<ogC[JCQsQ.+NmlD;;ekEnP24M#rQ4r;UMHN8SJ+tkdac,uC1/:TW!3G>!>.djPS0@e$!K<:En0CmN8j'<`d!5NF<7\\ke7TLSS7dkF;iO82!]4+A]nCpikAdIfSFRnG94F26q=<8p,Bgq6rm@9?,1YO#S?;e7W_TM>/&lpQmtHJ3]V*\\KCWnA;5E`V7A&jD;97ea^Qc2A&qiQ]jheRfCu!paR_lQ?.g>Po3mg]jG>)!2*3:76btpd_>H?W&X)l/%NSKa6QeEF/``!b%b/Z61b*j3Mjk/'ic*Lg$m.mPJM./l2%=ZJ?cY6kAKq3)]H'(MCn?3F*:s8;/qtu@%^U1CO6R5Xt^'q:s=fL?$LFk[.<^m,:8$D!7dp!d_l,XnJ4@fd&F?3S\"$Jo?XG*CXL?Xo,thg,bCu]N]D?C]FCBCVdEU^;XoJIh8@p9nRo!/?^@skEG%+R5Q,-LfX2OO-J(_nAp\"_Rjbi>lkh/9@nl2=Dlql8tW\"osD=if.18%RtO]=DAg^=aK1/YIJ%?reo0kXgR&$1>(jiO7.PQohbek\"*!W)V7mD6e/2;&).$HL3)`ILZ)4+Tflf-<L%YL3Na[X+H&Ll`A4Ro0;be'm/,mK.4%lb^r@Al!X3d8O-\\KYZg&h?QUZd%80r-A/3<&i,M(cWS=4_JXV.<OgWiW@QJT9>N1>)$VG:^*+!0ZYlmOf6Y)K\\&[oL)H2YX>>6f()b*QG?R_.WJk@heMArm`r_NmjSVK!#-5TqM$n\"m'aUsl<?9<YgeiZQ3KY7a&RN'.Q^qQ+?[7.iDsY]=YKiCXG]#T%=Q5t:4)E*=,rid[._FR$#&l*9.sN2ea06O6u9>S71j#0R&!RhVQ@3cc)`Gb_Q.TTI.=$LXR]93'Jgc9V(:_8P?%[6<F:2rYBhjM5],EU+08bZErF;>MG*<&VJOfX;D<.'4'O8C5J@*e\\\"@km_uN'_C>?(B5V8^5<a)KnZ:i`f9#$D??VJl8cGRtg'OSF\\K1GtZ\\%7H('kr((6s46cf_J128!U/52)'@)$31Y2^&LA+M;\\2r?a\"$n`AZ1;l\")qLjb:mkaQi?o7U<cM2\\K.J;pOT`#U%P&!)-N'3T\\4=hE?/G>0j7,74q\\H`40(Jiha'PjUS9`\"n`JJi\\!WXMH>i0MRIMX.rJL;=TltDQFMcL$n[ZD!+<+$c7/;[WH0\"!h9NpZ`YO!neK+%PHX@t*eIkl&G,m/HnlK@c\\.NlF`(2hL>iIV^[\\nZp4o+NHi^Jg&'`])+D0&>>2(%jYd8s*e-2Q?ug@'LXfLh\"fjqjB%a)reM,]S%.gt\\)pY14@bZ<Fp?JYOS$[EpaE\"TTl\\X.0ecdeNY_b=pnG&\"PaC*tF*EJ&U]nksr50lX'LGX2>h0NX@@-PnHZ$:Y?Z*EP^[=[9pEdc;t/L)C;Kc^dJlD/KXlak^jTGqM6CiS^l0#PGEF9Y85seB^Mnt?g;m>?F6gi=2h,$ZT[DROfdV`FhSP<4Y>ce8_E7KcFr4AY\"1&C0LQ([nBSY:)jA.qK83NpGa-8udChbdlKmMD_V6G5G#d4?FoKq\"M.>9J5&YG``E0%W=*AhRZL6c<o)SG3^-SR.liCL-MX5/hpt9o;GY3(=kH!`HInK7VF.,1te2ctb\\ZjTbK!!%:k23T6jKX;j^Np_p(0`m][?LiFA^UncN7#XS<mgAAg^k`H*$O^2P1:-rQr@&+;!&#9rf\"%^[ZjhPfSW1Oq0-\\f/?$X<luP^#4;V#7BS<_o!2Gam/q,6t*&r7R2:no^86M+J;c91@eM3<!P?4p[WX$7A&?PX<aa=`N<X$k0$KPIKTnJZLB(ZLjfI!`=(O(;;!'m,CVp8ms-DN6-1qKsg`V\\Nl@,h<AXAPGm375Rfs7Tb.VC]0PJmcP&<p&RLr+E-;c9Kp9L%FD0`PTg&?K&7(?RDlT5]:3c;2MIElGrZ3>NWWh<.)2`iS;BaLZik&3-lcT]Z>\\Y34qG!_Y5*6S9:8\\/Obr,2H@l1c>e7:Zo?7`-EYW#Ba\"KkDf)3(XG,!JX%_OrgFb==(YgurZDtu<s0XEg1-4pPidg(PcJ.'PCDGU`/>e\"$/*U7^X;1XF=f^er?'X=%(AH!=Hg2D]jkOW?d`TJRNc]]N!5Pnj^2A$2qm5/TbAZf##*#]\"IJsL<dFK@a]Z?dFB:BidLhs@VjABH_R1qdkDIF3&AG)auDkPdm[e;POU>idP5.Z$Pl[o?@rbcGo@]@B!d%uED:4I_4)H`,9>q)cf9M__b.q`_HTUV?W1nf.tYr*d,oZ(E\"IWbJaE1OX^Xo7?#MsG[Irq$n)MS/<(e??AP6XQ7EhkV!UYXMakp@GEt('+.,-hAQ%9F77(ls8E=AE+a'C!t_Tf3FaXeXpm,EO*h0M$h6ZiUPNlg2$om#%:iZCJ9@0EtJQ7]\\;i)cUU7g5M4ZaPoCO>/1uM<@CbN\"-_[5lgn3+pN61+l+\"IU$!<&8\\]d\"Ii=mP(,>:6UZMb\\DbEo`QVlQ/R2I9sp.j-H,QO(:Ga&:p[M/*Q\"5,?$F]TbagWeEG<I1PO9\"j`e:\";?3)ekQd,d0Vu;C@&Np#qr#YF?mU<aqo8(&I%>^SXVQYHi^]71.B1C-'77@PDg;Yc4oFZ&Jm\\So:de*kY$,9*iILhH@IeKUo.RkM?=`)bQ[5Dm`1m$`&Yldl/b:PkC0sRhKi(&qZ$Z9e\"i11h@B$*;nU+`@FMBu@e7^Y9U_X1t5PW;?`A>\\\"Xi15k\\62MAj-fJj*t9^0OhE(7!'pR[XXD:DCmbg8j=aTVC2#)i_aX2jH[r!;;EV'DI5[h,EB[K0S0HS*1b]j=AER9]o#86(?F.Qk!9g>$>I:39&Rf>,DbRd#oV'phdXEe\\6fOp4ZeJAlj^[I,jU]MP$Po-d[^]`Te7c;D8qC\\a&$N_!ooT:UAGYkdHX\"IE[)^>.)n37J#AIS?7)3N8Xkesk!_?(04)ji1iYSNAaU'23M;i=ALK>6MXFY[4/78>=p6i(E'EAuYkk(a+iUbL9dFKp4M185!2-PBIg5n&'2uiQ[g*o2q,AUlhg9,f#@mbs\"X0e_eZ$7_'(A4a=K&d'Jq..$\\[@BWp;b3AKkiQlsfE2+JLjTe#A+.7OF`!KYYESNMFLg#+l&MB<jCb;X(9@J,[:VXghPr;AUc=YuC7JqAH!B\"1AFVlQMr9]2.kYZ;_Y/5FH.hA&=gD(p`9Y@XXQGZ@['?.g@goHcW$2D]/6W&SMR\\,uDX&1mfWib;dC##&H?@sZHgCq%>fF1Rp<;..SG3[2bDsQN8(*7SN1eS]W`a?+,*X[Mm,GUDX:&fOKa-r46kZb<\"TTrfX7Eeq[-1mNAsSFG1IeR[@%Jif;Y(=)ESak`V(#qp$?77_lg`T0[5Y<VUC&WY[qGpF=Hlj*FI5m*>6L$tk:bY@YS/U$1aJ*lp7\\,REGqI/\\QDOM\"BL;/ikhj)\\q,SkL*C(tOgJSq'`d1VZXQk@llb1^M^3?$k_X/7K9]1[99[`\"?thCKg59E;UPGH^ft;\"[_OFgQ-32D\\[/FI;L/INrHpr>J/RC?3Ts!iUB,2kIR0,q=MX=mQkiVE<%ho\"WgVk,@qGs`-_t[^bH#il/h>-!_PZ&OgQn;JjY`$3K`;hS4&Q7>^kgf\\K@;U!59)S-W%<um!R&)^E8A*S!l,6RBa/YI$cC!T1/L[o<7I=OaR\"DI6<?-4@,a(V+,%%/2=EV=J$a78ZY84hM6*EtCM_jSWB0[MEIEs`(!1:'D]9>pa7?iVLekR*6eX^0\"J$?Op)AiHJf%Ren[$KH'$]@:_&OT4o\"+[@*j/[rPn%lmR*kQkXTO/br4Dl&S!)/0aPWlS>?[ghBFniRX[>R`]\"+[)Ws'VbEFlHSG9jiO_=mb2me%bs6_7G*YDF9m=C(3%O\"d2Bb52870m+-qt+!pta7eCq\"qAO%*^nO\"H'U]1!A4LnP!#V*.Q6T-D0;`S%^\\m6Nr<GE\\lO9[3)rh*K)sHu:4KM-l;c[QMf]@=g5\"ksLW9Cq`HiJ`D]@f'M#U=,/;2g\"(Otu$D&\"PbN?7HRR]ph7;e`%^r#@ko69ETWhpZ&Ce'*-[das]WPX[J`@r67ak5Abe%k?i[dA,;\"RErF;>`=!O1TPp5EZ=b.Z>7V><amRIB\\^ra8Q.,VIZN:+if?]tM\"ttiEJ&GD03-o$g5-1>fOXTbnM3I2iMd2Ir/.`CB?D0T)_r<4@#%O*ZC^OmG'`dI(khGhcVkgs:s0p&cVrCeR_ZrVFR`-'o%?qPu*:Yn+S?\"k;%]LgUeD^aT&fck__p=?F?Om,='g:4KI/^kt)8?%2?F5^4<j4o/Od]mEf2gqO`>c:Da+:YQa7gj``8R[(`Y@h.r9a-*lg\"RZE8$iV'j]pQlT\"$h+b,K$nSL[Oe25?Odnt'p-ai_P=YJ3Y88+\\['D2(fa7c\\AJ73.PV\\C\\np#6qZVT=iTS<5.''g0M\\q'^8Urp+C.Zp-)6'Kd4H\"_tMnq&T@a\"2Ia?S5ZTJ\\Q`T\\@PKWKV1[bRXU:Y0`.s=*<FdT5@Ttp\\/;XY`q0Xl1KrHN,c,ug9B=^9#!+;\\KO8%*1Nf@?C`LIRuZF9d?I'lD*7J(r8#sLdM*#D:!IFu;(>%)/(YHM$;(]\\lTc2HkT<f,3YhPt)#RPG5qpdtnE$J;e?n$_7Q9D-5h6lbN9onlcC9M9s0ooF!=f_&)C^nbg@%5kTi5Y:qTa&5Z8ROYc5[NG`p9%Nk5r)_bK$KP7pm^>fr$H>caUYBE>%]h'`$ijRIZS_27J?5<dQ'G:6[PHNN0W\"ON`XaYF!D?,Ab\"i.Uf@n9SCpfA>FGgE=07,$Wj8S]^5<I<d0`o-)7AmN#\"l5+8o:0.]C0,[EUlmrhC9?JUV0)aMi22T?V3RtE&l<A;Z:Isr(lcRCIqhJE!9g-A9=Z92'`>=f^)>pshqZtd\"/!H[g<JOH(\"qZQ@STM'g1I1+>$5%;J+:O\\r6_G]>?Xf*'=\"f]Z%3ViBNZqchLb(`(TU2?FmR_'h;_l9*^%+&CA4W[(Z6\"2pQ_N/^e-ZLr1C]J(+DH.'P].bR'N/L.nn\"DDa-1b!W`0r\\p(j;e)#7dPc#B,lK_a&?*MelEM(;*J)Y4t\\41*0b%Zu5c@.D9\"Z=R:/%p04L1k)U@KS+\\d$e-];)ra`m)F'G96\"?VafOc+YSItDeQ-0TH($gqD.D=&H0jOM>B.F?o`VR0;1)*OS$SId`cO>r\\S#:R!;`@SWF%<mna=Erq<B@!X4nt]+K'&KUXusM6CoC,MBN\\E,?qR8o@%)@%'0FokA%!m'qO\"@($BMe^:*CqdMi%0,=@5Hj_;+&\\8<Wrqm5:65L$=5<h_HnXe:FXX8kNKC0>qTV?Z/+rlSDkZM4T]C[J/QQrB_,?fMZ&;C)E_>9\\=Z'Y^ISD!5#rV?%*iJJA1K:sPg%i[sismm#IHq3n]GAA1kd1/>LdV@)IMH7,2a.Td35X'NAXX8(\"EHRmQpWd\"=T\"\"R'#JJA1K;\"\\DOC$O=!ge[CF3k&hW;Y9/<bmX@=cs\"UA:S4b=YB\"Kh/\\8?9$dudk9MDM3^^APqEF@nUc/W(O,63[!/ShNP<M?]r:JQC$]%1'p*#)7h^=,2Q26Gm\"h0)]OdPS3#O))q?<GD'a@k`4u#?FUgJ%D]9\"9?rQqN/kZHA\\fk;;/)h<I>LU[1*QqY%ga*j,7-1\"ucMUlBN$_*#/n9k(/e%+*N'k!&,nQLK#%!8Cg+m2RbZ,T2fi-7_S-^o2VttYjKgjc@;>`A*n?Q[OS0`K2uYn\"TYJsotKa$B6ET\\7[o5WZI6bK-W=f+<HuLE.XObs@EaLIk5S?V*3bG\"<5P#=**@K6pZ&E;&HG9E3qa;h67nJN>oc\"?ZR]6BVmN[mIT?&GYjE\"AHlCYs5FMZYV/72SftHlef>e-s,>i\"=q291(S(5&T?%K:<7^MKR+;GVrFHa,A9@F6fW8bXtLe'$hj%!84BVic$e,a&WFt^V:@:83OcauA1!#U>4S`cN+^T00&()N%@4E=<33'^Qg/#nphW$N6jblK=sgUYC8!$`7NAA`SP=5W??(]e%6MCb\\jE:cP!#CGk3mdmC*=qT\\gGRBfS<Gl1./5Z66Y7?c8N@V]2`c;ePHEqTFHMEE#lQ`E?pVNE.K*6]oD4L)/*SUB$G-Y_0Xdqg:cRE_VYUU[p]%pc-qTAXtgM[>-f'9AuW01/oD.?ch>+(fn7NUALoB=b\\]9hEC[<&Nggu85/oc;Amro%K[id2bsrTTO7^?YQ22L'WD@o\\EfTMZYp=/TmQ\\,%41\"e7Jl9#7VNlg!P4<'@8JBk@iWg<?hWML-l>-YdiQ@RUVNIlk?Y?n*V^Ft^Kg$ST!8oJ=$o3+Z*J!MG%(7;Gg==Z[1VZ_(b\"GhZJq;EUka4<Z<\";ALZ^I]\\Ge@-KP8p:)d4WZMa=0oID<O)LNh<HC78s5DN&B!J0k'<<=PD-1&HC,#^QPs8t4:&TC,&QLksm]i^8:>,6V#Z9cNp8foKFK:]6=%d,$e+G0'R\\orOctg6TdIE7$d)>->M:%WF$(Y^pbuKZT^XMQ^!l/d:fD_5jaBIuCp0elidk,W5RbcHuMZI8T_8E+YYciL$919TD5F,VM;uLt)VoN.o\\oH3:/i1]<1D-Cn\\i:Y49]p[.!/;o:p=J;Zp8`W+:3ImcZ;lss=,Xd/Y@lq4dSZj,6)&X0?&YBr*Y1E>]/*ZE;KuJp[k/dk-RH_i<\\:bi*WSgRTBEPjVIQSYh1r;CpE/`9?fKIs,q=!-O;/#oFBoM1fP29ORQh\"7[rlDBR]%u!:Nl1!Fr2O?m9Y%DrT,3uBeKC#bJs\\b,ET6XHDqFffQ!H8@-Q6C9>A*mm4ldHWhcrBV5$X76UgU_[Df1GDY]6i1'17cqeDcIALSY,)-@s95*LIYO2(\\$[=\\L1EQB&`==rpJ(fgFZ*K<g:nc!U=];Veghn(.>bgK?7%E_Wd_.5\"fXM)LH/\":kUCf&i)7oHo//A\"\">7hQWHNPbaHZ,e@m]NX$)*``'@14?4&?Tf8/>.&!O,EgJP-!EZK[rs\";NJiEWQ(cpfH$&Y&kK0Ht^iJDY(=o^+9R.X2r!.bga]bXKFsFctL[+7KkGkYM;=n;ms&p\"1jqFnt7$Zo__<OLO)l$#DY;SCQPF$SlI(8G7nEP@[<oSH'or%Tj@\"T0o-uRr>+0=jH*]njcoo&Q,>8GVAiJF[_of_\"(AYU_PAaTGr`Te,B0rd'P,W+T(G@.bkLL[g\\o_qurj2U.5Y)f[6glDYiO]ab(OgRlp\\c2)!L0L3.?^7S<gm#J%4_s'RY7@sr.Kd(uS+X%ph957D1q^,6&tKJ4!2-!m?-PR:2;#>uE?E2N$7]+p/%+Ms#-=t>HFdha>sh+K]d>\\*ZJ(`b?AT&Zs)T,\"dfG!H=M+B=c\\EZ%QCh>sIB-,5YM:HO/_mb10pJTho*4s]AgnDh*oHp@$7f&4[+UD>\\sL\"kB>F;Gp&6oN(o=VrWHtsDif]fQnnQp+n8R\"\"]:IeJQ)2\\'1j?*+c_E,?/K\\+Iip(CTghT^\"ql7YO]Q&Q=F2.c`UX`X+HFWdlh!1VjSCZH[`&W,_<>MccqE\\8<j7`E2B(tploT5t7kprg*hHsc0Y.2dQ5L(6&!8(uLZgm3bHDS)<.QRC@XDNAlDNgp+;.X`kPr)O,;qYP,p!tI'[YDYpYP\\NCo6=PBgDhmIW+[W[oO27M[A'^l?ZKm$+7/_[We<nkMb,0A3=[bh:4^A5\"^>7Ob&<dPAhQ[TaL>8lWmAYik5F?bD2;-*P,4$:nc'@8024s%q&HX7\\6IOH1jU\"'1Wq4Q7t:WJfoS_c*3jJnR(XUC+Q$X(\\0lX#XNFZ]0sXUJ=&5W:=luRt)5S8!Ma+&%`'aoP8lo^QIh%jZ+9<VB4K:ODo'9R'bBhnq;&STIY@Qlc[Q=-u-L\\qD/.Pa`*V$C2V/PFZ%b&S_3FDhP[WuetT-Frq1#?X]Q/PL:8sW4_X5TlJf,:]M.M6;s4q)JQ.G^kdc#^\\7rj9]\"%0.W:HCMV(Iq7<ig\\VkuMG%UPge4iH%f]Q[FP8tRe\\c0JCbF.@SFsNd8PA-/5,=GQF22No_@HXA'N(^9\"c@BDiN@$Gh@ZW@q/ih9U7pQS<VCO>ETcU>O=cO[`$qmMlpP*9IuGTiH>]iU:8p7UPkF8&n[qpepKEP8*<8PU3d(C+>d/'fi]`\\^.k!imGu!%9O\\YcY]Gad2ah2WLZKe6^3WLP2>\\jA<\\i&5,V<dRJaBIieO,`lX^7a>p%feG'gSnPn/RMQ4<XVngWOoQ[K\\]BJN5-(*,jY:pm#>C1oIsL2I3'>BV0@^=^E'bb#Cp79G3[[-$fl35:o0AeB1o_5%hl+[r8q<\\@!V1:=5lR>F1PjuG'EKn7qbn+\\XcP<IWd\"\"23f]sJ77-2lIVVi<h7t0$?S&DBecX[Wn@!a^s[\\>[+7X[\\+BUsR+pm(-0Au[>W:0NP5kS>@<D`AIN/,uqR*b;W7&f;VT#L^_[1S`)e_\\\\*acd4FR-j447cs#Z\\@o'('NCJaa_RUhgXG+'*/*_l-\"#5D:M)DD>CJp[T]WXeKU-$T'C/eKD^.CiimcsYY'iADWfjNM6mmo[dn(m7E00'OT5CHPuYsUX,V6KcW1ER3iq;ks1>LT(X\\A@Q//\"eF0B`CLS%>rFtNWHP/WdFC$<)-!:\"Uqb-c)A<;QE!IW\\:>Qh'H#GBa_J!VCbI/$;ZsoG^)\"YsbGUG'a1PSLko[a'X=bs+8KY)ZW-Gd@]3/a2=KuQs[h\\6C\"nd]Pk-kP!&nM/$s;4A^KaD2Kj_\\-JGmq+o/<R\\I&?/fsVj!N-Im)Bq\\/[PalW7[j(r-^@?*eLK*CoY$2e/j(.FVGAXBp?kI8H?HR:'!9gJ#2c:O`ONQ%%9Pr+jr-D*qY[3S#m_;:m3?r_Mh45pC&VS_O42&CR26d#TCmM+%5]:MOOii2=\"#\"%g>9LniA*5L>0X!>ZIm)<>(9Pe=VXM1054/(5ZQfWleqOfSOa7\"Xrn2H>Q-jg';cK1*Z)f81j3DGba]W)FIn;<M\\<U5CRWnlESN8k4Q`b3orgY17SQ9j#aemlo8o-*d!&Q0T:<k].kUEN\"#PdPi'c,9BCX'sSi%VpGfC.LS893YPM7=Qp*msbOpr`C.P?4opo6a_9hih)gmad-K<OOH/$ii,$htnK4;HXXgh>'a?X9hOpcYJN_)9>I-A(tX:[I$,%\\EW6g<n$f@4hgf5O^\"-dYc.>%1'!sN-!&JjXc&bcj[Plo)HELeG.EnG9fMU\\7c1`Irjaq*&K@e.[G;4/f)D0>!2YtUpj-[\\oX-jIk?i[d;L,AN-&2#k\"I;EQcIR@?L/e$#M@?RKft!IL,5\",F!'k6YKrkc_,[%Iginq@3[)'p=\"]h?dmTsX$?gtq5Dq0\"\"L/`KO$4a08mI^CJ(U4Pt!;+5$0>DBq-/[EPrk%!XIPee:k$I:O&s$qcKm4LhhRKt5#L)LXm`(U4(Y<ol%&rm*'cC-,YS![ro`3>@,mk>^D+NdQ]%LH\\014D5^AkWi![DJ#3d%n&l`]eZDd/?%@/1a->$2@9SL_1JH\"o\\rCM,%)DNDXu/,0[inEO4tg%uGHmA87o[W-5Mr1n&QH3!0!+dF6PB7H?G<NhB^*T@i>^N6mM_u'`Yf4AaR[Z/0K<n7@<T9\\(#1\"q2R-b;M2<itffW9RIOEhZ0ZPg1Y&Xd-XULXq7SFEbXkC&YTrZQ9*-<3Ac.5PpGb=XoIJiN@)@muK_=d\\YG5s)3SM5!Nj!eG$^p>[3mcL%\"Q`T=4>B!<>d8Q!K8he+J:$m=eX!Z:(MmnNag:iacg&0*,oUr?0h6SK.6V`ZEt4Yarf@!*E]$V21s52mpbGA9mt'Oj<j_>*8Mh-grYQdHr_Mhtup.H`]G.!5RC/)n-6T'G9#/b,8%$r7qI_rj;Uj;'(5aH-Z/%*0^I(R]s'TOs-*$^,]e$l8,>@;A#AW%aLtFV&<2D5:uSILY6#:C)c0PmS<bj\\+NDq!8fT.;UG(uGLQEVr[aUrW0/5Y(O'fdqHufdmB9s+r&S6]hjZi[$im5s+dIY>S\\N\\#9\">O$MVQ,U=V4ka[:eJYW;STTQ<sl56P6P@5B#r\"!WWY.N5kNPGDk'BLs4;>Z(XIioAeb4ra(]^'b^)(\\c;a'.Q=/42GnC@q9?ST7o'iSb4GFq?[qsk8V8Qo4ML]4kC%8cX1!BC[@A34kgkMLhlC'<!48WYONIs7^=Dn-ZU(CJa<:'u!#m;?omCu&5#\\>'Lb38]8Ucd)onidC2<BQl%\\5Z8omp&kZ1F:hNj,=)I0.U#/6!Krb?;!RTjI9NGM7GU!+<+T%B8\\3pk&>K:3K5S/B%^L.:HH5<81I>B7\"alGfb;YH@Lj6(B@.\\hLgT]2Z)geWO$=*@\"M\\SNFe*9f!&8:<(-^5n60a7rnp?HpU9d;!Pi57a0j]ab!9Th/ToPfE*^5\"\\*J\\35RM;GLKD&NhS.0?K!\"^VjkSGC$ZG0Tj-/rGC@)$(J8$K>eTM)%^J8+G[W_Mr5\\!ka=]]*MS)suUERrVM\\)j]m\\$ZPCF=92B`B1,QT)BC:RQo+Mrp'^!in*YS/cGag9qU>i.O`&-X7a$b,`_d*qY9APgO.!@?u!-=\"Z5\"CLl430'rfbGc#joP8hL$cH@P*`DQR0efce>c.KIhhK%k,NGP5,1Wt-15Z.5gJE*\\4*;I/JaD67mn<</\\I:0tJ3/uK+hp/gn%j%rC=i/;Nd413r?<bZ.6_8BP#DneF1m]4Y1gKNj-;ZnYdYhR(ANjSVL!PkLqg\\,X55\\>MZIH\"eJZV)nHm8KJ_[T-KkE:cQMa4hgg'b@m@N[f4'\"Fu5kY#2j0pTqWCg,DETI*kssD=PSN+)bMB.YDWNk?c?CZh`WmU'^lWUi_UUT$RBsG5bCMRV\"SCg[f)ZYMtf_i]9m#b2fe+b0XA<c-?'eS;[OMPZD?dV73eG2O5R?h4d\\/W=agCQgr$RhX1/IHU1UKHHWk0V8!TB.&Y3KNdcG=^=@+Ujk=hM5`F/C?5i7aq+G!8DtcYbTspP]>P]9>J9\"9Vl?bMfX$eu-dOe5oqOP6(T5bf&hRHSTR`)NhOT_\"<<#L#*\\[f<ghCSD\\!'gk2c<i'W=7=o1Y6YW7[tZ?`U1`>lMpRRFX-km66k`]MZ;3T-nWf4e?[UniXL@l]iV8jTnauuVKqc`:>L(LL^&1XN2a7'*X4A=J!18?feZjEXql=0di[QO+e>\"*XL_D='qR6$(`;b2Tb-e`FnZZ#`Qkuq;kpB`=cPKhc)1'K:\\bT+an[G.\"p6YlrkZ(b^hk/S/E>I[0G-%r3s75IXqUiQQiaFOH>@#o-rs:f0l>3ZpE[%Ll^#e$S;$?r';e9*%:F89E@5PZL^3JBlpM&!_)H^^[73LmGEdgkskUku[55ab<c8UV1!)TF?.m#fl1cp$/Fm\\QuDn!:'F-A(gX^j_S(,7;5@NR5:W&\"!GqW<Yb!)T#ap**jYS^7:MTcA';54c`4\\%97:%B2*mE&rP=<#L!4I<.gl!2rQT*U9C?3-q=\"_iA&:Pp:4LNHI!YkKAI7[-(eF]u+\\J7?sRUdPj,aCMStK!/t-I;2MHAOC,Y?X6\"B?<Ef%[4.dj$]<3Wc`T+O5br@pHFgZb]n_K6fmqcc>>0bA-<</Zq<G$_LVm2Fqm][[NQ#\"q/a88RZ^)^aL893YPM*n2d(>hk5mF@BBNpSuS3(93ZSYiU1>*$Gs]^sFW<k@[)IOF=@MCJVQJgti?id4lng?>^M@bss_MiN!'Q@%4-:8IULoDHe8a!Ecir_gF^:gK(ZM(4-qU'^mBY0-+7QKQd<3d%n&XAQZ\"e/HTO.s5-]]a#)\"*`%)jGGk'3[T9t&r9Qu\"]bONITP7D<Imn-iJ06nXm?AiUT@-%tZ$?4RD?!I:/I>uF_b=ighVZmV\\,<`ZWW5<5U9@\\1T@mD9imu6achF_]B;:d&pd=MHQ^`s.r6):YIH';na&(@?^$oXs?#HcLH[PSJS3&7$!'m;/Xu0md9Q;%\\PqZ4NXdt^,_W(OXZk%I<fX?@6DnF-#i8N5\\3q%*)j]_Z?.&%%K1ofQ`O/D5G[8r;IBA\\oo&M5!?Ho,JTM?h6/.:_0C1S:dLL>/``=]#>&.]QTCX1?>Fn]D)sSnK:C6k%c$Ir8n0B:tI)MPT(ML6Uchf:R6Cjjm&2h/fd]hcWe[!1NN@2ts=oXd`OndTSZjIIDY^4<6h^]S3ce6gW7abQ42X84fE>h!;W)Xd*Q1YJ-?QB13O8BMQP\"?OcD$da$^0j`Y-MV[?SPCp`&VB5'P(0)e@GV>-C6XI:g%Dl<>RhXT1*D&]g9VuctDWAnoqqr6ftb7RgDC)&,Qo^GHmTmm!.ls>.=o8^;gD9H9bs&;quJAtQYr=uHk\\lC?Ss7\\Vp9W;S(HOHlUb)Q;F:KH$WYuSH=U'^mb<di`s\\rNT2El@V\\<O<=@=ssVM$QafpH062dD6(*lq43MS<E'!LL/a[X(#N?@@9gHbX.?pE)d34Sfr+'A!,FN@@;mc!)-/7#2\"IEa`qa*E^fhIsI]VY[r\\hq32r3#&qEuOP9l8Y'nZ`\\eYhG<0^=mg-725f96M,UTG+L5XSD2^u0h&*c2Cge5j]^-N6X,gVVJdO5rODIe[oTl,hI#?855ab<cARK.!)QF4H7O0.X)+*LkAnL@['1QE$R8%rATt'L*k57P'jP@6?eA(P!J#3jO(adT\\LjoL8?Jq`hrBJmO+A6S/OdlsT/g;M[+u+.7])Q^L`uT]n^jBK]qInq!2+5]n(b%t<A(aVI1*[#n*.luNYX*sFd9qE_AoeW_T5%JM2N>kTr\"-\\]+[1Ql_pEAfGY%r[T:(8EV,I(qMD>>,OWn'M=!t@X\"k-F%[[?!4dB8soAS6ok)goAC\"G:dG$AV<kjHKPDB>EE$%#_<mEt;W>osg^$rZcJYZ9Z>(=ntA33!b$;rXlsB2(R2^p\\$VpSZu5#QdFeEWH/-=$8MW>cur/_Mp_WhKboNV\"Wden!XYC'T^$.[/9iP^Y:</gcQVoaoj0oR%!:J<MC5M\"W)+4)Hf)[dTW%<epb.c9%uN'>3BmuDsdFq'C4!G@+qV6<7t3Cr)YuALkiB?UP5]LebA1$\"cmPnkr]mVTnt,s^lmt)mmfXaH2SMEPG^=W&m-_jS9Y\"('G_h?mS6r24i+RRm^4m^X6Y*4!;'.]8Qd^\\nSZp9[oSN6d$(#h?>JGREm<ZlFR-ii;a[SljmkKoDP+3-\"9?O5jYuq6pOq.aS;LC.#h*ldg!cj>`)U'TENA=t\\*s8+\"ukg(*RSTi4?g.!*aX9`n_K7Q;,8#/ke1Kh03.HCYATW^=ukRsmF!%9U?QXKkJConDfe2,-D:D>-.GgRG]>$VCO8.'[Fa5VrIKcdA'0\"j1:e2N]9hE;:]Q$oC8i7:T7>Bp3T>&IEnJ6>YT];TR\"B=Z=IH:U[giQAW2>l7.XQWC<8>>Sm!FIfNjuG3#,gHQNcJ6:fEOLCEdIc'c]7Y4eF7DVpm6:'kkZ+1\\GEhsD>oO(n(mI/49/dMC0@Ku-=XA]Nd,:H_e[rr-GPOeHtnHYhu1(^d';slb(Vd$2:3pp`&rePoJ]kOmGBQbqksJgs(eA-k[u!6f3c`W?!dR3(kZ!U\\,Y@bY;]Yk.75aY>ZqLinAR?CSQ#UU^YR*%FIk[R&#28_m]-i$eV!nW9r[3pIpA&InDg/@WhDthD2TW1q;pE#s'Q*:!(s3(+QC09bH!5UP_o.2j4mkkG\\%62l@pKDs4t_Wr*bh2YB;^]'&EQNr23rnURutaGpFiqidg'nj5Bt8f*C\\M2ZO\\\\lZ_btl.l9iJ,\\(\"p7m+S3i\"0*2:k1nk6OI]T-`C\\mJ?Z^g#7*UUI<0%P<47dfqe5L;<+%e:OdFcC]T&;<RsJ6p]%RZ_3D3j,;-*hNE8TRTB7!Wmd+8)Zh%SqpNCl_URT;./*_9ShYiM<IhA7Ir_2Nj1q#d`M`B;5[0;(H.(rI=^\\m^'Ca#]Ym[YXZAu!6oP?esR2a*Q5Q7<ES0\\>X:Isl;(pOAQ$4B^EfoWsV,:s4Lkghln&\"$k1tkjJGRs762s&5j4ih5H%8p/<KMekb*s\"8dO59#K*<Y0\"\\ISBPH4\"b=]EYu'Pms1R*>&ucm2H9r.QTVhIk2Z^)m3iN<AgL\\+@\"Y\"-cjX7gWgj(=3H&KlZ3R2pd!2aA/Kdog#k+;Seo8^90oY1%hilB>OlM<'0Xkc\\p)\\\"7Djo4K?(U*c-D!)C<E:)Q^rBc1LL@,ELoZb,E5:G/erEoPbs1<uTZM39cK.5ohYh%[ekuKm(<gjCF&kZHsa$9US0<Y<\"8eqCrYK0=ks74M9;`Wj2BR2G$\"[q0]F:7u$T,hViUdU:?h!b7cU\"%rC$3O].2KhgL.7a<q)t,89>F237K1-G'47qb!nKpRp'D7,F\\aq37:g.NsrQS>n\"b?-\"5&F&=oY:@g?^2iWW\"p_4`Ts!%es/cAI1@^RD*IM4f8$bdr!8b,!l2ks4+A][,MLGcPg2op`D;Q-QJ\\u/jBm@WDr^S84&j`%A?b6'H6pkA_\\8QGl35\"m#V\"qcs+`=G,sT<pYQ-?q=^B^;PTqg5PE-4LC>t&.;fIn\"\\(/^^31k]rog\\DF6*Y<,fYtSuOCB''=\"S<C7J?e@^hW\\Kf#eU!iR@S]IJD@LGjtfm(Z0JHPI$a:4;b'%d2Vr!X)D-Ue:I#99'me@0M67f\";YR.!>r2?jUCPC6/S;d\\&FDRcqu*'@H/*7iH1`3>,et6nUpksrPd=Efic&hm?M%MrTt^,;V-=%J2YY&'t75(\\6$As8O\\oBc\\>LF-T6:/4.k\"]7?LVkf<*OA;JtC(s3ok1mCW\\,D:L1F!FU^]p[Z*!b='Mc:G&RlOVSlV?Ko+%_DJBs$+>3K[2METDu]SKF1m=_dK5`G*X2UX_12@0^])i7DL=-L:LCTiQtB<Cg3b@0LdK/-?g@J=-YIG6Q!$Ygqf,oFI.$`Y0\\:([/afD0?i]h+$Zgmqru(]EUIl0pZ-cdjn,3bj#&DoPDa/_nlU)gabAToMj1>(p!;+j])n27g@%5l$UF3W:f/s_-.Sl\\%17k[NC8/[Wf%ZiiNjNP-n_k'=_^b`Z;q#l)kC(iDPU\"I$W]Y-pP]8pcs07lO19\"l1\"b?ScqBPWX)p6AH;.Zop[J'Qu:e_]KAX`\"O?_4rZms`ka*ro5@]PCfLorT3R5#Glge'\")(ZL90AKTq<PRmdD*TeF0kf4_^m`BO+%4ujEZ<ZO8OWR9[ieLO4HKG8:[IeoP7-A)?GZDMu?o+0'#\\/q>gD1U6D)f&Dug3g?ri=7p_,c#+Sm?M%M[8S=Nm8/gfUOkKY:2k?_-p$*OP\"r[h5VGm-X&k$5;/g'!'J66%K44!O!):(Mj&QP?.=9;%)7??jDU3*$O,oBs'l92=!76fCC<rbhbD_9kF;LMb?@AkmPJQ6;-r.<^leA-c+[t.oI<>FGXrgjJ`[7uYCO8/:XYWFfia+QF612:M?9*3.;EH6=^E=st`9B[Ja8!V4hMp+YDb^'WdF-?(FR!['N-<K-qOBm0<hfQb2cnaZ6iiYVjbRVMUW`%?gl!PVJ;=<t)\\F_Ba5\"s`65>-s4MoT-b]N:IJ,&Q[J(8h*G>.Ch?_75*J%lQ^(KZ*Qg*_+Do\\2V0-++Ad4QbN?/ac\\dc,^1TVf\\LbV%j!1MnVnIS[\";oj;7!B]!D,`lSJS)>AjAqpmNpCZ)>p\"5XQ(:<qR?Y1p'<nBq-AQmES'h]iX70d1`A>=@W<n8?(#Qo17\"9j_dI<rqt@Qo-!Xg?XJfqC\\(Fp.f`OgkgWbsLs%6]Ape_D.BZ.Vmu90Rak8O$i`ed6VWNrmI,2h*O2V\"^rt%c8X[H-F5&JJKfb(U$@RpFXqFB/PLoWJ!C:t/WF#T+;N]@Qb1jXSG'`^j>ZQ*uBeiq][p_B1A(6HKm\\q!6(Z[INa+f/TDdEb!K,:9&<q9r/l8J/H#h*:Z25=DStjd0VV'`bhqkdD:cD8bOlX'>d)-#%\\?aD&(!?@?Ui7JB-k`g4V=7[?bhUbS3l@l6FedL#tCZrW33\\9g:Q<;]XM.et8J[o7Tjo^02U?J4V]J_Tqe$Rn++,crn;m`?Q(Lb4b:,,nRL^*Kf\\OK[&+/f*1Uaq5H))PTh9ED>.)ko4EmHgl\"ER?l8#N.,:\"EM.7;Q!^,B5.Pp$-*lo.f>\"7>6VLYa+A6M3Lg/X(Tj,L>M5X<KCI<OqCX9cnHLVp3p2aJR5Q:J^UAt/5SNk)YC%UpJXbSunrqW`.8rp;L.f_-2IcmkS`3h+E=[\\OWI/2%#IID[4H2i@BD6\"7B>G]Qu:O[`fU[)9/[Itl2bF\\1\\ZWOfOY(?%dcVH22^J3r_1m)I#qo?H>o[l(t8h0nc[8r<t[8\"PcUA2\\><D!g)2R]`RK12,)8;SC1b6'.AP/M_-Hq2SU/B^XOB\"i>\"`V^A#1K*^Cl^jme!911X46;aeVi7o$EPCGa7oUoh3`/M&XgY>q),T6A1>7lj\\6`Vtphe\")?p(^c<7:S`ZL(#E_TU%Of1NfMVhngc#?a7%r^FNP++OB+XW6m+p3&!cpa$PQ.M>kG/_0VGp_ikF6V7^mjnbO[OVnZL4V?$'aGN=.P=rHoLZa-dLE`ef5IpB`g2@;u4kJiQNoM`^S?M^A&liZiYj?`:K7Y1h:H>4-RS`#\"p#MBRBk^0%cU42(>\\o8/OC)\\h7mHmLL!_LQqP2;U`*K!Na,44S;5HaEN[M>kV0GQ,jNaBp),d3XgJC4n.t?p`V76[l=_?*!Hg[_3p)Z=9(SpgOYs89]5u,h<=+5G'\\$affW)l'7?K:MI7*6,).mA'_>\"JA6WNucC2`aL#S6aIsJ$9U<E!fmkiZVm=e\\-G&lcZ]^,8*e0Zkm%s.t.p85+efHp=`$d&po/VCS;a<]^Fm'aq<fpl];n.k-qGRc\\pmVZe?+:d]=ipF52J3/JCZL8BGdiaraphU;d`)e)[\\,V%ZY5D=Q4*hWP<\\=fm*W/Qr/lZ/QkQ0=I^?qscUk^6MgP-NmY3#C&'=_h=9Pp=%o(X`:(:>j?PAS_De]L>(L:LC<N>](G4ck[u!*\"pQbFnOIc_?eA=Bs1m\"qBi3rU(W%tSK:WqRge4he[;`iNKr$N338`rWf%$IRG<uB[%CN^Gn`QdjPJ\"D[`AB9!OZ@Uadd\"K3q*7NIOpUQ!!m/P7f@m3V=%cJD32`U1??L*8T17]`P]g5m6'em4,m$a#crt<A!1d=F7pLJk/f:WG\\#7RNdQ\"\\pPPf@V]0E9VP'3.pj[g<ZR\\p(n\\EjH\\T(!O'?om:cDKNZfjar)1\\/le'VVnQTVpEN!k3l)#VY8.ccdoL1hCPj:[<Ui9K`hCs&Y5b9\\*to^+Q_jP6HY@<p/,,]jX$-T[ks7Mr@S0PN*F5d6`85t4a=JjDXCI4;P$Wt9hJ^WjX$,l2>_FqO>\"1=WAO.Mo9W@giqP%=\\>dNWo=C:^\"A,f-=9dFo+nSq6NJJr?P\"WL#'W#(_MB>F^gS[m(X0,lqri\\l@Z<I1&0U!B)k^Z*.Ld\"qpZEW)ul&gMU(nrr+`tKI%41W^Bd>:KS-)LBRo1LPs>eDHXkJ'2_XPGqs<nB#t\"Me?G5LR\\3Hee`s8+_]T;b?/%K=5OdiKt<f</dNC;M80mO^)a-\"n5=Ur95TD^>+!cBVGCs2ckM+a1kTdre'&j7pF^lf,(VG!Pj4RY:9<@ku6Kbs4fHYdMA/?r8PUQ7O&A;9OYR/36+#-lGG#WIWI1!ldQmqCYO4*Y]k>B&a6l\\;7A,O+c@i^)9k9VL?RF]s\"KQ]o5U5LpI:#-C](Ki]7<H<B/@1%0Mp.En(YhnrFsZ7g%YINOpaEsqqh:DroWJ[<hlI!Pj2Js8$@'Lh5rT+G2VS@>(5K3BNk>1[`S*K/HT5UV2IuZ/ce*iOeQ1^<7;WSWU-k`]d^E,?@C\";7=a6X;!MfA^\\iBrE:I\"jp-&2sh2/4&WMQOp=tafgQ^1hQ\"]QQVTNC,i=[Hi*M(Q*s[t\">!7!>!%V5RIAlg+I#6L/'<oNKGA,QO[?^\"IiJ>A1lqML)+\\;K4RO[m$obMtcMJIR=.gb4Ri?I?rN2Hf<Madb:\"i*s[NMHL)_Zs'd1Q;/-Cdl)i8;Z<\"3Cpr9qs*Wi_5if.10Pk05#jk%u4MJ9>@erFmnc<j2Ug81,/Oj%QSJ'$2$rtAFOgO&GZTi5T(&u18^-'TMOr)[mP'c3[u@U:S:??l,pBa(.5%;cXfJ,LTXbX4nDSaA)F\\[NDp7Z_*'&0o@$'?ZI;\\:4>3r@/U83goN`@'5hsV+E0;NJc#/>p1L'On=,*pGfT@_W^JZ04jUg_ZR%.'E'F;`/mg<1!R+PRu_%)>P_`Bj/@0:@nMR*$:#9aO*-^bLACi8d9@[.L\\u-LdeHIgQbiV0NFOlr1+<b5F*B[7b=DHWcT_3iDm!,:-r8+\\.aZUjqg<R)qXc5ElIUNfGl(4=T5mZ=Ta`Wt81OZtMKdQjT.$QC85iVLO[`X]QX&OrA_\\;oAZX;sb&e7gZoH_EA^rG>r)1J:ZR,4$/ObiA3P%A$lUWI:4tb=[7E]Dn$:$2;/%b3+CWj<L06mCD5B-85:hGX-/7W_thYgedrS;R-H2Z3uM-b2E'e=SVnXCKd@%I<iG2?+OPBeVqDPoOTJB,9A&!KZ!nTK>+!!Xu8Y/T;Q,L5Y&s+C*)0\\jEV%>bIUr_O)6ZmG]n7d\"=)0ls!3SpYYYMkBqDnrJ7n;<Pch[?`.cI<+LHeLt;K7N',tBgXJ3R&&tNeZWV(`S&3j7N1[9OI?&J!6Q`SR$&4KFFCg>O@EFYYnr%(q#*.rG`l7#osru[Tjl:*A?nkj?[27GM+l:@'!\\8DA)EE2]=nmX6ZW4C:6EAWkfUmaX=6N57J@pQ\\CZ\"e-,2mK8nle\"=WdS8O+3R64GidS0@/47:nCEuao$NQf?#Pp-C[`8`#l:02srB+peV6hTSkaHD>_16rn_p-Xk-B]LrHL*UnqYM/WY/IMlXU^eEZh*QM,0sALYdNaisFH(L8$Q8s>R;bgQKs&N<@3\"P>-ZU@[8;pV$TXDJGrp+3OQn[Cl\"o>EQ&cD/IA]HhYkbrXV6lc.,B;NF//OC=s>5mc9XKrVtuZdaAtGJ*(iA\\r<;Q>!15q\\;R`i\\'u-f91[M5gRP7D+;dA(r,TaGG5_,kP<F:0Sc;,_r%f-0]RThQ$X#(\\lf&_1Ep$6_($_5c;O=oIK36ZeQF-:[?Sl$8-&Y8J%@p16B%LLMJ6$STq=:#%nW`bF=/egX2P)J6$)b8caI'A\"'(N9t<2:X8j0Ok$hM9i*A;R4kSaun\"QM<P52+P,'+XR+AV*B\\(V^h[R2>U0kqGTKURi&9^F+=&QUL9L$A7Un3h9d-RGs2*LmruKZ]$]EFQKR8I>B+t,djIK<4tu5rVg)fW81k]sghQ\"Hf]6dt-!?.)\\d^*&m;O0H)Q\":@acp/lW&boM)8qOG1<Wj8!_gbjZH6RV4eY\":TjudOmm7\\ic1PQ;F]/11MjW@q>DOk*QXYcc]UaO1#ga[`Y.OD`1:io+^K\\_8`;,24Sc@4jdXM,c?cA_9.:b#+W(qCHqYs^gPV^L1B)YSTIC]'n0]QiGg2Oa?4(DPLT6@>OV[?eR-A-bbCYWbS9;>DmpDuHPglV[IaP'E1j%Zi(L%B\"_m@hI^S/-V*j,\\PU1Y1:1M\\Ik$)>N7;/8=)48(YLH:\\&HdGV-;0#c3C8O[0C8DVNmuO#8!:1u?jUEK_$;L!7ul%)[)R_?j&WC/0WbA8?+En[BbBJrI3<QY)/pBsoftC_2M-p'`jcUhMO1d_K5dbZQDEf]\"BWmU?jE$gj9pC8\")J\\*5>J.@uLq9mEp3Ar/J-k(^Y2:M7AI_W%]'TgJu#K[lU@c>L0AThK<tIek>#S_,]jbS%tLg&f]JV7=LQ=sA*gG21Rge/DOr\\gHQ`c#pGi7AI!LKJKr[ZF7a@F`W0d.6,rP4N,.acuB-ZgsUQ6Mf68_oSg!K',c5k.K=g$r'M?-iYLh0$t]Hp1^QC,[\\6:f&J%$L/O/+:c%-jG7B`R%9(^?@r@YLf)Ni_l]&7QYCC)QCf)sL/oG60Ek;L^\\N'@R-S,Z_d99Z=7qD:7_19=KqBlAg]qeU8+5J$j5#hDB9YbfHIW@VAhGAU2L.\"d?4`EW7@`p[M,$0BK_I1S@!-bmCNq%M3>enAI%IckVA.:MVfFo^`e`QdURGkJ3$Q42Q_GCP2X]h5a\\MR>&Sarnn*iB2)O6k_)Kk!cM&aB\\RED'>AoBpMhqKji_SN@rh?RplA/gD6-V\\VI`T)AXi(J4YUlbkW2c6a_^ZUK%8g=mm]n9*R>ms1+J&M1g$<r1t`(I%KdE1$H3MNOH2q79lS^]l%\\:n9Cjg2lMk`nnL\"T9QL[$]VW40Md,okBk`?t[%VGD\\gHjggrV(u9#']3]3h>R#1+IVXYTa%9t^.qeL8uJ<\\?\">Ng@ifB!kTlBp@qVk=(SL^Ji5clR&Hnpl0/COiCX(+/\\XBTW?YcDF*kC?Gh(92n$(-X,2Lm4r9[5'X%cVo-=qr*l\"_WA`pY;IH\"doa#c&'f*;f4L3Sp;e'+Vkkg)Yp]#:511l!>[6Tq1=6^D%CD0Rf8%'B-9\\QcI2pB;E%,3:XKXQ]dqo*nXH__]GtQhZh>*sfe@epcLpPZ,4mMj%o86_PqSPVe[B^NA^Y7*?P92C]dC&l8D_Wk/@L.se\"*,#,`m8*>YlGo%lW!nPZj+pFg25P*.<#;K^?AX8'3PE#\"CgiQ2InQYm+4th\"?T^\\F_aNV[Qdj]D6.iC;3m1Uk&R#s>9pa(f)V'\\f%N&[L^/qE6;?]'T6:C`;lIID[4ocXDoX,.-=dG\\7+>LU]ap3O\\dV_+BbhYCu04j1,%Q\\PALGKSr?n\"#dkNT/4WLn\"^<7YbL%n(m8FaV73jop_>'n-1i=Y]u)ee\\j/a.+b0\"=e)1X,-;Yg]b8(8>ot`8^dL-JT75FSICRrUh`SIAG0Hen\\m^44A4\\Aa!A0A@'URsIQ#\":+$kr0ljHXN@>9go4i^p2a>$\\f@N2`,pr3NJ]N11Ln^E(:C03[*^(LS5;eR,=FRe,\"S!LL/FGS;*JJZ`NdC2(':m1Uk:W.)sRaLP6*-[V;Ml]q/DlKuV:gW#G%CPpRYj_%_=.C`NV3FDh$f?`*4(:,hPTjii>_K&g`Orl-SLBB.rFT90PAAC`fOTu+j#J3Tde#^4q?2Wh#Y><U$-D$I+\\DLFi1C\">=E^%&*VnPk<qsi!^e\\oD1iKakpD_JipY2lmR1i<rZ,VInd!c5[gRD%I^\\MT7#oSHoSp?rg9P:GRcgA%`0%17V8+r[6i4oJL`)[Fh[Q/hXt3V8Rf3A%O=F@XerYtgVJpX#/2ao&-:I2F7kp4FDU8bG68g\\Y]\"idE]aQRdLc]08[a7Nsl:^UX-PSd`$&*^pacM[!H>XE]YE9]7;/lVgpQ'#>hgo?aJCERn'u^H&Ei%33^mrXXFH5$GUqq-=Y=Y1S>NdW1)Ej-R%:!sE\"JdV]=RWAPU-UH\"XpcS9aSd>ad>,)(:Q2S'?3WIAsRULQO8\\J]DJ.@$]o-5-n:Mlhid..M3EMlXT3i`rZHk2nRrAPmnZYca#sJ2-B3:eQJ=3/f3,Kq5ksX^F#U&\\$t9bYq3BkjG<-d)=d1q9n1lZnutWg4?\"Hin,S>M5t$BlVi.=f_jQGHeTIp_MKi6?BOp&cP/ik!U/<d<D0h\"OQ\\b`0oKPCX7,@h.EeNQk*<'W1fC[4d_NoW2Li,J/plj6cs3d3rp_XoS*SV[L.rAH[;Ns('`ct;LZr60Ql=[4H=S=^[B[/rGdYljHMVGD9'8R?'$>0q9e1Q$*q&m7!19]\\mej'%bgOinQDXpi[(`t*N)G\"b\\%re$Q;Dnnif./8&+/sA^Y\\WL!AJXFZZOW08K4rlZ&If/fLm3\"\")@?;^4#!OmDC@\"g],7Cht<[nL4h<#a3J$qH@\"=Qo`bDsdbM'%f!@bOX.eOmaiQ'bp)Z?OH%/h`?qYRSC4E#aZtfT\\5Q=aE.1'QN%NIX:p^CA0%m[<dVkU6f,glL(BGo\"BB+r/mSN:OqR+=TNm\\O!Z^XpDYSjQX<YEme5/QNIE\\';&d#6<>2:/NBs=diR7P!fO1\\ri31Q:5Skm6,^(p<(9Er)30:5t\\dqfFMNrmQ]?l:RtJg%\"LP-C=-pf2q$&.Q6\\%oO]f'V/Y8\\(Vp71TN&$W7*7H8DNW-fCVF]M,fsYNV!/$@;=k`<G`=Hg3)Mu\\4Q#?KUs.H(-r.A+5@^5ie]m\\o$SnAuuFaYA4:fLMsn!fm`QDD`64c?bRV.#UCMBdOik>+6JOCBZ]7%Co19tb!9L8^<[dTSN%0>G%6*RVj6V4+jULV6P')Fiuk%Oi\"t!&,rQZa@A>G,)I^(>XJEF7RJ]kagG\"A`@Rq_8B!3*DW@#hr0$c&deUmHE#&,S!g,#*@+]l^N8\"'bLB]f.*_.2(GW\\6F1pRW=[E,h7OIsidDK[>*_U:$/;^'dEORdJX3lS5\\NYI4qDjLDV*\"`3\"eXTG;k#(l3nY>HqOP6:T/^O2r]\")VZb2IX%\\rs_f9bOM,SU5d;VGK.T/p70TB?(W4427-p\\kDT*Y5D24j3/*?WX#HGAOW.$32c\"o?>WXLFmYd3gj]S<jb=#fF5%A[RcXF.i[2FIP)B.C:WQH`b#ei!'lQ$2lrSC/8=d*=#4(!QN\"8$\"`YdHG/R*hqS'u`hZ!49q8qG,0*$O)gqJ\"4(KZ+<cH\"4E+3>#U]$+ZB8ReHR-Vo5j.FFcE?Lc7[n!=%h!.ZQur7;1U/SU'6o#[FeFaLi0IWOu=Q\"pVbSl#Bqp@cA(Dl\"(QmDP3d5?-q9amP.&I[:ct!!#`L?<.HqNot28]0>&=kYt((>&pU*9b*^TgX&.T=ZY79FDZqCQ?\\e/*Adm!R$?A\"mXK?WMl)EEp+!BoO^(Xf\\b>`RPEB+o(0bP\"^%=p%QAB[#NghS7^SouBB(Q3+TI8/a9;A+eVp*T8O/=Se\\<XqShLgT]2Y%LD]C5\\/inWQ<1g3e%UR&@r>(&T`g6:FnnLm%Q6id:D:0J%1jX7gWh#BOLU[&sQqXA4sAHWSlNL7qBad:o?lhVOGUkI1<@en(lnYes*[PT$*?s\"V]r:Z2$q8LnA7?=UFSn+:%'0i>ZF5=_+4*RHlJ*d*0`>$e%+Hqg57?Y$tUm%c_q)V(qZ3^NH-q3SWqKNGY\\;Y-7MDQ;/T2[^eBm/0EbLmSAmFTDE/ACKKa)sIlX.V?a8d(@Q=_UX_#bEOH!\",/BQeE8<cW;rII>ZN$P!VRajq:9K1MN]-8(YKe9E5&p'ZhZ<7@Gf/@jU439'<A'O%LTX<.#>,ZM4/[8U;j;JHl1JK]kmsqu%U7Gc>9\"R+O0-ET9rac#<-rU^WETnIYa$=qKN8k^7i$rJTm%roD[tX,Og3pI:d`lOs=\"!(Ll*.Ji$/lm^4j[J5?VNu@uuzzzzzzzzzzzzzzzzzzz!!&Z^*oHqkdB*qgD3)I2o^TD_5Pa`JXq-\"DEPRWQT6^4bOkn4Lm%/RkDl<SGhKCQb)?9Kqk4,r(:Nl/KIAGb)H[\"HkbJ2uET<Gr%2'-hL6[F\"M]t\"'\"G@^6@`*F>/_m]PglLpXKO)%l\\k9YTOe%*D&MtV7:VsBPF_,0P9!)1aSs)?_Y3g5![8^=nX2ifV'P78m^iQYM4V<a`*g:J$u=S`2r&%;1ZCHUa2U8&ZqEP%\"no`\"WO=V&'hG'Dq*f,fG!N]`?\"ipZm@2s'=OZRje!JA7@/m&X.Oo6VAU9LSQPZIljonpu9(U*$[`J+t+t@C$Q$mK1Q[UIs=+MGINRcFuGUF'2R(>'0#@5.Z5?:K7/1-aU;V,tm+nqWpc)7gB#m=(>3tG?9+\\q<ICnURT<i3N:L)++O6'2^^>kW\"NChX?hWDT<nuE[W^<BjU^5@i`G.F[7?MNmn3f*Ndb?DQ9>B%_tsT;'3'<X8U^JRk>&rkO+(oY-T1dW[IrLDO[YO<:9!cDoPBWKBn6raeHbaV7?tXFSZ_-ODY3/dRJaC9FRsb/`s;[/ejrbcf\"+I(nT4$mgjZ6I5/qNMpGJhH1:o3IhMrY+FC/QA<.?suNCK2J4W@_lq/VP@pZqJNrnK.,R%WT9b%tmjp$!./F%Z(&Ap(n<BLT\\:h6\\r7W06$iN;rbDZQjt'0(nn8Zi>IFGh2I(?f/^TDl$jf^Y='MMjfYUhnKKi26@Q4j&69n!'4)^1E>53=_I<fnbaGWPtlH.ZXQ+f'$%njn'+o4Y)=7*6=I@LCn*N:k\"1OZWoS70B5=b2Q,`[7>hHp<m8&LeY%[+hbm3oE;.\\eTLu4G\"M<Wc-ijWWC`p[\\H.<rUR(lA?%3i[CYBCigC].7_6B['<jdB+lXaqMgc56T>:5C#(_A_*bbHW.@V]<Ss]OXJtR^9)Tc?h=!`rj<87:Wd45N[k':iML/Zp04.L\\^C7pO8#o%De2)B?N;cG[<..EVHpU<N]<s#kcBHh[[iE6SbstXm<h_mR]*O+#@$onl5m*+=o5S%.;^r6GeNC!.R2#O\"mk.CoX3@t[b9lUZ@VtU2$X+[:fh9hHB22`To$ZnOuN'7_YfVqBhS,j_HPuU.TsCMNFinjed9WVIWfqda+5;-Xa6bbpFhms^tPDp?ods3lTb&Zqb@-YL`/@m=`_>^kb@-sJ5klFjD<,i6LSJ*;5Nt=ESmi>3r._mXaN05?H0BR'DEfNc<DAc3E\\QLp-\\65[0&$EXGdSg;c$t:3,=_0`b0U1n)IHlU6;T(0J2p'`Z8&K19-N-ps$iRZ?ku1-ae[QABnd5]i\\^-Fh`Abl`A:XMh;7bM5da9SCo-(GS,8Q1p+>i\"QXr,giW!r*)S\"t;U+P4ok_$Y$#:WtV.X`6II)>CaQ>t(Z3FG.Y[XHMlCkVX:3:s\"!+:CnljRNLl'm\\_=k0?`*6i3V8$\"S.W\"QCj]qS:^oFJ\"S(;F#k0Zm#:h4At7;'kOnqli8t8<'gSq_`t9%04:$Jl.g+h;DJ'o4JdIB_mA4d6s8$XI&A)URT:/)HbSbC\"MaBZ8U*Pqa#Y*CP]:=(O+Wg07L[e^8pmF2]i#:[lU9V7Xr/\",md^A3OLLc=ke(5]'AWqU.UQ-d<@7V)2Hi>$BD5&T@pXOb'1E;A><!JWua^=pNQQIfXbd24hP,%0L7R>L9o$A2;1')D96tPo_Wra8s(2V`2N5`IpcjD3VG\\GCq'C)@l8Ic+4N4f<BBs6@`'@+F2'K2(>B<3TWIq;&:aA[TsUEX1/M1f34fT#URsn;b343(hTO1?6&hJlR%d2XW2s0;Rq'Y/1Hh6O[VZc=oj?V4G*%\\QQ*+/jj]F_MQ9G0\"\\,00qcG6Yf:HAU)[%+hp[%=]5>8,SdY0M\";BBDoAUj^a8<,(ugs%u4MVpEd``o'gY(>ml=EL+gEh6Zj!m+Vd<:%*;4p;J+r'NIbiN6](\"4kRJ)LX*^)>!G%Md'T<+K!jID5&;`M6YCXf-YI<me(l]TALeckQ2*.6Ge]-bn&(djEZ_iq^S)Zr:d:qX;Y#:=)[G`U?C#Al)nXV2D*<BITGFkpN22_)[FoLd%p!@EkmTf0\\X24@CnV@dWbeLB;.X?`-]TIQ85t`&nWJI)KdW?*@UuV!k[_&63`2aGGZNB$7=Rf$egNW/;X:@UUb`\"t:K\\e2k\"Mk)GkJc'G85qR/^0I#g)@U&W01$*W8=/PA@,4q#>`)2.P>PJSlLP[-1`l-k\\mO3BUsOJg?c-AN_5YA[JkUi/*F>6NQu^/!76`UCBsE74+GLZlOg)reu0rXpEFp\")dBnB$!(W$PcSi[rjaj)<O0Uhg(0QR6X]4p'X,[UQ0D_J#65U5L8%:UT/pRYmAP:N;\"Sq^rKO1;#-<k8'n0gD@maJTh0JqkVmF>GRmuhW)2uYjHG3e<aQPXns$;(.;5KK)j_JF>_dZano,Yid$32odM5\\kn*01m/`Qmb>G-Y>#Q\"3bh0MU\"?ZfF?Fm=2WOAVj-1C\\_3RN@L?mb?NTJrN[Fh!&Un9W7\"7[VQA*^CJ7E)=/k`dAf64DV>IXu=X^P?SGK9<D^h((]s\"9?SFN),.TuMHr?n_pb.V(\\1BW0lW$eU8hB.$:X+^XY<L)kGfJE-l)rCVbBhm'+;@t?n.SITLqq]E+'Q\"B>27Bro`[A3fVP;6$:=_[\"qchT0HG9Zh*@(UngA4%qVt\\6HDf!h?SS]V.K2!u(\\jeQY=NTuT[4k`HX#!oH]]oqim9;ZMW6Gk<Za*nsXj,.=6W#.F..D0\"8,FTl%Y5)TG6\\*PC2f(If#k#@;nXiHZb'd1.gp+ikujEi.(,#b5-&PgURF'jYf>8V#PCeZQ(/.^mB8n'q;iXVr;qKU)FmcKWiB#QXlORu>O-KEFgnfm7p/2/9c#ORM^qhJT:PX$BA8jTf#!M@`Q*+*[7?L`B5H-omr(2u[s,U`]H&6t%,=CJ9(%S\"^SU$/gIsefISS`(+\"d2uEmC_1>fq>SG%M`=qi-`Nb$DU(B<Tk#^IC^.Yifb[.WH'kLG7FhV3:L36g=K5Q$nD^D@$;10q,'3FOPVuh/fb7lIPCkbW;T24*n7r5s;.\"l>6=GV?iLf=a)sN#F>4GgD44bFfI7c85#@*A([sDDb@L.O44eBi]_7M(Y?M#8McjfAA,nQ@D*]^N7+)fb%qC^VS19Mg]-L\"n_$U3J*`o-h9q347d+6\\^>&aak`X39.(Ya<BCt\"]&Q80YQ\"]Egm]:m:Kf:4kk'-F2h[;1eWO3pkn+CEog>^mL4Kkib&l1soVu.;h0()Ap/PB].7'5oBOu3AC0`u$R\\Zd)\"!&S1b;<;McZr3`CeL,'?JT,B<NH0mt/3\\*\\RW>l$9J+Q!8=A/^50[EK+&*bKWj>I,L!cV1$=n:B;k@S9MlYrgA\\>\\bV)AJW%*R:tb0pRD8sc0@ep^LKDW0!iG2]PTW6ZA[WF\\aQCWNTp;V6-\"g\"T%63@/_PXH%RqR1Fr;+9A,9,E+*JB-$m'lcQZN/pR&bC.g(TpU</p^<!7q[]Rg,Qo4A1=$Jetau/#$D_S2]hVVbnIJri?0:T.P2V%6hSH(>Uj,>J64T>3+>!C8nX3m8FZOt#'cNNRpZgP>R2=;F?LOBeNbXu#\\&\";qR2\\]8(2&!Qj%@+I(kN;<GIRI6/mf(ZD!#V7=8!TJDjh1/1obZKOiGR0,,M;8Zh=d_?)d+n1[3$>DCYmWe(g4HPS_d`.O'&=:W0.KgFM;:\\Ksa.5<Jt]!#lo)eGuXUUXL_JTP)En;k]1KD9t,Q.T@$]-Wui!SU8JfaWVGlEn;alaPt#B9i[0k0or'XX03@&c=N7I#X]8?djF.-F\"N;JWeOlW#l$,$n<bM+!RHRnPP#Lt<H<ekHkknrLD5GC[O)?\"G5,6Gabg'mu/9A#=*l#</Ip`\"0l]-)^2\"'e5/_+)*6dj[!.e#f`[!k2<Z]a@N>fP?D&-)\\1zzzzzzzzzzzz!!!!aErWu$gF#b!D-\\5%!!\"]Y&P;]oO+\"(rf_J0G*uY+Z0Mu2+F)Pnj3H4UYf7sP1!)2\"&DnN]N;tdp)6.a-\\!!#^EaXc!('EA-+=7/<*H2cpWjV.[pTN>/qe*fGE\\EebK!!\"?_FZ'+*YJ,/Z_+rV&\"i1/qhVIHhPFMjXB'0YO#IstE_VW*QiriPkA.W-Z/QcBr06KP,im5tLJ>E5jbE@^E[5(r<#YFN]o!LTZoLsJDeQmZGcL[u#ir)Vr:KM[=^%KtWn=csbdu.-)!.a$/X6ISP!!'fRX4?k%'EA,@#5N$1+8t8uJ,8Kg7c+dX!:\\CtX6ISP!!'e[m]5Tk.0'@`,jq_t`@1ce^c]@.reKD2q(Lu's2X>M!<<*\"zz!!!#W^jl@8J,fMoJ,/Ba:[.ZFlYjN4`NPRPrSPfupur<=[*KK\"SE8<#[t\"F=a1\"-[_:(V>s\"+-/dJ$9aEWT5lqoNL^^c_2)I%I+aYP[bb++F1Chu3=_^V#'=nF/tM:XrT^1\"G6Nr;8M2<XbtUg%lt!UC4JV1(fLp7@st\\3M-5?>#I\\bpGt/qs5BUL3W<bH8,AGAL[!-_C5SgVl'XU,G5J=!alJ,q,Q4@a5N70p6H.k;4=sGVHd<ik`3XlLJs9odn'%l?Gjf]Ys'=m&9CLf(HUnlSH@LQ#DuW?\"`MnsamYei0hQ_4?27h06PA/kNBQW!W0%;HfW^$3AVC;R-d4!g3d](Y$LUW:]T?F:?l1O)/rUM'1j^2Y9[r7BBp4(9L+7XiQjXNFAcQ@MsH%hMufWdAVlWsajb`g2#'X%gIR*'hh<70&[lf6tX9(1KZCUeI6hBrX-kU/UN\\WcYme\"7Vo[K@U]qGHLg-OQ/NZ:+P3qbQ/>=F)<<qIJ$(>'`C05FHc#=_(+llT].+?-A1kV\\eXr`$ugN6^@;\"%c=@Pge7RZ3n\"%QfVV@j:RA#)_^Bj+r=>lYQQ\"'ahoG''4^1\\6>koL&@4>M\\.\\$meLAuq$JoQV\\;s#2$%BgJHY&8(BrS7CD)<qFg_':788sI^6!7oR;&T;B]J%88;/39)R`.oZ.l(=&pR`@4^RQ%qE42kU=Z*!5%3Jr,aMB:g4kC05)8#iSTl8<gX84^-7?0al\\WAI\"88Ph7bZ:$qoT1o)ek<c`SO%Qs`o[0MIMDQ[jhn`mp>NF=mgf<F3?=)U..6\"Y$Q#sS8$`,qA1oaJ0V15r2Jk?gthSrcq*$3F!nY/!M`\">+W.TIg0Y'eH`E;Nn>m8m*NhS+'Z'<YOJG4YL!Vn0S6-5KV1468^i$;UV;OqIc_;E5h8Am[2\";[L*:?^s2d50Gdda+Jdt4!@)X5]HWU#(LIcBp$t8.`Y:[<)1P4<\",?N_rDbTLQ_beF&'J/;WO^If!N)<ReLuC-C?0icB'NEdN6IF06Km[X_`9rHq5XB:YGA@T'1o'J$Ru$9,AU4$ftDE&a8k^?5@iT$C7OQ5&-0*]t#4F-S1k__HeTQgBi&ZUagDb@CpV;/]t?0MQ5p^fn*(?H4Ij5]HA#l+tNAU5/)@+cLZ:Ekqt\"Qa]=4;@a8`$V%Gq)YYuhoc+,;HhVKl5YdpYh_Nih5SM4/+?FfGjnXe'O/)p);;fh'UN;@]Np![_uV0kf?\\f]7)Y;ZsspsKT[Db%cN&Jm)7%/I+!KUfc]iAol>BQ[TLc.&V%h2_-/Ji>\\c(q<,Er(GgXI)n0i_N_5J4fb]sqk-oapSMD<_dfa]oF+O=nFZFF\\='8Bb.6VV_+q6#\\+b-;DU8T'R>]=Bi4qr^*>+7:g=>,^H-SKC'0k[?hk\"^C7IKR89E\"YT:S0*_qL0cmfNR.8oM<4i[05).=\"K4>-X\"-*S.O+)-YtY=-cl[=qtIW^L3/%QbMdNMF&Q:'IoOe(-/R6TFP:-CaAatTpu!>p!pU8SY\"IX#5C_C55@%*`U0pu9SI8GL'>dQ#?Eat$`\"NDO1FkWU9!H/amEQUkX]3(3l>Nl5QQl0IjeZ:[l+'a[`ssQY<U\\mo3i\\Yk\"0:QlS##m#Q,q+UetYu-El.fOStV9IZp.[A%E#XX46U;/>V!:UqQnFpC=*E8$[3a4>@A/,kqprVa8G<TqST5uhM]Y+<K1t#>RetN3cX<?9Rme?JKmJ!oqZL?WnbJ;][8j-8-i@_Q`au<Vl+9oZM?\"ui`,g2H7?`jlIe@;rXET4/NT]];lOVWR$h0s$]@kBiG]WL?r\"4iA;U29l9'2@*_FTlWpKK-^\"2#rO4)K@G1(9iX4^r@5,LO2eWmdO,Q:bK1LmW?AU+g(\\WSGp+?t's_3:5:XaQ?r=JMF##fUFK[jZ&;29<=)ja*sPnk:[5D#Od.T'C:k6.8$b_]JJJP<_1)g6S:8hj^LdiC1fTO\"l#C:aA]hO3VO!i`i9Rnt!qBiS<8T'+*r='WTqX9KImVL4h%cCn\\ed>HP1OHG8G!KV;#N9jSOA]m?Vt$a2U-dH\"sWWa*<n4r)GX;m,=`LTT#8]pa`:EC8HYI8XoP,[.2BAE8D2OXtK:H@?_W^.318FGq.OP$cTh<4U!1#/&3igAi>BW)2S^@`8<-l$2<V?[l#9IdRBVKV?O?4P?^tBtT'p-,/ZKqS5_8;!%O%@H;u=SD\"cDeR=d0[K?3-Npbd>gaCYGFc0:,-mssg\\=WJ]ICGIF7A#p8-WCE'(GgFKnuc]*&mY!1X-EjdN=&\\RK9*iu^GTn5Wu/M,c^^\\$E6G5iOuE+t#ZYd$GmMr)SrH(%.^`gJJQu\"(Hd?Hr<0?t\\h)8VtABW7k9)GF<^>M0r(Sd7^b6^O^Pu!&_h<*u:I?n[D4M&0\"VJ>^],;]j0idH6=CuW]p2(DS9rOo_QGb5^tCmOsd1K:o=CPR/(r-a5J_)YoRqh5rB.TI8U7NP*cQ[0P5N1;B:22<'ZF-Ga*\"JPFMdVc%m09T4O(WIA\"1ahp6WoYO>4>c75ioOJ9Ohc.3`=DDKCX+_rcnn_4L$+!>$B24oL+5X#3mT=2.a'-8%98\"t#8Ln3<(Zr;Th=hPeJCk:$<=+uk1.^(4-k.7O]+[i=6H\\t,4k2K(4G\":m8,M75M%BN'8#e[Vf_T>PI3cBQT&e,1PfXV5MSlFH9<GdDJ:,k\"R#@#1Q.<TkuC'8Xk:DJQBFm<2JoB*]L9D,r]WZ6>Bo]&`?2D6-rd0dDipqpjeZ9e;hq9.1jt/'&t*KoD7<K&Lh,rf?R_6RipuY#,tGVEh6`04QfmV9,/sF)90_tu*U3<f@CPN+qbSTkY*bmpa@GqRTutURG3]d@`2fnqp\\^ULQ+Ahtoh_KZWN)QJrcLRl&K]&ah'W.qQ\"n.e[\\u26-PT^;.^qE%\\X:EZbG:fP/[`3_TR=\"Wq?`:(ZludT*jlJXJoCK2%4scF<tA<fk#h-'+]O<%Z4&YghbC$^SB+u[V5-p6-o/W3gNHAR,0dkdkr;\\Ch84$)G[qC(\\W@Kmo(%(:DL>j*;4X)`nF'j5O]uR?1I^lI[o<Kmloi7h`Bk<L]o,]uL@Ra2Eq-TA`\"CPS<4+>.<!e#'@GjZ8,*>isrmc9lD,L$8EH4CF]QLoP,k2C]26%>].c[*uOo$$NSXAkeFcV5$ZP7#=\\gCC-gUd_kAggH..Mm$86`>%qLRblQ:aNV`F5RDVi&9L6P&d-n]*lnDMS-TB6E.VN\\R.0K1A05\":<Wg:Hh7ol,\\-TJc\"jmQLl:'an=?b9.WB_NTuu-:^:;-]Th;Q#IlF&nn?H6r+Y,mE6buOUiEZnT(/+<@j;q$YC:RMTSpaBpU\"`<(--X&R*WJf\\p#mM?L<-hfLm3R&6^<#(Xp2jOU@C$2W%uIA\"+43(n[@9U0C4e>R!2J_.M_FJh1R9.o<;'Q:iIY8iK[fTVn2Ohdn*Fh=0$]/S`PMg4mdM$P8B:r[VPQ;P&J4*f=$h=))sO:cXU3kY[H6FG1Ya)Th99qk7#i+q8ckg</H\"!CLFM)cOO@Q:;?N8WW]All;<11j\\YG>5f5+gi1&9nX)O8ug.IV`cN\\I-nB!S`^*ieW5/`X$O289d>LbY*C6.BP5L!FGY&<^uJOG+=+hMCE9sRpl,[Ztu_eRn39l5E&r[O<ud[V-kXj$BBQ$>1_5!kOmq5\\.eR4ILB\")6TTc'P_2?3pfP.D.NE*BZ]h4UOXr4$.Z\":emrQEdbo%nJGLu<3_FR2sFCl$^\"SDUIrD9,O9'g38l47/$21(8?b\"\"AgT?OY:_,9Q$KCGqC\\$_6`.iJo<nF>+8,L:<?f2P77f\"/fiS,.5YVE#[;!,M%&rqK=L,VW#9%X\"ofH=TVr6db>G^7=YC%E.D+/KdW2Y3+?\\*L0ol]Ns(q:EkFf5oZH\\\\d.L3Dt7H\\Y(mfHJmJIiHd'lk$0\"B4AgFVY:\\&6n4W@;iHAZqh!;rB:)qMMrg\\B`\\\">R+'3i_@I#M/'@+]Q\\,&nj?&P`t6'#Atg%qmN-#W^HG'^29hmKt.W:E9I_W6>b=3fSoJ6JX=][C'Q\\`\\'detG]TN_7]Ts#UKd+sh*$O3.c/p@Y&QE^d2qd.@Eo1Sia\"q\"1\\jf)*)'$*=kM<T$+@K:][jk:-1.X%%hgL4h&PNU;Z4\"QR3n9Bqt#.ZlW>+VeV9Y.].2`@B0S$GNslOij;6D8k)\"8rKkc]Rs$,nlQe^?P9C*Lpq:-Y.)ZpV`D/sLZ,4Uji4as9hmYq0/fG?PTAYhpgP1hCQIJQ\\%6]=NUaL=&_?rk5boG=2<rdM<&s;7(m8k-W)7n!0>8oj.]Ie*%Xd/poJ1Sl^!\\`:$$Q31c:N9R:aM8Bg3&)U<Hc:c5UYg%M`4JeD;6j.e[>VD6p3-ZjFhStG20[p1DI@,BCaMU/]o#,jnkho%bLsF^*0!>ZjTkDZ[/WXL[T<cM\\b^1e?mM:\\%7\\gI$*RV-T!DfRYE<.Q/e\\S8ma_\\3@r(;c6jF.m\"iEPA%rIs(Z,5$h0SAFWO=*:QMpTfnHIi(QP5hEE$SEIE3&ds[&plLF+u/iVN\"RRO\\@rLNaeb[,s@IjNkVc*It3gLmF>4,d\\98CcA$XKe21>Oeh0o^/5f60.PDgB*)>%%h+9+rfb*\\AStpoUn,.*jVSc>L97/sfa4-=ecH2^5:8/!F!M03$bg%9KGJPGZSkHE]>7(ii\"lm>r$d;h..Z]RreKI[r2AOuIWK9nA`+-Ej73*(I<;?)+Cse&U'WN,g.JoCOom<8d<7t(GPf+TN&f%G5Lj(1ZT\\^,R[4PIsNHd`@-fji2^,%ei+20ilP@q9nnP1T_[e,PI=H=YG?iM=`HDm!I_LA7(?.\"sFbU-3sV.(q9hOS/kgV6T'FZN]OCG6j37ApiU;ppjo]c?&I6^:WpmMF\\dIf3!5l*WjC*UtRGPK\\`@2c/7'!Z@SE>HWW/nXM:)lY)$CE')bqpb'9rnVOjeL.f\"t6C%J:4Pc--bG\\3YmAh2+Ut3CXL?Z5^&JU('6`5ugA^n85/,,gun4N@M,sAWQ3[b`4<s#PV$<9:giK*lPBtDid*Hsi8*EQ9#$k[EN[X2o0;f,1\":o43\\H>82)E;T[qP5E3hE!5dNf.m!n.*eC,)i`q%UPb?f#'[-6]PDMP:aQ(IFPH]17]C^)UuM_%]l^2nqn/.<3+$m1\\uF,I=#!ZGO\"4*hIJNOp([laO:aOXFl!LTRFGK*?*4ALOD#`056BrQEf0I#TgQK&#%1#s;Rj:tTTA+g]>(\"r]U9;%SmDe*<SZ4B&7p(fr;`-W)h]$rq*c'(9S\"s\\gK!kQf)<l.;IjR]pEfk)bAbF([@J**cGC1oOB\\eV@/b\\tVcc;g'$F21U9\"Oli(jDS1Wf!nK8>cep:)rNTdR+s2De,m%GpW7Xg>0Qf2,J3XQ#.Tm<!e\"i\\*\"]P=P=\"\\^S8hCq$e;rrL9]=bTj2&RgCqM$J7@-hi]KN;A<X.4KkJsHhHWZ5bId3Pu4BM>fi%bUUhHMVj=Wtikp0:;!#W[L5P,mSKC:lSkp^l6N_IUWbqQ.Tur%`.YhSar18Pk>Wu%!$#o#U%#Z=2V]u#jo\\?ja?)TO#Q]*&]7=0/7MV<,7h<B?Hj2Ldl9gb3<r)9RmI>E'H:aP4kA[K$^3o@_kl-<3h572#&FuQ(FHG]/NgEKUBHCWgm3$L![,8FmrfF6o7]EXERBHtDU*O9QsK_8;`!Go4_;o(D+R400#]$'%?O1^QDmF@q+Tt:6qf>!mELhOAh<q&Z)mr\\S&e%P\"@RjqCZIqeboiuc?[qOPYI6BrQm^;MbE$sV3k:UMcUG4CIQKLt=#b`EKUs$&;-`f;QuFEP!l=QJaqWff`G&_9ms:\"?h?m7#4`e'4d4*hQaoUca2A)AP#Qs2L/OaJV9#n_A0^G2F]nS#5@f0l<kpLi5c=i@?C=KIT'2q!WmpWOCp2aG?@*cMgaj<,pOLHj?e39W&apQ.6qp=69]Wk%5<EK7(Xp*P`0\"S<=tkJajB,'f,O_[\"3?rqK8VB=PA3!4]prj1O5p>$[9]&)9<Snm!-P[e95&]%SsJa_.M$BfpHfs3VeA\\IhJCO]O+k)?$sJgE/*ZH7\"hro\\>`Z(?&R$G<ZDWU9`sE%Ztll%LSVuA60U6Xh&l\"%$A]SBl;I5/.]L(_3sWAATurC?HZ-u]fV?*MF!@A[0g+!hgt:B$g5VHB#rBM#X%aXeIhgkKG\\>H@d2p8&s(^^&T'`$]&_;t5S\"\\0k+A[Jg-3!0=>k/1emFnW8P&lBGZI8]f8fO0bPq<f]IuK`'SHlHS.QcXlVF`t3*,hLYgN7=XW]_*p0&BW,apBHVKjIW6#:Idab`Bo)[J6[dY`t1JOA`nsWVY#9D0+ePOR[n18_uY`d^6^!FEG_<Wn]ei\\a`8CV3>2=.U0(E<$/;nHOaQo<V?TC#\"J!;YS,/i:&@e#8@:tX^4NIg31(@+Be7Mj'2F<4(MBr5EFmO$N8^BRBt'l+rm>g(\\>#VhoP`d='&KM=f)hOYg0S(!%QW'5aEXUc;:R*pflFbAMbgtPfoQlIljMCKPAEMu]\\B;8P;s^dY[lL&fuaVt:5:=.nA:otTiU\"V?W;3.%9;C4G:ej+c'p5Wb,oV$fYHs?_7gf\\mcZ2*:m%Vn;7D]bAP8:l/A@@AgGCUXb._8HopP8s-l<=Nc!<-$g8!Rm^R_6KY\\]O;md_`+\\jANnC[l.Zd&KU7ZiqM]@\\ZaG*sbLm8:#S^No99'f&OU`6^:ltL>e>TEPnO^(ol@TY?Qrb8b&(;6Bs.13o#<5G.20n6Buuhn%TD%b)?#:2U,D]UtVSOdsYk76Tcagr*<)mOq[DLq*Z*@D@AReEDGkn'tIe3no,=PeW#;-L&AoLOfR9Trk\"BbC4)`C,eI9rb/XojDQtO1]TYX[ZDCU#&o[:3af[sq6c!Kb_q20tfAsBs-YJTAb6;7a_q(9H:ul)a&te6T02K[<kX7a*0%Zg[bXZTP&'P34W1\"4$>n9qQ-!A+A`Q[SaL+9[J*0p:0(TM;N3/oq)hKG7j-<)u>S3\\lW4`rGc[E_a8UfoB1Msmk`r`*u*n31(>K[X^+(@eZ'Hc\"m@oXR4<&rj=jhu(&;dNpXid<+ecPu+;jID*=PRF\"G6<GmA.+F\"s$b*IpY9\"_f\"pDqR(6BspS-I_JD-+FSuF_B`fc`5Q[OV<W5A]qWHVVjXMpYV,eB/oWs_ao&TI4p3&-s2Ca=M^H>h7T^:TusKJ&_!4</'R1/LFS(%B^e,NPq@,;LRI>3<^N(->4l\\n_=*,#fTgQM<*Rk30B@erl_-q`S6WMd]`5aE='e;C[sIJe07*-roim/@fbIkaU+Mof>%&nELFUJR*)/)k^HY2l\"&5`\"V><BAnbl.MjrC'e6nn9=<f=f>`X^0?k\"2sLY\\--ZHmpG]>n9qQi=VduS)j1c:3WW1%olXr7([OIei8Z/g+%h,nGr:-U(o\"2H)S$]Vrrf1KD(X0\"q*\\ib*M=d9)LIqD_41h,ub2.4K(_4U(NN28=sNP<N65[ZD*#9'8#d'j)f@IBYr*gb=.`m'^bpM-kE/dI?Cjceu_\"R)4qfAk\"@5Kj<[-XVDk_DmVc(di`000*A\"]tcVfHS.Vseg6,<s`UeV?Dq<>4AePrL`.3(r-$Uo)&l`FO'\"R#UQcO![u'44>E**;:2FfkaHTlfU[%O+]S;:_igWYBUJ]aa?iJD:R,8ua5dD*/h\"\\_g`BZ,iJf.!Prib*GL=16,-4)q`gi<*;U%X4t*FF-0Os>@frnWWh-5-RNUtE^J50oI\\PSKIc5BDjbi25teD(jlb]*HdfA4DhD9Q[4(OF0CgU;'gkT*=IC=3=iu;n>rq`7CKaI!PQnr[#Z\\;i$<;t0LKZN`KIUu(DibG(=SZB<C!TQRGu?4,:n0%tVp,O'G;Uit>WGT!d'1Z&%lWQcc,e/eg^YK<Ye\"P2F^+3&;**KEM*8c$&?797cI6rBhU$*uYd.7Ipo_cHTusKJ)H_p2MhNWL+uACDGGdrKWFm578ZG3cX\"0Cd,Al/[3?`E9h/YhG(%(iUL@MYX(H]stQ1Kd_l8'qDp`unQh%l\\VdJE^K/t;mY^>Yd.rN1?K(Zb$a]3QVi8crG$T/fl]PtV:\\^-YYp;X1KhDmut7;5B\\go/uCX;CsZhEIE5nn?r593?^%0Y:\"O/@7Kh<oec%RWoWuRgDF2b8N,CdH06S=D7o/8PsaJeiM\"E-!OENLkBG@QC[6;W.TG*LZjJ>[#]JNq=/]\"H-._#ZWnj9!iJ'f\"5M8.]eKP<!V12K?fMOS,\\b4[$/Qg;*?hgkZ!28RJMI=q1G6\"@7W)C4@rlp1*$oKqBabu^lJ$Z.'X1p2iHbU8;f*GBb[-hc=G'5H-`V,?hjb-2'fO:Yn@@eH:.1]4^_^o)5*_9i:k%!P,l4XIJ'-48@lJNFmf8ISti,$`h$1@guG7:Y1[o6(=BAL<)#8Uf:Q2>@,',RbHhl9HSgR>'G<2^.([WIlR&7!Vn*4=oA$WYJDNM?A0C?ru+LZ-[[M:hu0/No<8r*6q_rXq5bs&\\^\\@_#M?Z9Rtd.oSklnASbA9!\\G#klsX%.V>/nTh>7Dq-j/0L):c-j?`ai,p(s@\\hD7U@_?gX7]<VhcSqMT^2-fG+Y$GOmBDT(Xt0Bgl;@D]UDArO9\"!0M3h26'jk&Cs8.dl@;2\\7^^Sn?dHP=N:(OI'%5G\\>)<08h>?N6G(VP-UmE:`T2XjGt(:\\:e>WLYg?C#MmhFPU\\&Q^33=7;@8E.LCthn#m8s#(sFD#o]61IQsiSRn$*G+e_MILXLaIat;1@XPQDeEm_B?WKmn&_i]YMb5i(TV2poUntp-'2W7E!:iTWalO<\\N$<HK<j5PDueZ.r)L+9ZqNAU5oZpJDf#%%!!nZaleVkpuTf\"M'gCeXmhETUXjH-\"U^[KQ'p@[.rRmtbnj[\\[Z.i5K@U3&,bN3\"W9>qVPL0V:U0H?amRjfHa30F^U^Phl3U+(\"37FlsNC&\\AJ_'3?bm.iO)Fm<=[XG:5QI=:L@Rr8OfhO#l`%OdhdY']2G17bt5De;`/03hh!G_\\#PA<T(_43F@#7M]i%RNqSos)ekT2&n]*Ub?UXg`0:#/F*P/7mmN'S#ac@t\"8pkbTs1.RfH=qsCH_i+#P@WoB<U$%/+$3$nBm@$)cV`;42<Ds$`mL?`LR`=12TfC-!836`CRm[L1[=AoE5U_\"))X#dr0_I\\6L8s3e!7Y]U,`O&b9Dau(GAeBfK9%V4)ab?-ePuP-'d5mifmZh@smUJX\\D324l)C[TqV_Z<VlGN6n:^D2sid5oMj4eBKa+:Yp6s?qmeFE_p]'p_m+hE-a0AmJ7,r\\.Oks9r0/^$[6RpYKQ\\`Hip#%[9ijL-l8gFFF\\hq0Xa/Y!Mm(Qi-XMa4imm\\?GlgD`Qli%;=t=>W^4#Ff37lKBhX5KfrG^fd,cMfro-u?BCSXYVktsQ%mU,f-CNU/ZQ@<?.J8\\&l':&@O2#,+$8@28ofPUl'4%HdU,Um)kfIDAq6[b);bPhKHHAk;S:\\r-/5t\\`D$u<o/F_NI(j\"Oi:+.0A.c[YP'E2)e0%?LKK+[)@S3FO9Se1*^)]BF$Y42/)S.EZ6aWuX8teVe6/n[+fHpKEh_dheJh-h]0!N`!F/n@f)'f(P0s_PT-U+7Y[Y30Kd!Hp;\"aqqP\\Fr_7]Io*/=n_^/RAWj'o39;A_LO)\\kKFD`D%Ap.prSEi:_.qp0&Is1\\1Uk1b+eAWe6)GigkcdRq92lClA?n#;<)Gn&5(\"9jmh_i'G[R`Vn5N1&HVRJPHOEAC@kF)>,oKT59SGp@`^/?boa\\sNN/C5T]@qf3EkL\\V$l;@]N#:t-q=P\\?e-d3-m/ar/ejp\"fmOSk5I>jHC7fL]Z\"I[43`IlMqf8pt^C@b&$EB.sM<Di+D]XWus'812DU7IrlIWHmKDn5RQJk@Q!J5)Q4?VKX^/9rD@ZeZi'S7IPBTa-^`eQ1drL-.9mg7]*42SaGYaIbbA`:Zh;&q8fHXnmcHRdV4nlRF\"k+ND:k6^;%L,WL]IB^?]Y2a+p9^4+%7pP&Ss$?0S+dgA/'D-nFaJ-_q\\0/MJiDMYS6BF\"uC3HY_0H9*9WcM/tgc(SAoMeZ7!WfW%1e51m?j2;3ntG/:jcTDkc,VA&P2<.EqC*TpUD91R%eVV9IbGiIh\"nH?j\\K_jKOk<]thotdbno?48A`3dWl3bs%rXB93TagtT&V`ui*1=T9uK\\JMQ<noIiS=[XZiQ5#=6@PFW(%82t8j=;=rLW$Q:2-D-jiKX8W9RWJa34.db.c=tm,(\"A?c0d2hLSYIb^!G%`m^QXg1M;kh^McqqDq&((M@'^GQLTHn7=XKoqTieXuEE08W$\\2X/X(e-MK9tER&p3/nK[V49\"p\\c14=1p[i][rL@oF`DU\\)V,+kgeT:3>SYTV:qJ::Q\\P^nf*06HPF-T*oU6TgWr<s@T4'&p@@$q)pr`XUJYiGA1@*?s\\HV=G.:Lm[aa()+e,66*E`FpRrXl1\"FF3\\XGYcPb0^M+VeoQN#nH(/:_E.HQ*b2KP<rH)qLr#)pR!e>Gl20XII1@r<^/m9$JVQ_?M+C!ShY*S9T_ZIWcGB&mr5*]<e!WW4\"PbOGlhck@G@50&:!!&t]b4fcp-W/4irE0+#i)T^Sc[WL8d!g+bq=QZe2QQZ\"s8)2+Q2G];!!'er;fOQpIf/tR^\\mnG^9'IUlq`-0gTQ,(]6(M2]^j#B!!)d\";TliCnB*4sq8\\!\\f+_elaJERc-,h4q`kM<Cdh86'B1ihuD/]ITi8[AqrtGVnMH1eM[X@V'?S+dZBF75s4*E6se%!Mk@fQMu@AR)!`I+nJLEHa#!4[HKH'P+Vi=X5<Z'ac^!!#:P]C17ElJ#+d^M[D)r9,Lm9nAJR[/^1,q`au;O\"#6c\\*j5ZL6A]KCG,YfT[`H1r0OV$rUe&^IT8<hq=SZUpSYe*D=ikk!!(l.'O:Rj^]2?[POR.p?*!#+5PsQJjk$eXYsg&@!'iL#IK)YA6h4aZ*<?-?zzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzz!!!!=p`D;UgV*~>";
const LOGO_MASK_A85 = "Gb\"0N0b\"+:%)=Q3j\\KX1ODCk,,KQ-q!7C]S!:DQO+>XKM1CbN`%NmP;+>XKM1CbN`%NmP;+>XKM1CbN`%NmP;+>XKM1CbN`%NmP;+>XKM1CbN`%NmP;+>XKM1CbN`%NmP;+>XKM1CbN`%NmP;+>XKM1CbN`%NmP;+>XKM1CbN`%NmP;+>XKM1CbN`%NmP;+>XKM1CbN`%NmP;+>XKM1CbN`%NmP;+>XKM1CbN`%NmP;+>XKM1CbN`%NmP;+>XKM1CbN`%NmP;+>XKM1CbN`%NmP;+>XKM1CbN`%NmP;+>XKM1CbN`%NmP;+>XKM1CbN`%NmP;+>XKM1CbN`%NmP;+>XKM1CbN`%NmP;+>XKM1CbN`%NmP;+>XKM1CbN`%NmP;+>XKM1CbN`%NmP;+>XKM1CbN`%NmP;+>XKM1CbN`%NmP;+>XKM1CbN`%NmP;+>XKM1CbN`%NmP;+>XKM1CbN`%NmP;+>XKM1CbN`%NmP;+>XKM1CbN`%NmP;+>XKM1CbN`%NmP;+>XKM1CbN`%NmP;+>XKM1CbN`%NmP;+>XKM1CbN`%NmP;+>XKM1CbN`%NmP;+>XKM1CbN`%NmP;+>XKM1CbN`%NmP;+>XKM1CbN`%NmP;+>XKM1CbN`%NmP;+>XKM1CbN`%NmP;+>XKM1CbN`%NmP;+>XKM1CbN`%NmP;+>XKM1CbN`%NmP;+>XKM1CbN`%NmP;+>XKM1CbN`%NmP;+>XKM1CbN`%NmP;+>XKM1CbN`%NmP;+>XKM1CbN`%NmP;+>XKM1CbN`%NmP;+>XKM1CbN`%NmP;+>XKM1CbN`%NmP;+>XKM1CbN`%NmP;+>XKM1CbN`%NmP;+>XKM1CbN`%NmP;+>XKM1CbN`%NmP;+>XKM1CbN`%NmP;+>XKM1CbN`%NmP;+>XKM1CbN`%NmP;+>XKM1CbN`%NmP;+>XKM1CbN`%NmP;+>XKM1CbN`%NmP;+>XKM1CbN`%NmP;+>XKM1CbN`%NmP;+>XKM1CbN`%NmP;+>XKM1CbN`%NmP;+>XKM1CbN`%NmP;+>XKM1CbN`%NmP;+>XKM1CbN`%NmP;+>XKM1CbN`%NmP;+>XKM1CbN`%NmP;+>XKM1CbN`%NmP;+>XKM1CbN`%NmP;+>XKM1CbN`%NmP;+>XKM1CbN`%NmP;+>XKM1CbN`%NmP;+>XKM1CbN`%NmP;+>XKM1CbN`%NmP;+>XKM1CbN`%NmP;+>XKM1CbN`%NmP;+>XKM1CbN`%NmP;+>XKM1CbN`%NmP;+>XKM1CbN`%NmP;+>XKM1CbN`%NmP;+>XKM1CbN`%NmP;+>XKM1CbN`%NmP;+>XKM1CbN`%NmP;+>XKM1CbN`%NmP;+>XKM1CbN`%NmP;+>XKM1CbN`%NmP;+>XKM1CbN`%NmP;+>XKM1CbN`%NmP;+>XKM1CbN`%NmP;+>XKM1CbN`%NmP;+>XKM1CbN`%NmP;+>XKM1CbN`%NmP;+>XKM1CbN`%NmP;+>XKM1CbN`%NmP;+>XKM1CbN`%NmP;+>XKM1CbN`%NmP;+>XKM1CbN`%NmP;+>XKM1CbN`%NmP;+>XKM1CbN`%NmP;+>XKM1CbN`%NmP;+>XKM1CbN`%NmP;+>XKM1CbN`%NmP;+>XKM1CbN`%NmP;+>XKM1CbN`%NmP;+>XKM1CbN`%NmP;+>XKM1CbN`%NmP;+>XKM1CbN`%NmP;+>XKM1CbN`%NmP;+>XKM1CbN`%NmP;+>XKM1CbN`%NmP;+>XKM1CbN`%NmP;+>XKM1CbN`%NmP;+>XKM1CbN`%NmP;+>XKM1CbN`%NmP;+>XKM1CbN`%NmP;+>XKM1CbN`%NmP;+>XKM1CbN`%NmP;+>XKM1CbN`%NmP;+>XKM1CbN`%NmP;+>XKM1CbN`%NmP;+>XKM1CbN`%NmP;+>XKM1CbN`%NmP;+>XKM1CbN`%NmP;+>XKM1CbN`%NmP;+>XKM1CbN`%NmP;+>XKM1CbN`%NmP;+>XKM1CbN`%NmP;+>XKM1CbN`%NmP;+>XKM1CbN`%NmP;+>XKM1CbN`%NmP;+>XKM1CbN`%NmP;+>XKM1CbN`%NmP;+>XKM1CbN`%NmP;+>XKM1CbN`%NmP;+>XKM1CbN`%NmP;+>XKM1CbN`%NmP;+>XKM1CbN`%NmP;+>XKM1CbN`%NmP;+>XKM1CbN`%NmP;+>XKM1CbN`%NmP;+>XKM1CbN`%NmP;+>XKM1CbN`%NmP;+>XKM1CbN`%NmP;+>XKM1CbN`%NmP;+>XKM1CbN`%NmP;+>XKM1CbN`%NmP;+>XKM1CbN`%NmP;+>XKM1CbN`%NmP;+>XKM1CbN`%NmP;+>XKM1CbN`%NmP;+>XKM1CbN`%NmP;+>XKM1CbN`%NmP;+>XKM1CbN`%NmP;+>XKM1CbN`%NmP;+>XKM1CbN`%NmP;+>XKM1CbN`%NmP;+>XKM1CbN`%NmP;+>XKM1CbN`%NmP;+>XKM1CbN`%NmP;+>XKM1CbN`%NmP;+>XKM1CbN`%NmP;+>XKM1CbN`%NmP;+>XKM1CbN`%NmP;+>XKM1CbN`%NmP;+>XKM1CbN`%NmP;+>XKM1CbN`%NmP;+>XKM1CbN`%NmP;+>XKM1CbN`%NmP;+>XKM1CbN`%NmP;+>XKM1CbN`%NmP;+>XKM1CbN`%NmP;+>XKM1CbN`%NmP;+>XKM1CbN`%NmP;+>XKM1CbN`%NmP;+>XKM1CbN`%NmP;+>XKM1CbN`%NmP;+>XKM1CbN`%NmP;+>XKM1CbN`%NmP;+>XKM1CbN`%NmP;+>XKM1CbN`%NmP;+>XKM1CbN`%NmP;+>XKM1CbN`%NmP;+>XKM1CbN`%NmP;+>XKM1CbN`%NmP;+>XKM1CbN`%NmP;+>XKM1CbN`%NmP;+>XKM1CbN`%NmP;+>XKM1CbN`%NmP;+>XKM1CbN`%NmP;+>XKM1CbN`%NmP;+>XKM1CbN`%NmP;+>XKM1CbN`%NmP;+>XKM1CbN`%NmP;+>XKM1CbN`%NmP;+>XKM1CbN`%NmP;+>XKM1CbN`%NmP;+>XKM1CbN`%NmP;+>XKM1CbN`%NmP;+>XKM1CbN`%NmP;+>XKM1CbN`%NmP;+>XKM1CbN`%NmP;+>XKM1CbN`%NmP;+>XKM1CbN`%NmP;+>XKM1CbN`%NmP;+>XKM1CbN`%NmP;+>XKM1CbN`%NmP;+>XKM1CbN`%NmP;+>XKM1CbN`%NmP;+>XKM1CbN`%NmP;+>XKM1CbN`%NmP;+>XKM1CbN`%NmP;+>XKM1CbN`%NmP;+>XKM1CbN`%NmP;+>XKM1CbN`%NmP;+>XKM1CbN`%NmP;+>XKM1CbN`%NmP;+>XKM1CbN`%NmP;+>XKM1CbN`%NmP;+>XKM1CbN`%NmP;+>XKM1CbN`%NmP;+>XKM1CbN`%NmP;+>XKM1CbN`%NmP;+>XKM1CbN`%NmP;+>XKM1CbN`%NmP;+>XKM1CbN`%NmP;+>XKM1CbN`%NmP;+>XKM1CbN`%NmP;+>XKM1CbN`%NmP;+>XKM1CbN`%NmP;+>XKM1CbN`%NmP;+>XKM1CbN`%NmP;+>XKM1CbN`%NmP;+>XKM1CbN`%NmP;+>XKM1CbN`%NmP;+>XKM1CbN`%NmP;+>XKM1CbN`%NmP;+>XKM1CbN`%NmP;+>XKM1CbN`%NmP;+>XKM1CbN`%NmP;+>XKM1CbN`%NmP;+>XKM1CbN`%NmP;+>XKM1CbN`%NmP;+>XKM1CbN`%NmP;+>XKM1CbN`%NmP;+>XKM1CbN`%NmP;+>XKM1CbN`%NmP;+>XKM1CbN`%NmP;+>XKM1CbN`%NmP;+>XKM1CbN`%NmP;+>XKM1CbN`%NmP;+>XKM1CbN`%NmP;+>XKM1CbN`%NmP;+>XKM1CbN`%NmP;+>XKM1CbN`%NmP;+>XKM1CbN`%NmP;+>XKM1CbN`%NmP;+>XKM1CbN`%NmP;+>XKM1CbN`%NmP;+>XKM1CbN`%NmP;+>XKM1CbN`%NmP;+>XKM1CbN`%NmP;+>XKM1CbN`%NmP;+>XKM1CbN`%NmP;+>XKM1CbN`%NmP;+>XKM1CbN`%NmP;+>XKM>?TX;`;~>";
