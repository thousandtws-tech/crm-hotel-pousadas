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
              <article class="overflow-hidden rounded-2xl bg-white px-7 py-8 sm:px-12 sm:py-10 shadow-xl border border-[#D8E4E6] print:rounded-none print:border-0 print:shadow-none print:px-6 print:py-4">

                <!-- Cabeçalho estilo Orçamento/Proposta Espírito do Mar: Logo à esquerda + Bloco de título à direita -->
                <header class="flex flex-col sm:flex-row sm:items-center gap-6 sm:gap-10 pb-6 border-b-2 border-[#F4B55B]">
                  <div class="shrink-0 flex items-center justify-start">
                    <img
                      src="/logo.svg"
                      alt="Pousada Espírito do Mar"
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
                        {{ v.acomodacao.quarto ?? '—' }}
                      </span>
                      <span class="col-span-3 text-right font-bold">
                        {{ v.reserva.hospedes }}
                      </span>
                    </div>
                  </div>

                  <!-- Dados do titular em linhas limpas -->
                  <div class="mt-3 grid grid-cols-1 sm:grid-cols-3 gap-x-6 gap-y-2 text-xs sm:text-sm text-[#577079] px-1">
                    <div>
                      <span class="font-semibold text-[#183D47]">Titular:</span> {{ v.hospede.nome }}
                    </div>
                    @if (v.hospede.documento) {
                      <div>
                        <span class="font-semibold text-[#183D47]">Documento:</span> {{ v.hospede.documento }}
                      </div>
                    }
                    @if (v.hospede.telefone) {
                      <div>
                        <span class="font-semibold text-[#183D47]">Telefone:</span> {{ v.hospede.telefone }}
                      </div>
                    }
                    @if (v.hospede.email) {
                      <div class="sm:col-span-2">
                        <span class="font-semibold text-[#183D47]">E-mail:</span> {{ v.hospede.email }}
                      </div>
                    }
                    <div>
                      <span class="font-semibold text-[#183D47]">Canal:</span> {{ v.reserva.canal }}
                    </div>
                  </div>

                  @if (v.hospede.acompanhantes) {
                    <p class="mt-2 px-1 text-xs text-[#577079]">
                      <strong class="text-[#183D47]">Acompanhantes:</strong> {{ v.hospede.acompanhantes }}
                    </p>
                  }
                  @if (v.reserva.observacoes) {
                    <p class="mt-1.5 px-1 text-xs text-[#577079]">
                      <strong class="text-[#183D47]">Observações:</strong> {{ v.reserva.observacoes }}
                    </p>
                  }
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
                      Total pago ({{ v.reserva.status_pagamento }})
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

                    <div class="mt-4 space-y-1 text-xs text-[#CDE2E7]">
                      <p class="text-white font-medium">
                        {{ v.valores.noites }} noite{{ v.valores.noites > 1 ? 's' : '' }} × {{ v.valores.diaria_media | currency: 'BRL' }}
                        @if (v.valores.taxas_horario > 0) { + {{ v.valores.taxas_horario | currency: 'BRL' }} (horário) }
                        @if (v.valores.extras > 0) { + {{ v.valores.extras | currency: 'BRL' }} (extras) }
                        @if (v.valores.desconto > 0) { − {{ v.valores.desconto | currency: 'BRL' }} (desconto) }
                      </p>
                      @if (v.valores.saldo > 0) {
                        <p class="font-bold text-[#F4B55B]">
                          Saldo a pagar no check-in: {{ v.valores.saldo | currency: 'BRL' }}
                        </p>
                      } @else {
                        <p class="text-[#CDE2E7]">
                          Reserva 100% quitada · Sem saldo pendente.
                        </p>
                      }
                    </div>
                  </div>
                </section>

                <!-- Café da manhã e horários -->
                @if (v.condicoes.cafe || v.condicoes.checkin || v.condicoes.checkout) {
                  <section class="mt-6">
                    <h2 class="text-xs sm:text-sm font-bold uppercase tracking-wider text-[#075167]">
                      Café da manhã e horários
                    </h2>
                    <p class="mt-1.5 text-sm text-[#577079] leading-relaxed">
                      @if (v.condicoes.checkin || v.condicoes.checkout) {
                        Check-in a partir das {{ v.condicoes.checkin ?? '14h' }} · Check-out até as {{ v.condicoes.checkout ?? '12h' }}.
                      }
                      @if (v.condicoes.cafe) {
                        Café da manhã: {{ v.condicoes.cafe }}.
                      }
                    </p>
                  </section>
                }

                <!-- Condições da reserva -->
                <section class="mt-5">
                  <h2 class="text-xs sm:text-sm font-bold uppercase tracking-wider text-[#075167]">
                    Condições da reserva
                  </h2>
                  <div class="mt-1.5 space-y-1 text-sm text-[#577079] leading-relaxed">
                    @if (politicaTexto(); as p) {
                      <p><strong class="text-[#183D47]">Política de cancelamento:</strong> {{ p }}.</p>
                    }
                    @if (v.condicoes.info_servicos) {
                      <p class="whitespace-pre-line">{{ v.condicoes.info_servicos }}</p>
                    }
                  </div>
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
    const dados = this.v();
    if (!dados || typeof document === 'undefined') {
      return;
    }

    const esc = (s: unknown): string =>
      String(s ?? '')
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;');

    const brl = (v: number): string =>
      new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' }).format(v ?? 0);

    const fmtData = (iso: string): string => {
      const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(iso ?? '');
      return m ? `${m[3]}/${m[2]}/${m[1]}` : esc(iso);
    };

    const pousada = esc(dados.estabelecimento.nome ?? 'Pousada Espírito do Mar');
    const cnpj = dados.estabelecimento.cnpj ? ` · CNPJ ${esc(dados.estabelecimento.cnpj)}` : '';
    const acomNome = esc(dados.acomodacao.nome ?? 'Acomodação');
    const quarto = dados.acomodacao.quarto ? `Quarto ${esc(dados.acomodacao.quarto)}` : 'Quarto a definir';
    const noitesTxt = `${dados.reserva.noites} noite${dados.reserva.noites > 1 ? 's' : ''}`;
    const hospTxt = `${dados.reserva.hospedes} hóspede${dados.reserva.hospedes > 1 ? 's' : ''}`;
    const pagTxt = dados.reserva.metodo_pagamento
      ? `${esc(dados.reserva.metodo_pagamento)} (${esc(dados.reserva.status_pagamento)})`
      : esc(dados.reserva.status_pagamento);

    const partesTitular: string[] = [`Titular: ${esc(dados.hospede.nome)}`];
    if (dados.hospede.documento) partesTitular.push(`Documento: ${esc(dados.hospede.documento)}`);
    if (dados.hospede.telefone) partesTitular.push(`Telefone: ${esc(dados.hospede.telefone)}`);
    if (dados.hospede.email) partesTitular.push(`E-mail: ${esc(dados.hospede.email)}`);
    if (dados.hospede.acompanhantes) partesTitular.push(`Acompanhantes: ${esc(dados.hospede.acompanhantes)}`);

    const extrasPartes: string[] = [`${noitesTxt} × ${brl(dados.valores.diaria_media)}`];
    if (dados.valores.taxas_horario > 0) extrasPartes.push(`+ ${brl(dados.valores.taxas_horario)} (horário)`);
    if (dados.valores.extras > 0) extrasPartes.push(`+ ${brl(dados.valores.extras)} (extras)`);
    if (dados.valores.desconto > 0) extrasPartes.push(`− ${brl(dados.valores.desconto)} (desconto)`);

    const saldoLinha =
      dados.valores.saldo > 0
        ? `Saldo a pagar no check-in: ${brl(dados.valores.saldo)}`
        : `Reserva 100% quitada · Status: ${esc(dados.reserva.status)}`;

    const cafeHorarioPartes: string[] = [];
    if (dados.condicoes.checkin || dados.condicoes.checkout) {
      cafeHorarioPartes.push(
        `Check-in a partir das ${esc(dados.condicoes.checkin ?? '14h')} · Check-out até as ${esc(dados.condicoes.checkout ?? '12h')}.`,
      );
    }
    if (dados.condicoes.cafe) {
      cafeHorarioPartes.push(`Café da manhã: ${esc(dados.condicoes.cafe)}.`);
    }

    const condPartes: string[] = [];
    const pol = this.politicaTexto();
    if (pol) condPartes.push(`Cancelamento: ${esc(pol)}.`);
    if (dados.condicoes.info_servicos) condPartes.push(esc(dados.condicoes.info_servicos));
    if (dados.reserva.observacoes) condPartes.push(`Observações: ${esc(dados.reserva.observacoes)}`);
    if (!condPartes.length) {
      condPartes.push(
        `Reserva registrada pelo canal ${esc(dados.reserva.canal)} em ${fmtData(dados.reserva.criado_em)}. Apresente este voucher na recepção no momento do check-in.`,
      );
    }

    const logoUrl = `${window.location.origin}/logo.svg`;

    const html = `<!doctype html>
<html lang="pt-BR">
<head>
  <meta charset="utf-8" />
  <title>Voucher #${dados.reserva.id} - ${pousada}</title>
  <style>
    @page {
      size: A4 portrait;
      margin: 0;
    }
    * {
      box-sizing: border-box;
      -webkit-print-color-adjust: exact !important;
      print-color-adjust: exact !important;
    }
    html, body {
      margin: 0;
      padding: 0;
      width: 210mm;
      height: 297mm;
      background: #ffffff;
      font-family: Arial, Helvetica, sans-serif;
      color: #183d47;
    }
    .page {
      width: 210mm;
      min-height: 297mm;
      padding: 14mm 14.8mm 12mm;
      display: flex;
      flex-direction: column;
      justify-content: space-between;
    }
    .header {
      display: flex;
      align-items: center;
      gap: 22pt;
      padding-bottom: 14pt;
      border-bottom: 2pt solid #f4b55b;
    }
    .logo {
      width: 145pt;
      height: 82pt;
      object-fit: contain;
      flex-shrink: 0;
    }
    .header-text {
      flex: 1;
    }
    .eyebrow {
      font-size: 9pt;
      font-weight: 700;
      color: #075167;
      text-transform: uppercase;
      letter-spacing: 0.4pt;
      margin: 0 0 4pt;
    }
    .title {
      font-size: 22pt;
      font-weight: 700;
      color: #075167;
      margin: 0 0 6pt;
      line-height: 1.15;
    }
    .para {
      font-size: 12pt;
      font-weight: 700;
      color: #183d47;
      margin: 0 0 3pt;
    }
    .sub {
      font-size: 10pt;
      color: #577079;
      margin: 0;
    }
    .dates-box {
      margin-top: 16pt;
      background: #edf4f6;
      border-radius: 10pt;
      padding: 14pt 18pt;
      display: grid;
      grid-template-columns: 1fr 1fr 1fr;
      gap: 12pt;
    }
    .date-label {
      font-size: 8.5pt;
      font-weight: 700;
      color: #577079;
      text-transform: uppercase;
      margin: 0 0 4pt;
    }
    .date-val {
      font-size: 15pt;
      font-weight: 700;
      color: #075167;
      margin: 0;
    }
    .summary-line {
      margin: 14pt 0 0;
      font-size: 11pt;
      font-weight: 700;
      color: #183d47;
    }
    .section-title {
      margin: 18pt 0 8pt;
      font-size: 10pt;
      font-weight: 700;
      color: #075167;
      text-transform: uppercase;
    }
    .tbl-head {
      background: #075067;
      color: #ffffff;
      border-radius: 5pt;
      padding: 7pt 12pt;
      display: grid;
      grid-template-columns: 1fr 90pt 80pt;
      font-size: 10pt;
      font-weight: 700;
    }
    .tbl-row {
      padding: 9pt 12pt;
      border-bottom: 0.5pt solid #d8e4e6;
      display: grid;
      grid-template-columns: 1fr 90pt 80pt;
      font-size: 11pt;
      color: #183d47;
    }
    .text-right {
      text-align: right;
      font-weight: 700;
    }
    .tbl-note {
      margin: 8pt 0 0;
      font-size: 9.5pt;
      color: #577079;
      line-height: 1.45;
    }
    .price-box {
      margin-top: 16pt;
      background: #075067;
      color: #ffffff;
      border-radius: 10pt;
      padding: 18pt 20pt;
      display: grid;
      grid-template-columns: 1fr 1fr;
      gap: 20pt;
    }
    .price-col-left {
      border-right: 0.5pt solid #448090;
      padding-right: 18pt;
    }
    .price-label {
      font-size: 8.5pt;
      font-weight: 700;
      color: #cde2e7;
      text-transform: uppercase;
      margin: 0 0 4pt;
    }
    .price-big {
      font-size: 24pt;
      font-weight: 700;
      color: #ffffff;
      margin: 0;
    }
    .price-sub-label {
      font-size: 9.5pt;
      color: #cde2e7;
      margin: 12pt 0 3pt;
    }
    .price-mid {
      font-size: 17pt;
      font-weight: 700;
      color: #ffffff;
      margin: 0;
    }
    .price-calc {
      font-size: 9pt;
      color: #ffffff;
      margin: 14pt 0 3pt;
    }
    .price-foot {
      font-size: 8.5pt;
      color: #cde2e7;
      margin: 0;
    }
    .body-text {
      margin: 0;
      font-size: 10pt;
      color: #577079;
      line-height: 1.5;
      white-space: pre-line;
    }
    .footer {
      margin-top: 18pt;
      padding-top: 8pt;
      border-top: 0.5pt solid #d8e4e6;
      display: flex;
      justify-content: space-between;
      align-items: center;
    }
    .footer-left {
      font-size: 9pt;
      font-weight: 700;
      color: #075167;
      text-transform: uppercase;
    }
    .footer-right {
      font-size: 8.5pt;
      color: #577079;
    }
  </style>
</head>
<body>
  <div class="page">
    <div>
      <header class="header">
        <img class="logo" src="${logoUrl}" alt="${pousada}" />
        <div class="header-text">
          <p class="eyebrow">Voucher de Hospedagem · ${esc(dados.reserva.status)}</p>
          <h1 class="title">Reserva #${dados.reserva.id} · ${acomNome}</h1>
          <p class="para">Para: ${esc(dados.hospede.nome)}</p>
          <p class="sub">${pousada}${cnpj}</p>
        </div>
      </header>

      <section class="dates-box">
        <div>
          <p class="date-label">Entrada</p>
          <p class="date-val">${fmtData(dados.reserva.entrada)}</p>
        </div>
        <div>
          <p class="date-label">Saída</p>
          <p class="date-val">${fmtData(dados.reserva.saida)}</p>
        </div>
        <div>
          <p class="date-label">Duração</p>
          <p class="date-val">${noitesTxt}</p>
        </div>
      </section>

      <p class="summary-line">${hospTxt} &nbsp;|&nbsp; ${acomNome} &nbsp;|&nbsp; ${quarto} &nbsp;|&nbsp; ${pagTxt}</p>

      <h2 class="section-title">Acomodação da Reserva</h2>
      <div class="tbl-head">
        <span>Categoria e ocupação</span>
        <span class="text-right">Quarto</span>
        <span class="text-right">Pessoas</span>
      </div>
      <div class="tbl-row">
        <span>${acomNome}</span>
        <span class="text-right">${esc(dados.acomodacao.quarto ?? '1')}</span>
        <span class="text-right">${dados.reserva.hospedes}</span>
      </div>
      <p class="tbl-note">${partesTitular.join('  ·  ')}</p>

      <section class="price-box">
        <div class="price-col-left">
          <p class="price-label">Valor da diária média</p>
          <p class="price-big">${brl(dados.valores.diaria_media)}</p>
          <p class="price-sub-label">Total pago (${esc(dados.reserva.status_pagamento)})</p>
          <p class="price-mid">${brl(dados.valores.total_pago)}</p>
        </div>
        <div>
          <p class="price-label">Total da reserva</p>
          <p class="price-big">${brl(dados.valores.total_reserva)}</p>
          <p class="price-calc">${extrasPartes.join(' ')}</p>
          <p class="price-foot">${saldoLinha}</p>
        </div>
      </section>

      ${
        cafeHorarioPartes.length
          ? `<h2 class="section-title">Café da manhã e horários</h2>
             <p class="body-text">${cafeHorarioPartes.join(' ')}</p>`
          : ''
      }

      <h2 class="section-title">Condições da reserva</h2>
      <p class="body-text">${condPartes.join('\n')}</p>
    </div>

    <footer class="footer">
      <span class="footer-left">${pousada}</span>
      <span class="footer-right">Voucher de hospedagem | 1/1</span>
    </footer>
  </div>
</body>
</html>`;

    const iframe = document.createElement('iframe');
    iframe.style.position = 'fixed';
    iframe.style.right = '0';
    iframe.style.bottom = '0';
    iframe.style.width = '0';
    iframe.style.height = '0';
    iframe.style.border = '0';
    iframe.setAttribute('aria-hidden', 'true');
    document.body.appendChild(iframe);

    const doc = iframe.contentDocument ?? iframe.contentWindow?.document;
    if (!doc || !iframe.contentWindow) {
      iframe.remove();
      window.print();
      return;
    }

    doc.open();
    doc.write(html);
    doc.close();

    let disparado = false;
    const disparar = () => {
      if (disparado) return;
      disparado = true;
      iframe.contentWindow?.focus();
      iframe.contentWindow?.print();
      setTimeout(() => iframe.remove(), 1500);
    };

    const img = doc.querySelector('img');
    if (img && !img.complete) {
      img.addEventListener('load', disparar, { once: true });
      img.addEventListener('error', disparar, { once: true });
      setTimeout(disparar, 600);
    } else {
      setTimeout(disparar, 100);
    }
  }
}
