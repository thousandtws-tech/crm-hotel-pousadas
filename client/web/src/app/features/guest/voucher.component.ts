import { Component, OnInit, computed, inject, signal } from '@angular/core';
import { ActivatedRoute, RouterLink } from '@angular/router';
import { CurrencyPipe, DatePipe } from '@angular/common';
import { Meta } from '@angular/platform-browser';
import { MAT_BOTTOM_SHEET_DATA, MatBottomSheetRef } from '@angular/material/bottom-sheet';
import { GuestService, VoucherInfo } from '../../core/services/guest.service';
import { SeoService } from '../../core/services/seo.service';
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
            <h2 class="font-serif text-lg sm:text-xl text-[#054054] leading-tight truncate">
              Voucher da Reserva
              @if (v(); as vx) { · #{{ vx.reserva.id }} }
            </h2>
          </div>
          <div class="flex items-center gap-2 shrink-0">
            @if (estado() === 'ok') {
              <button
                type="button"
                (click)="imprimir()"
                class="px-3.5 py-2 rounded-full bg-[#032B38] text-white text-xs font-semibold hover:bg-[#054054] transition cursor-pointer"
              >
                Imprimir / PDF
              </button>
            }
            <button
              type="button"
              class="w-9 h-9 p-0 leading-none rounded-full bg-[#EEF3F5] text-[#054054] inline-flex items-center justify-center hover:bg-[#DCE6EA] cursor-pointer"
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
        : 'min-h-screen bg-[#eef3f5] pt-28 pb-10 sm:pt-32 print:bg-white print:pt-0 print:pb-0'"
      data-lenis-prevent
    >
      <main class="mx-auto max-w-5xl px-4 sm:px-6">
        @switch (estado()) {
          @case ('carregando') {
            <p class="py-24 text-center text-gray-600" role="status">Carregando voucher…</p>
          }
          @case ('erro') {
            <div class="rounded-2xl border border-red-200 bg-white p-10 text-center shadow-sm">
              <h1 class="text-xl font-semibold text-red-800">Voucher não encontrado</h1>
              <p class="mt-2 text-sm text-red-700">
                Este link é inválido ou expirou. Fale com a recepção da pousada.
              </p>
              <a routerLink="/"
                 class="mt-6 inline-block rounded-lg bg-[#032B38] px-6 py-2.5 text-sm font-medium text-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#032B38] focus-visible:ring-offset-2">
                Voltar ao site
              </a>
            </div>
          }
          @default {
            @if (v(); as v) {
              <article class="overflow-hidden rounded-3xl bg-white shadow-xl print:rounded-none print:shadow-none">

                <!-- cabeçalho — banda larga, estilo confirmação Airbnb -->
                <header class="bg-[#032B38] px-8 py-8 text-white">
                  <div class="flex flex-wrap items-start justify-between gap-4">
                    <div>
                      <p class="text-xs font-medium uppercase tracking-[0.2em] text-[#8FBECB]">Voucher de reserva</p>
                      <h1 class="mt-1.5 text-3xl font-semibold">{{ v.estabelecimento.nome ?? 'Pousada Espírito do Mar' }}</h1>
                      @if (v.estabelecimento.cnpj) {
                        <p class="mt-1 text-xs text-white/70">CNPJ {{ v.estabelecimento.cnpj }}</p>
                      }
                    </div>
                    <div class="text-right">
                      <p class="text-xs uppercase tracking-widest text-[#8FBECB]">Reserva</p>
                      <p class="text-3xl font-semibold leading-none">#{{ v.reserva.id }}</p>
                      <p class="mt-1.5 text-sm text-white/70">{{ v.hospede.nome }}</p>
                      <span class="mt-2 inline-block rounded-full px-3 py-1 text-xs font-semibold
                        {{ v.reserva.status === 'Cancelada' ? 'bg-red-500/20 text-red-100' : 'bg-emerald-400/20 text-emerald-100' }}">
                        {{ v.reserva.status }}
                      </span>
                    </div>
                  </div>
                </header>

                @if (v.reserva.status === 'Cancelada') {
                  <p class="bg-red-50 px-8 py-2.5 text-center text-sm font-semibold text-red-700" role="alert">
                    Esta reserva foi cancelada — voucher apenas para referência.
                  </p>
                }

                <!-- faixa de estadia — horizontal, o "resumo" do Airbnb -->
                <section class="grid grid-cols-2 divide-gray-100 border-b border-gray-100 sm:grid-cols-5 sm:divide-x">
                  <div class="px-8 py-5">
                    <p class="text-xs font-medium uppercase tracking-widest text-gray-400">Check-in</p>
                    <p class="mt-1 text-lg font-semibold text-gray-900">{{ v.reserva.entrada | date: 'dd/MM/yyyy' }}</p>
                    <p class="text-xs capitalize text-gray-500">{{ v.reserva.entrada | date: 'EEEE' }}</p>
                  </div>
                  <div class="px-8 py-5">
                    <p class="text-xs font-medium uppercase tracking-widest text-gray-400">Check-out</p>
                    <p class="mt-1 text-lg font-semibold text-gray-900">{{ v.reserva.saida | date: 'dd/MM/yyyy' }}</p>
                    <p class="text-xs capitalize text-gray-500">{{ v.reserva.saida | date: 'EEEE' }}</p>
                  </div>
                  <div class="px-8 py-5">
                    <p class="text-xs font-medium uppercase tracking-widest text-gray-400">Noites</p>
                    <p class="mt-1 text-lg font-semibold text-gray-900">{{ v.reserva.noites }}</p>
                  </div>
                  <div class="px-8 py-5">
                    <p class="text-xs font-medium uppercase tracking-widest text-gray-400">Hóspedes</p>
                    <p class="mt-1 text-lg font-semibold text-gray-900">{{ v.reserva.hospedes }}</p>
                  </div>
                  <div class="px-8 py-5">
                    <p class="text-xs font-medium uppercase tracking-widest text-gray-400">Pagamento</p>
                    <p class="mt-1 text-sm font-semibold text-gray-900">{{ v.reserva.metodo_pagamento ?? 'A combinar' }}</p>
                    <p class="text-xs text-gray-500">{{ v.reserva.status_pagamento }}</p>
                  </div>
                </section>

                <!-- corpo deitado: conteúdo à esquerda, valores à direita -->
                <div class="grid lg:grid-cols-[1fr_360px] print:grid-cols-[1fr_300px]">
                  <div>
                    <!-- dados da reserva -->
                    <section class="border-b border-gray-100 px-8 py-6" aria-labelledby="v-reserva">
                      <h2 id="v-reserva" class="mb-4 text-xs font-semibold uppercase tracking-widest text-[#032B38]/60">
                        Dados da reserva
                      </h2>
                      <dl class="grid grid-cols-2 gap-x-8 gap-y-3 text-sm sm:grid-cols-3">
                        <div><dt class="text-gray-500">Canal</dt><dd class="font-medium text-gray-900">{{ v.reserva.canal }}</dd></div>
                        <div><dt class="text-gray-500">Reservada em</dt><dd class="font-medium text-gray-900">{{ v.reserva.criado_em | date: 'dd/MM/yyyy HH:mm' }}</dd></div>
                        <div><dt class="text-gray-500">Status</dt><dd class="font-medium text-gray-900">{{ v.reserva.status }}</dd></div>
                      </dl>
                      @if (v.reserva.observacoes) {
                        <p class="mt-4 rounded-xl bg-gray-50 px-4 py-3 text-xs leading-relaxed text-gray-600">
                          <span class="font-semibold">Observações:</span> {{ v.reserva.observacoes }}
                        </p>
                      }
                    </section>

                    <!-- hóspede -->
                    <section class="border-b border-gray-100 px-8 py-6" aria-labelledby="v-hospede">
                      <h2 id="v-hospede" class="mb-4 text-xs font-semibold uppercase tracking-widest text-[#032B38]/60">
                        Hóspede responsável
                      </h2>
                      <dl class="grid grid-cols-2 gap-x-8 gap-y-3 text-sm sm:grid-cols-3">
                        <div><dt class="text-gray-500">Nome</dt><dd class="font-medium text-gray-900">{{ v.hospede.nome }}</dd></div>
                        @if (v.hospede.documento) {
                          <div><dt class="text-gray-500">Documento</dt><dd class="font-medium text-gray-900">{{ v.hospede.documento }}</dd></div>
                        }
                        @if (v.hospede.nascimento) {
                          <div><dt class="text-gray-500">Nascimento</dt><dd class="font-medium text-gray-900">{{ v.hospede.nascimento | date: 'dd/MM/yyyy' }}</dd></div>
                        }
                        @if (v.hospede.telefone) {
                          <div><dt class="text-gray-500">Telefone</dt><dd class="font-medium text-gray-900">{{ v.hospede.telefone }}</dd></div>
                        }
                        @if (v.hospede.email) {
                          <div class="col-span-2"><dt class="text-gray-500">E-mail</dt><dd class="font-medium text-gray-900">{{ v.hospede.email }}</dd></div>
                        }
                      </dl>
                      @if (v.hospede.acompanhantes) {
                        <p class="mt-4 rounded-xl bg-gray-50 px-4 py-3 text-xs leading-relaxed text-gray-600">
                          <span class="font-semibold">Acompanhantes:</span> {{ v.hospede.acompanhantes }}
                        </p>
                      }
                    </section>

                    <!-- condições -->
                    <section class="px-8 py-6" aria-labelledby="v-cond">
                      <h2 id="v-cond" class="mb-4 text-xs font-semibold uppercase tracking-widest text-[#032B38]/60">
                        Condições gerais e política
                      </h2>
                      <ul class="space-y-2 text-sm leading-relaxed text-gray-700">
                        @if (v.condicoes.checkin || v.condicoes.checkout) {
                          <li>Check-in: {{ v.condicoes.checkin ?? '—' }} · Check-out: {{ v.condicoes.checkout ?? '—' }}</li>
                        }
                        @if (v.condicoes.cafe) {
                          <li>Café da manhã: {{ v.condicoes.cafe }}</li>
                        }
                        @if (politicaTexto(); as p) {
                          <li><span class="font-medium">Cancelamento:</span> {{ p }}</li>
                        }
                        @if (v.condicoes.info_servicos) {
                          <li class="whitespace-pre-line">{{ v.condicoes.info_servicos }}</li>
                        }
                      </ul>
                    </section>
                  </div>

                  <!-- lateral: acomodação + valores (estilo card de resumo Airbnb) -->
                  <aside class="border-t border-gray-100 bg-gray-50/60 px-8 py-6 lg:border-l lg:border-t-0 print:border-l">
                    <section aria-labelledby="v-acom">
                      <h2 id="v-acom" class="mb-4 text-xs font-semibold uppercase tracking-widest text-[#032B38]/60">
                        Acomodação
                      </h2>
                      <p class="text-lg font-semibold text-gray-900">{{ v.acomodacao.nome }}</p>
                      <p class="mt-0.5 text-xs text-gray-500">
                        @if (v.acomodacao.quarto) { Quarto {{ v.acomodacao.quarto }} · }
                        {{ v.valores.noites }} noite{{ v.valores.noites > 1 ? 's' : '' }}
                        @if (v.acomodacao.capacidade) { · até {{ v.acomodacao.capacidade }} hóspedes }
                      </p>
                      @if (v.acomodacao.early_checkin || v.acomodacao.late_checkout) {
                        <p class="mt-1 text-xs text-[#032B38]">
                          @if (v.acomodacao.early_checkin) { Early check-in }
                          @if (v.acomodacao.early_checkin && v.acomodacao.late_checkout) { · }
                          @if (v.acomodacao.late_checkout) { Late check-out }
                        </p>
                      }
                    </section>

                    <section class="mt-6" aria-label="Valores">
                      <dl class="space-y-2 text-sm">
                        <div class="flex justify-between">
                          <dt class="text-gray-600">{{ v.valores.noites }} × diária média {{ v.valores.diaria_media | currency: 'BRL' }}</dt>
                          <dd class="font-medium text-gray-900">{{ v.valores.base | currency: 'BRL' }}</dd>
                        </div>
                        @if (v.valores.taxas_horario > 0) {
                          <div class="flex justify-between">
                            <dt class="text-gray-600">Taxas de horário (early/late)</dt>
                            <dd class="font-medium text-gray-900">{{ v.valores.taxas_horario | currency: 'BRL' }}</dd>
                          </div>
                        }
                        @if (v.valores.extras > 0) {
                          <div class="flex justify-between">
                            <dt class="text-gray-600">Consumo e extras</dt>
                            <dd class="font-medium text-gray-900">{{ v.valores.extras | currency: 'BRL' }}</dd>
                          </div>
                        }
                        @if (v.valores.desconto > 0) {
                          <div class="flex justify-between">
                            <dt class="text-gray-600">Desconto</dt>
                            <dd class="font-medium text-green-700">− {{ v.valores.desconto | currency: 'BRL' }}</dd>
                          </div>
                        }
                        <div class="flex justify-between border-t border-gray-300 pt-3">
                          <dt class="font-semibold text-gray-900">Total da reserva</dt>
                          <dd class="font-semibold text-gray-900">{{ v.valores.total_reserva | currency: 'BRL' }}</dd>
                        </div>
                        <div class="flex justify-between">
                          <dt class="text-gray-600">Total pago</dt>
                          <dd class="font-medium text-green-700">{{ v.valores.total_pago | currency: 'BRL' }}</dd>
                        </div>
                        <div class="flex justify-between rounded-lg px-2 py-1.5 -mx-2
                          {{ v.valores.saldo > 0 ? 'bg-amber-50' : 'bg-emerald-50' }}">
                          <dt class="text-gray-700">Saldo a pagar</dt>
                          <dd class="font-semibold {{ v.valores.saldo > 0 ? 'text-amber-700' : 'text-emerald-700' }}">
                            {{ v.valores.saldo | currency: 'BRL' }}
                          </dd>
                        </div>
                      </dl>
                    </section>
                  </aside>
                </div>

                <!-- rodapé do documento -->
                <footer class="border-t border-gray-200 px-8 py-5 text-center text-xs text-gray-500">
                  @if (v.estabelecimento.endereco) {
                    <p>{{ v.estabelecimento.endereco }}</p>
                  }
                  <p class="mt-1">
                    @if (v.estabelecimento.telefone) { Tel. {{ v.estabelecimento.telefone }} }
                    @if (v.estabelecimento.celular) { · {{ v.estabelecimento.celular }} }
                    @if (v.estabelecimento.email) { · {{ v.estabelecimento.email }} }
                  </p>
                </footer>
              </article>

              @if (!emSheet) {
                <div class="mt-6 flex justify-center gap-3 print:hidden">
                  <button type="button"
                          class="rounded-lg bg-[#032B38] px-6 py-2.5 text-sm font-medium text-white hover:bg-[#043d4f] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#032B38] focus-visible:ring-offset-2"
                          (click)="imprimir()">
                    Imprimir voucher
                  </button>
                  <a routerLink="/"
                     class="rounded-lg border border-[#032B38]/20 bg-white px-6 py-2.5 text-sm font-medium text-[#032B38] hover:bg-gray-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#032B38] focus-visible:ring-offset-2">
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
    @media print {
      @page {
        size: A4 landscape;
        margin: 8mm;
      }
    }
  `,
})
export class VoucherComponent implements OnInit {
  private readonly route = inject(ActivatedRoute, { optional: true });
  private readonly sheetRef = inject(MatBottomSheetRef<VoucherComponent>, { optional: true });
  private readonly sheetToken = inject<string>(MAT_BOTTOM_SHEET_DATA, { optional: true });
  private readonly guest = inject(GuestService);
  private readonly seo = inject(SeoService);
  private readonly meta = inject(Meta);

  protected readonly emSheet = !!this.sheetRef;
  protected readonly estado = signal<Estado>('carregando');
  protected readonly v = signal<VoucherInfo | null>(null);

  /** Humaniza as faixas de cancelamento: "até 15 dias: 100% · até 7: 50% · depois: 0%". */
  protected readonly politicaTexto = computed(() => {
    const fx = this.v()?.condicoes.politica_cancelamento?.faixas;
    if (!fx?.length) return null;
    const partes = fx.map((f) =>
      f.ate_dias > 0 ? `até ${f.ate_dias} dias antes: ${f.pct}% de reembolso` : `${f.pct}% de reembolso`,
    );
    return partes.join(' · ');
  });

  ngOnInit(): void {
    if (!this.emSheet) {
      this.seo.updateSeo({ title: 'Voucher da reserva', description: 'Documento da sua reserva' });
      this.meta.updateTag({ name: 'robots', content: 'noindex' });
    }
    const token = this.sheetToken || this.route?.snapshot.paramMap.get('token') || '';
    this.guest.voucher(token).subscribe({
      next: (v) => {
        this.v.set(v);
        this.estado.set('ok');
      },
      error: () => this.estado.set('erro'),
    });
  }

  fechar(): void {
    this.sheetRef?.dismiss();
  }

  imprimir(): void {
    window.print();
  }
}
