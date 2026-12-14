import { IdentidadeVisualService } from '../../core/services/identidade-visual.service';
import { Component, OnInit, inject, signal } from '@angular/core';
import { ActivatedRoute, RouterLink } from '@angular/router';
import { DatePipe } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { Meta } from '@angular/platform-browser';
import { MAT_BOTTOM_SHEET_DATA, MatBottomSheetRef } from '@angular/material/bottom-sheet';
import { GuestService, MensagemChat, OfertaUpsell, PortalInfo } from '../../core/services/guest.service';
import { SeoService } from '../../core/services/seo.service';
import { tokenDoLink } from '../../core/utils/token-link';
import { IconComponent } from '../../shared/components/icons/icon.component';

type Estado = 'carregando' | 'ok' | 'erro';
type CanalDados = 'email' | 'whatsapp';
type EstadoEnvio = 'ocioso' | 'enviando' | 'enviado' | 'erro';

/** Portal do hóspede — resumo da estadia + chat com a concierge Maria.
 *  Funciona tanto como rota standalone (`/portal/:token`) quanto dentro de um `MatBottomSheet`. */
@Component({
  selector: 'app-portal',
  imports: [RouterLink, DatePipe, FormsModule, IconComponent],
  host: {
    '[class]': 'emSheet ? "flex flex-col max-h-[92dvh] w-full bg-white" : ""',
    'data-lenis-prevent': '',
  },
  template: `
    @if (emSheet) {
      <div class="shrink-0 bg-[var(--color-ocean-dark)] text-white px-5 sm:px-7 pt-2.5 pb-4">
        <div class="flex justify-center pb-2" aria-hidden="true">
          <span class="w-9 h-1 rounded-full bg-white/30"></span>
        </div>
        <div class="flex items-start justify-between gap-4">
          <div class="min-w-0">
            <p class="text-[11px] font-semibold uppercase tracking-widest text-white">Portal do hóspede</p>
            <h2 class="font-serif text-xl sm:text-2xl text-white leading-tight">Sua hospedagem</h2>
            @if (info(); as i) {
              <p class="mt-1 text-xs sm:text-sm text-white/80 truncate">
                {{ i.hospede }} · {{ i.acomodacao }} ·
                {{ i.entrada | date: 'dd/MM/yyyy' }} → {{ i.saida | date: 'dd/MM/yyyy' }}
              </p>
            }
          </div>
          <button
            type="button"
            class="w-9 h-9 p-0 leading-none rounded-full bg-white/15 text-white inline-flex items-center justify-center hover:bg-white/25 cursor-pointer shrink-0"
            aria-label="Fechar portal do hóspede"
            (click)="fechar()"
          >
            <app-icon name="x" [size]="16"></app-icon>
          </button>
        </div>
      </div>
    } @else {
      <header class="pt-32 pb-10 bg-[var(--color-ocean-dark)] text-white">
        <div class="max-w-5xl mx-auto px-6">
          <p class="text-xs font-medium text-white">Portal do hóspede</p>
          <h1 class="mt-2 text-3xl sm:text-4xl font-semibold">Sua hospedagem</h1>
          @if (info(); as i) {
            <p class="mt-3 text-white/80">
              {{ i.hospede }} · {{ i.acomodacao }} ·
              {{ i.entrada | date: 'dd/MM/yyyy' }} → {{ i.saida | date: 'dd/MM/yyyy' }}
            </p>
          }
        </div>
      </header>
    }

    <div
      [class]="emSheet ? 'qt-corpo flex-1 min-h-0 overflow-y-auto overscroll-contain bg-[#F7FAFB]' : ''"
      data-lenis-prevent
    >
    <main [class]="emSheet ? 'max-w-5xl mx-auto px-5 sm:px-7 py-6' : 'max-w-5xl mx-auto px-6 py-10'">
      @switch (estado()) {
        @case ('carregando') {
          <p class="py-16 text-center text-gray-600" role="status">Carregando sua reserva…</p>
        }
        @case ('erro') {
          <div class="rounded-2xl border border-red-200 bg-red-50 p-8 text-center">
            <h2 class="text-xl font-semibold text-red-800">Link inválido</h2>
            <p class="mt-2 text-sm text-red-700">Não encontramos esta reserva. Fale com a recepção.</p>
            <a routerLink="/"
               class="mt-6 inline-block rounded-lg bg-[var(--color-ocean-dark)] px-6 py-2.5 text-sm font-medium text-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--color-ocean-dark)] focus-visible:ring-offset-2">
              Voltar ao site
            </a>
          </div>
        }
        @default {
          <div class="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
          <div class="lg:col-span-7">
          <section aria-labelledby="chat-titulo" class="overflow-hidden rounded-2xl border border-gray-200 bg-white shadow-sm">
            <div class="flex items-center gap-3.5 border-b border-gray-100 bg-[var(--color-ocean-dark)] px-5 py-4">
              <span class="inline-flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-white p-1.5 shadow-sm">
                <img [src]="identidade.logo()" (error)="identidade.usarLogoPadrao()" alt="" aria-hidden="true" class="h-full w-full object-contain" />
              </span>
              <div class="min-w-0">
                <h2 id="chat-titulo" class="font-serif text-lg leading-tight text-white">Maria</h2>
                <p class="mt-0.5 flex items-center gap-1.5 text-xs text-[#8FBECB]">
                  <span class="inline-block h-1.5 w-1.5 rounded-full bg-emerald-400" aria-hidden="true"></span>
                  Concierge da pousada · responde na hora
                </p>
              </div>
            </div>

            <div class="h-[26rem] space-y-3 overflow-y-auto overscroll-contain bg-[#F7F7F7] px-4 py-5" data-lenis-prevent role="log" aria-live="polite" aria-label="Mensagens com a Maria">
              @if (!mensagens().length) {
                <div class="flex h-full flex-col items-center justify-center text-center">
                  <span class="inline-flex h-14 w-14 items-center justify-center rounded-full border border-gray-200 bg-white p-2 shadow-sm">
                    <img [src]="identidade.logo()" (error)="identidade.usarLogoPadrao()" alt="" aria-hidden="true" class="h-full w-full object-contain" />
                  </span>
                  <p class="mt-3 font-serif text-lg text-[var(--color-ocean-dark)]">Olá! Sou a Maria.</p>
                  <p class="mt-1 max-w-xs text-sm text-gray-600">
                    Pergunte sobre check-in, café da manhã, Wi-Fi ou serviços.
                  </p>
                  <div class="mt-4 flex flex-wrap justify-center gap-2">
                    @for (s of sugestoes; track s) {
                      <button type="button" (click)="enviarSugestao(s)"
                              class="rounded-full border border-gray-300 bg-white px-4 py-1.5 text-xs font-medium text-[var(--color-ocean-dark)] transition hover:border-[var(--color-ocean-dark)] hover:bg-gray-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#8FBECB]">
                        {{ s }}
                      </button>
                    }
                  </div>
                </div>
              }
              @for (m of mensagens(); track $index) {
                <div class="flex items-end gap-2" [class.justify-end]="m.origem === 'hospede'">
                  @if (m.origem === 'inna') {
                    <span class="mb-0.5 inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-full border border-gray-200 bg-white p-0.5">
                      <img [src]="identidade.logo()" (error)="identidade.usarLogoPadrao()" alt="" aria-hidden="true" class="h-full w-full object-contain" />
                    </span>
                  }
                  <p class="max-w-[80%] whitespace-pre-line rounded-2xl px-4 py-2.5 text-sm"
                     [class.bg-white]="m.origem === 'inna'"
                     [class.text-gray-800]="m.origem === 'inna'"
                     [class.border]="m.origem === 'inna'"
                     [class.border-gray-200]="m.origem === 'inna'"
                     [class.rounded-bl-sm]="m.origem === 'inna'"
                     [class.bg-[var(--color-ocean-dark)]]="m.origem === 'hospede'"
                     [class.text-white]="m.origem === 'hospede'"
                     [class.rounded-br-sm]="m.origem === 'hospede'">
                    {{ m.texto }}
                  </p>
                </div>
              }
              @if (enviando()) {
                <div class="flex items-end gap-2" role="status" aria-label="Maria está digitando">
                  <span class="mb-0.5 inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-full border border-gray-200 bg-white p-0.5" aria-hidden="true">
                    <img [src]="identidade.logo()" (error)="identidade.usarLogoPadrao()" alt="" class="h-full w-full object-contain" />
                  </span>
                  <p class="flex gap-1 rounded-2xl rounded-bl-sm border border-gray-200 bg-white px-4 py-3" aria-hidden="true">
                    <span class="h-1.5 w-1.5 animate-bounce rounded-full bg-gray-400"></span>
                    <span class="h-1.5 w-1.5 animate-bounce rounded-full bg-gray-400" style="animation-delay: 0.15s"></span>
                    <span class="h-1.5 w-1.5 animate-bounce rounded-full bg-gray-400" style="animation-delay: 0.3s"></span>
                  </p>
                </div>
              }
            </div>

            <form (ngSubmit)="enviar()" class="border-t border-gray-200 bg-white p-3">
              <div class="flex items-center gap-1 rounded-full border border-gray-300 bg-white py-1.5 pl-4 pr-1.5 transition focus-within:border-[var(--color-ocean-dark)] focus-within:ring-2 focus-within:ring-[#8FBECB]/40">
                <label for="msg" class="sr-only">Sua mensagem para a Maria</label>
                <input id="msg" name="msg" [(ngModel)]="rascunho" maxlength="1000" required
                       placeholder="Escreva sua pergunta…" autocomplete="off"
                       class="flex-1 appearance-none border-0 bg-transparent p-0 text-sm text-gray-800 placeholder:text-gray-400 focus:outline-none focus:ring-0" />
                <button type="submit" [disabled]="enviando() || !rascunho.trim()"
                        aria-label="Enviar mensagem"
                        class="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-[var(--color-ocean-dark)] text-white transition hover:bg-[var(--color-ocean-deep)] disabled:opacity-40 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--color-ocean-dark)] focus-visible:ring-offset-2">
                  <svg aria-hidden="true" class="h-4 w-4" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round">
                    <path d="M12 19V5M5 12l7-7 7 7"/>
                  </svg>
                </button>
              </div>
            </form>
          </section>
          </div>

          <div class="lg:col-span-5 space-y-6 lg:sticky lg:top-28">
          @if (ofertas().length || ofertasErro()) {
            <section aria-labelledby="upsell-titulo" class="rounded-2xl border border-gray-200 bg-white p-6 shadow-sm">
              <p class="text-xs font-medium text-[var(--color-ocean-dark)]/60">Extras</p>
              <h2 id="upsell-titulo" class="mt-1 text-lg font-semibold text-[var(--color-ocean-dark)]">Melhore sua estadia</h2>
              <p class="mt-1 text-sm text-gray-600">
                Garanta agora pelo cartão ou Pix — a confirmação cai na sua reserva em instantes.
              </p>

              @if (ofertasErro()) {
                <p class="mt-4 rounded-lg border border-red-200 bg-red-50 p-3 text-sm text-red-800" role="alert">
                  {{ ofertasErro() }}
                </p>
              }
              <div class="mt-4 space-y-3">
                @for (o of ofertas(); track o.oferta + (o.idacomodacao ?? 0)) {
                  <div class="flex items-center gap-4 rounded-xl border border-gray-200 p-4">
                    <div class="min-w-0 flex-1">
                      <h3 class="text-sm font-semibold text-[var(--color-ocean-dark)]">{{ o.titulo }}</h3>
                      <p class="mt-0.5 text-xs text-gray-600">{{ o.descricao }}</p>
                    </div>
                    <div class="shrink-0 text-right">
                      <p class="text-sm font-semibold text-[var(--color-ocean-dark)]">{{ moeda(o.valor_centavos) }}</p>
                      <button type="button" (click)="comprarExtra(o)"
                              [disabled]="pagando() !== ''"
                              [attr.aria-busy]="pagando() === chaveOferta(o)"
                              class="mt-1.5 rounded-lg bg-[var(--color-ocean-dark)] px-4 py-1.5 text-xs font-medium text-white disabled:opacity-40 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--color-ocean-dark)] focus-visible:ring-offset-2">
                        {{ pagando() === chaveOferta(o) ? 'Abrindo…' : 'Comprar' }}
                      </button>
                    </div>
                  </div>
                }
              </div>
            </section>
          }

          <section aria-labelledby="dados-titulo" class="rounded-2xl border border-[#DCE6EA] bg-white p-6 shadow-sm">
            <span class="type-eyebrow !text-[#8A5A1E] block text-[11px]">Privacidade & LGPD</span>
            <h2 id="dados-titulo" class="mt-0.5 font-serif text-xl text-[var(--color-ocean-deep)]">Seus dados</h2>
            <p class="mt-1 text-xs text-[#536B73]">
              Acesse ou receba uma cópia dos dados da sua hospedagem quando quiser.
            </p>

            <!-- Action rows estilo Airbnb (Account -> Privacy & sharing) -->
            <div class="mt-4 divide-y divide-[#EEF3F5] rounded-xl border border-[#DCE6EA] overflow-hidden">
              <a [href]="urlDadosPdf" download
                 class="flex items-center justify-between gap-3 px-4 py-3.5 bg-white hover:bg-[#F8FAFB] transition-colors">
                <div class="flex items-center gap-3 min-w-0">
                  <span class="w-9 h-9 rounded-full bg-[#EEF3F5] text-[var(--color-ocean-deep)] inline-flex items-center justify-center shrink-0">
                    <svg aria-hidden="true" class="h-4 w-4" viewBox="0 0 20 20" fill="currentColor">
                      <path d="M10 2a1 1 0 0 1 1 1v8.6l2.3-2.3a1 1 0 1 1 1.4 1.4l-4 4a1 1 0 0 1-1.4 0l-4-4a1 1 0 1 1 1.4-1.4L9 11.6V3a1 1 0 0 1 1-1Z"/>
                      <path d="M3 15a1 1 0 0 1 1 1v1h12v-1a1 1 0 1 1 2 0v2a1 1 0 0 1-1 1H3a1 1 0 0 1-1-1v-2a1 1 0 0 1 1-1Z"/>
                    </svg>
                  </span>
                  <div class="min-w-0">
                    <span class="block text-sm font-semibold text-[var(--color-ocean-deep)]">Baixar arquivo PDF</span>
                    <span class="block text-xs text-[#536B73]">Download imediato no dispositivo</span>
                  </div>
                </div>
                <app-icon name="chevron-right" [size]="16" class="text-[#536B73] shrink-0"></app-icon>
              </a>

              <button type="button" (click)="enviarDados('email')" [disabled]="envioDados() === 'enviando'"
                      [attr.aria-busy]="envioDados() === 'enviando'"
                      class="w-full text-left flex items-center justify-between gap-3 px-4 py-3.5 bg-white hover:bg-[#F8FAFB] transition-colors disabled:opacity-40 cursor-pointer">
                <div class="flex items-center gap-3 min-w-0">
                  <span class="w-9 h-9 rounded-full bg-[#EEF3F5] text-[var(--color-ocean-deep)] inline-flex items-center justify-center shrink-0">
                    <app-icon name="mail" [size]="16"></app-icon>
                  </span>
                  <div class="min-w-0">
                    <span class="block text-sm font-semibold text-[var(--color-ocean-deep)]">Receber por e-mail</span>
                    <span class="block text-xs text-[#536B73]">Enviamos o PDF para o e-mail da reserva</span>
                  </div>
                </div>
                <app-icon name="chevron-right" [size]="16" class="text-[#536B73] shrink-0"></app-icon>
              </button>

              <button type="button" (click)="enviarDados('whatsapp')" [disabled]="envioDados() === 'enviando'"
                      [attr.aria-busy]="envioDados() === 'enviando'"
                      class="w-full text-left flex items-center justify-between gap-3 px-4 py-3.5 bg-white hover:bg-[#F8FAFB] transition-colors disabled:opacity-40 cursor-pointer">
                <div class="flex items-center gap-3 min-w-0">
                  <span class="w-9 h-9 rounded-full bg-[#EEF3F5] text-[var(--color-ocean-deep)] inline-flex items-center justify-center shrink-0">
                    <app-icon name="phone" [size]="16"></app-icon>
                  </span>
                  <div class="min-w-0">
                    <span class="block text-sm font-semibold text-[var(--color-ocean-deep)]">Receber no WhatsApp</span>
                    <span class="block text-xs text-[#536B73]">Link direto no celular cadastrado</span>
                  </div>
                </div>
                <app-icon name="chevron-right" [size]="16" class="text-[#536B73] shrink-0"></app-icon>
              </button>
            </div>

            <div role="status" aria-live="polite" class="mt-2">
              @if (envioDados() === 'enviando') {
                <p class="text-xs text-[#536B73]">Enviando para {{ ultimoCanal() === 'email' ? 'seu e-mail' : 'seu WhatsApp' }}…</p>
              }
              @if (envioDados() === 'enviado') {
                <p class="rounded-xl border border-green-200 bg-green-50 px-3.5 py-2.5 text-xs text-green-800">
                  Enviado — confira {{ ultimoCanal() === 'email' ? 'sua caixa de entrada' : 'seu WhatsApp' }} em instantes.
                </p>
              }
              @if (envioDados() === 'erro') {
                <p class="rounded-xl border border-red-200 bg-red-50 px-3.5 py-2.5 text-xs text-red-800">
                  {{ erroEnvio() }}
                </p>
              }
            </div>

            <div class="mt-5 pt-5 border-t border-[#EEF3F5]">
              <h3 class="text-sm font-semibold text-[var(--color-ocean-deep)]">Solicitações sobre seus dados</h3>
              <p class="mt-0.5 text-xs text-[#536B73]">
                Correção, eliminação, portabilidade ou revogação de consentimentos — resposta em até 15 dias.
              </p>
              @if (protocolo(); as p) {
                <p class="mt-3 rounded-xl border border-green-200 bg-green-50 p-3.5 text-xs text-green-800">
                  Solicitação registrada — protocolo <strong>#{{ p.protocolo }}</strong>.
                  Nossa equipe responde em até {{ p.prazo_dias }} dias.
                </p>
              } @else {
                <form (ngSubmit)="solicitar()" class="mt-3 space-y-2.5">
                  <div>
                    <label for="tipo-lgpd" class="sr-only">Tipo de solicitação</label>
                    <select id="tipo-lgpd" name="tipo-lgpd" [(ngModel)]="tipoLgpd"
                            class="w-full rounded-xl border border-[#DCE6EA] bg-[#F8FAFB] px-3.5 py-2.5 text-xs sm:text-sm text-[var(--color-ocean-deep)] font-medium focus:border-[var(--color-ocean-deep)] focus:bg-white focus:outline-none">
                      <option value="acesso">Confirmar / acessar meus dados</option>
                      <option value="retificacao">Corrigir meus dados</option>
                      <option value="eliminacao">Eliminar meus dados pessoais</option>
                      <option value="portabilidade">Portabilidade dos dados</option>
                      <option value="revogacao">Revogar consentimentos</option>
                    </select>
                  </div>
                  <div>
                    <label for="detalhe-lgpd" class="sr-only">Detalhe do pedido (opcional)</label>
                    <input id="detalhe-lgpd" name="detalhe-lgpd" [(ngModel)]="detalheLgpd" maxlength="500"
                           placeholder="Detalhe do pedido (opcional)"
                           class="w-full rounded-xl border border-[#DCE6EA] bg-[#F8FAFB] px-3.5 py-2.5 text-xs sm:text-sm text-[var(--color-ocean-deep)] placeholder:text-[#536B73]/70 focus:border-[var(--color-ocean-deep)] focus:bg-white focus:outline-none" />
                  </div>
                  <button type="submit" [disabled]="solicitando()"
                          class="w-full rounded-xl bg-[var(--color-ocean-dark)] hover:bg-[var(--color-ocean-deep)] transition-colors px-4 py-2.5 text-xs sm:text-sm font-semibold text-white disabled:opacity-40 cursor-pointer">
                    {{ solicitando() ? 'Enviando solicitação…' : 'Enviar solicitação' }}
                  </button>
                </form>
              }
            </div>
          </section>
          </div>
          </div>
        }
      }
    </main>
    </div>
  `,
})
export class PortalComponent implements OnInit {
  protected readonly identidade = inject(IdentidadeVisualService);
  private readonly route = inject(ActivatedRoute, { optional: true });
  private readonly sheetRef = inject(MatBottomSheetRef<PortalComponent>, { optional: true });
  private readonly sheetToken = inject<string>(MAT_BOTTOM_SHEET_DATA, { optional: true });
  private readonly guest = inject(GuestService);
  private readonly seo = inject(SeoService);
  private readonly meta = inject(Meta);

  protected readonly emSheet = !!this.sheetRef;
  readonly estado = signal<Estado>('carregando');
  readonly info = signal<PortalInfo | null>(null);
  readonly mensagens = signal<MensagemChat[]>([]);
  readonly enviando = signal(false);
  readonly envioDados = signal<EstadoEnvio>('ocioso');
  readonly ultimoCanal = signal<CanalDados>('email');
  readonly erroEnvio = signal('');
  readonly solicitando = signal(false);
  readonly protocolo = signal<{ protocolo: number; prazo_dias: number } | null>(null);
  readonly ofertas = signal<OfertaUpsell[]>([]);
  readonly ofertasErro = signal('');
  /** Chave da oferta em checkout — trava os botões durante o redirect. */
  readonly pagando = signal('');
  urlDadosPdf = '';
  rascunho = '';
  tipoLgpd = 'acesso';
  detalheLgpd = '';
  /** Perguntas rápidas exibidas no estado vazio do chat. */
  readonly sugestoes = [
    'Que horas posso fazer check-in?',
    'Qual o horário do café da manhã?',
    'Tem Wi-Fi na pousada?',
    'Como funciona o estacionamento?',
  ];
  private token = '';

  ngOnInit(): void {
    if (!this.emSheet) {
      this.seo.updateSeo({ title: 'Portal do hóspede', description: 'Concierge digital da sua hospedagem' });
      this.meta.updateTag({ name: 'robots', content: 'noindex' });
    }
    this.token = this.sheetToken || tokenDoLink(this.route);
    if (!this.token) {
      this.estado.set('erro');
      return;
    }
    this.urlDadosPdf = this.guest.dadosPdfUrl(this.token);
    this.guest.portal(this.token).subscribe({
      next: (i) => {
        this.info.set(i);
        this.mensagens.set(i.historico ?? []);
        this.estado.set('ok');
        this.carregarOfertas();
      },
      error: () => this.estado.set('erro'),
    });
  }

  fechar(): void {
    this.sheetRef?.dismiss();
  }

  /** Extras compráveis — preço e disponibilidade calculados no servidor. */
  private carregarOfertas(): void {
    this.guest.ofertas(this.token).subscribe({
      next: (o) => this.ofertas.set(o),
      error: () => this.ofertasErro.set(''),
    });
  }

  chaveOferta(o: OfertaUpsell): string {
    return `${o.oferta}:${o.idacomodacao ?? 0}`;
  }

  moeda(centavos: number): string {
    return new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' }).format(
      centavos / 100,
    );
  }

  /** Abre o checkout seguro do extra — o efeito na reserva só acontece
   *  após a confirmação do provedor (webhook), nunca pelo redirect. */
  comprarExtra(o: OfertaUpsell): void {
    if (this.pagando()) return;
    this.pagando.set(this.chaveOferta(o));
    this.ofertasErro.set('');
    this.guest.checkoutExtra(this.token, o.oferta, o.idacomodacao).subscribe({
      next: (r) => {
        globalThis.location.href = r.checkout_url;
      },
      error: (e) => {
        const msg =
          e?.error?.mensagem ?? e?.error?.erro ?? e?.error?.message ??
          'Não foi possível abrir o pagamento — tente de novo ou fale com a recepção.';
        this.ofertasErro.set(msg);
        this.pagando.set('');
      },
    });
  }

  enviarSugestao(pergunta: string): void {
    this.rascunho = pergunta;
    this.enviar();
  }

  enviar(): void {
    const texto = this.rascunho.trim();
    if (!texto || this.enviando()) return;
    this.rascunho = '';
    this.enviando.set(true);
    this.mensagens.update((m) => [...m, { origem: 'hospede', texto }]);
    this.guest.enviarMensagem(this.token, texto).subscribe({
      next: (r) => {
        this.mensagens.update((m) => [...m, { origem: 'inna', texto: r.resposta }]);
        this.enviando.set(false);
      },
      error: () => {
        this.mensagens.update((m) => [
          ...m,
          { origem: 'inna', texto: 'Tive uma instabilidade agora — tente de novo em instantes ou fale com a recepção.' },
        ]);
        this.enviando.set(false);
      },
    });
  }

  /** LGPD — envia o documento do titular pelo canal escolhido (fila do backend). */
  enviarDados(canal: CanalDados): void {
    if (this.envioDados() === 'enviando') return;
    this.ultimoCanal.set(canal);
    this.envioDados.set('enviando');
    this.erroEnvio.set('');
    this.guest.enviarDados(this.token, canal).subscribe({
      next: () => this.envioDados.set('enviado'),
      error: (e) => {
        const msg =
          e?.error?.mensagem ??
          e?.error?.erro ??
          e?.error?.message ??
          'Não foi possível enviar agora — fale com a recepção ou tente pelo e-mail.';
        this.erroEnvio.set(msg);
        this.envioDados.set('erro');
      },
    });
  }

  /** LGPD — abre solicitação com protocolo (resposta em até 15 dias). */
  solicitar(): void {
    if (this.solicitando()) return;
    this.solicitando.set(true);
    this.guest.solicitarLgpd(this.token, this.tipoLgpd, this.detalheLgpd.trim() || undefined).subscribe({
      next: (p) => {
        this.protocolo.set(p);
        this.solicitando.set(false);
      },
      error: () => this.solicitando.set(false),
    });
  }
}
