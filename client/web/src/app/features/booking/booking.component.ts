import { Component, afterNextRender, ElementRef, inject, DestroyRef, OnInit, signal, computed, effect } from '@angular/core';
import { ActivatedRoute, RouterLink } from '@angular/router';
import { FormsModule } from '@angular/forms';
import { BookingService } from '../../core/services/booking.service';
import { PaymentService, TipoPagamento } from '../../core/services/payment.service';
import { AccommodationService } from '../../core/services/accommodation.service';
import { AvailabilityService } from '../../core/services/availability.service';
import { Accommodation } from '../../core/models/accommodation.model';
import { SeoService } from '../../core/services/seo.service';
import { IconComponent } from '../../shared/components/icons/icon.component';
import { HOTEL_CONFIG } from '../../core/config/hotel-config';
import { MotionService } from '../../core/services/motion.service';
import { SearchBarComponent } from '../../shared/components/search/search-bar.component';
import { CardSlideshowComponent } from '../../shared/components/card-slideshow/card-slideshow.component';
import { SearchStateService } from '../../core/services/search-state.service';

/** Categoria de acomodação — o hóspede escolhe o tipo e o servidor
 * atribui uma unidade livre; `slug` é só a unidade representativa. */
interface CategoriaAcomodacao {
  key: string;
  nome: string;
  slug: string;
  coverImage: string;
  view: string;
  maxGuests: number;
  minPreco: number | null;
  priceLabel: string;
  unidades: Accommodation[];
}

@Component({
  selector: 'app-booking',
  imports: [RouterLink, FormsModule, IconComponent, SearchBarComponent, CardSlideshowComponent],
  template: `
    <header class="booking-page-header relative pt-28 pb-12 sm:pt-32 sm:pb-14 lg:pt-36 lg:pb-16 bg-[#032B38] text-white overflow-hidden">
      <div class="absolute inset-0 z-0">
        <img
          src="https://images.unsplash.com/photo-1566665797739-1674de7a421a?auto=format&fit=crop&w=2200&q=85"
          alt="Consultar disponibilidade na Pousada Espírito do Mar em Cabo Frio"
          class="w-full h-full object-cover object-center filter brightness-[0.5]"
        />
        <div class="absolute inset-0 bg-gradient-to-t from-[#032B38] via-[#032B38]/50 to-transparent"></div>
      </div>

      <div class="relative z-10 container-editorial text-center flex flex-col items-center">
        <h1 class="font-serif text-4xl sm:text-6xl text-white font-normal mb-3 sm:mb-4 leading-tight">
          Consultar Disponibilidade
        </h1>
        <p class="text-sm sm:text-base text-white/80 font-light max-w-xl leading-relaxed">
          Informe as datas pretendidas e a categoria de acomodação desejada para consultar disponibilidade e tarifas na Pousada Espírito do Mar.
        </p>
      </div>
    </header>

    <!-- Booking Workflow -->
    <section class="py-12 sm:py-16 lg:py-20 bg-white">
      <div class="container-editorial">
        
        @if (!isSuccess()) {
          <div class="booking-workflow-grid grid grid-cols-1 lg:grid-cols-12 gap-8 lg:gap-12 items-start">
            
            <!-- Left: Workflow Steps (Col 1-7) -->
            <div class="lg:col-span-7 flex flex-col gap-6 sm:gap-8">

              <!-- Stepper -->
              <ol class="flex items-center" aria-label="Etapas da reserva">
                @for (s of etapas; track s.n; let last = $last) {
                  <li class="flex items-center gap-1.5 shrink-0">
                    <span
                      [class]="'w-7 h-7 rounded-full flex items-center justify-center text-xs font-semibold transition-colors ' +
                        (etapa() > s.n ? 'bg-[#8A5A1E] text-white' : etapa() === s.n ? 'bg-[#054054] text-white' : 'bg-[#EEF3F5] text-[#536B73]')"
                    >
                      @if (etapa() > s.n) {
                        <app-icon name="check" [size]="13"></app-icon>
                      } @else {
                        {{ s.n }}
                      }
                    </span>
                    <span [class]="'text-[11px] sm:text-xs font-semibold ' + (etapa() === s.n ? 'text-[#054054]' : 'text-[#536B73]')">
                      {{ s.rotulo }}
                    </span>
                  </li>
                  @if (!last) {
                    <span class="flex-1 h-px bg-[#DCE6EA] mx-2 sm:mx-3 min-w-3" aria-hidden="true"></span>
                  }
                }
              </ol>

              @if (etapa() === 1) {
              <!-- Step 1: Dates & Guests -->
              <div class="bg-white p-5 sm:p-7 border border-[#DCE6EA] shadow-sm">
                <span class="type-eyebrow text-[#8A5A1E] block mb-2">01 · Período</span>
                <h2 class="font-serif text-2xl text-[#054054] mb-4 sm:mb-5">Datas da viagem</h2>

                <app-search-bar [compacto]="true" (buscar)="aplicarBusca()" />

                <div class="mt-4 pt-4 border-t border-[#DCE6EA] text-xs text-[#536B73] flex items-center justify-between">
                  <span>Duração:</span>
                  <span class="font-medium text-[#054054]">
                    @if (datesValid()) {
                      {{ calculatedNights() }} {{ calculatedNights() === 1 ? 'diária' : 'diárias' }}
                    } @else {
                      —
                    }
                  </span>
                </div>

                @if (dateError()) {
                  <p class="mt-3 p-3 bg-[#FFF8F6] border border-[#C65D47] text-xs text-[#9E3B26]" role="alert">
                    {{ dateError() }}
                  </p>
                }

                <div class="mt-5 pt-4 border-t border-[#DCE6EA] flex justify-end">
                  <button
                    type="button"
                    class="btn-primary px-6 py-2.5 text-sm cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed"
                    (click)="avancar()"
                    [disabled]="!datesValid()"
                  >
                    Continuar
                  </button>
                </div>
              </div>
              }

              @if (etapa() === 2) {
              <!-- Step 2: Choose Accommodation -->
              <div class="bg-white p-5 sm:p-7 border border-[#DCE6EA] shadow-sm">
                <span class="type-eyebrow text-[#8A5A1E] block mb-2">02 · Categoria</span>
                <div class="flex items-start justify-between gap-3 mb-4 sm:mb-5">
                  <div>
                    <h2 class="font-serif text-2xl text-[#054054] mb-1">Escolha a acomodação</h2>
                    <p class="type-caption text-[#536B73]">Navegue pelos quartos — os livres nas suas datas mostram o total da estadia.</p>
                  </div>
                  <div class="flex gap-2 shrink-0 pt-1">
                    <button
                      type="button"
                      class="w-9 h-9 rounded-full border border-[#DCE6EA] bg-white text-[#054054] flex items-center justify-center hover:border-[#054054] transition-colors cursor-pointer"
                      aria-label="Quartos anteriores"
                      (click)="rolarQuartos(-1)"
                    >
                      <app-icon name="chevron-left" [size]="18"></app-icon>
                    </button>
                    <button
                      type="button"
                      class="w-9 h-9 rounded-full border border-[#DCE6EA] bg-white text-[#054054] flex items-center justify-center hover:border-[#054054] transition-colors cursor-pointer"
                      aria-label="Próximos quartos"
                      (click)="rolarQuartos(1)"
                    >
                      <app-icon name="chevron-right" [size]="18"></app-icon>
                    </button>
                  </div>
                </div>

                @if (accommodationService.loading()) {
                  <div class="space-y-3" aria-busy="true" aria-label="Carregando acomodações">
                    @for (ph of [1, 2, 3]; track ph) {
                      <div class="p-4 border border-[#DCE6EA] flex items-center gap-4">
                        <div class="w-16 h-16 bg-[#EEF3F5] animate-pulse rounded"></div>
                        <div class="flex-1 space-y-2">
                          <div class="h-4 w-1/3 bg-[#EEF3F5] animate-pulse rounded"></div>
                          <div class="h-3 w-1/2 bg-[#EEF3F5] animate-pulse rounded"></div>
                        </div>
                      </div>
                    }
                  </div>
                } @else if (accommodationService.accommodations().length === 0) {
                  <p class="type-body text-sm text-[#536B73] p-4 bg-[#EEF3F5] border border-[#DCE6EA]">
                    O catálogo de acomodações está em atualização. Ligue para {{ hotelConfig.phone }} para consultar as categorias disponíveis.
                  </p>
                }

                <div
                  id="trilhaQuartos"
                  class="flex gap-3 overflow-x-auto snap-x snap-mandatory scroll-smooth pb-1 -mx-1 px-1"
                  role="radiogroup"
                  aria-label="Quartos disponíveis"
                >
                  @for (acc of accommodationService.accommodations(); track acc.id) {
                    <button
                      type="button"
                      role="radio"
                      [attr.aria-checked]="selectedSuiteSlug() === acc.slug"
                      [disabled]="!accDisponivel(acc)"
                      (click)="selectedSuiteSlug.set(acc.slug)"
                      [class]="'qt-card shrink-0 snap-start w-[46%] relative text-left border rounded-xl overflow-hidden transition-all duration-200 flex flex-col group ' +
                        (!accDisponivel(acc)
                          ? 'border-[#DCE6EA] opacity-60 cursor-not-allowed bg-white'
                          : selectedSuiteSlug() === acc.slug
                            ? 'border-[#054054] ring-2 ring-[#054054]/60 bg-[#EEF3F5] cursor-pointer'
                            : 'border-[#DCE6EA] hover:border-[#054054]/50 bg-white cursor-pointer')"
                    >
                      <span class="relative block">
                        <app-card-slideshow
                          [images]="acc.images"
                          [alt]="acc.name + ' (imagem ilustrativa)'"
                          class="block w-full aspect-[4/3]"
                        />
                        @if (!accDisponivel(acc)) {
                          <span class="absolute top-2 left-2 px-2 py-0.5 rounded-full bg-[#032B38]/90 text-white text-[10px] font-semibold tracking-wide uppercase">Esgotado</span>
                        }
                      </span>
                      <span class="p-3 flex flex-col gap-0.5 flex-1">
                        <span class="font-serif text-sm sm:text-base text-[#054054] font-medium leading-snug">{{ acc.name }}</span>
                        <span class="type-caption text-[#536B73] truncate">{{ acc.view }} · Até {{ acc.guests }}</span>
                        <span class="font-serif text-sm text-[#054054] mt-1">
                          @if (accTotal(acc); as total) {
                            {{ brl(total) }}
                            <span class="type-caption text-[#536B73] font-sans block">total da estadia</span>
                          } @else {
                            {{ acc.priceLabel }}
                            <span class="type-caption text-[#536B73] font-sans block">a partir de</span>
                          }
                        </span>
                        <span class="mt-auto pt-2">
                          @if (selectedSuiteSlug() === acc.slug) {
                            <span class="w-full inline-flex items-center justify-center gap-1.5 px-2 py-2 rounded-full bg-[#054054] text-white text-xs font-semibold">
                              <app-icon name="check" [size]="13"></app-icon> Selecionado
                            </span>
                          } @else if (accDisponivel(acc)) {
                            <span class="w-full inline-flex items-center justify-center px-2 py-2 rounded-full border border-[#8A5A1E] text-[#8A5A1E] text-xs font-semibold group-hover:bg-[#054054] group-hover:border-[#054054] group-hover:text-white transition-colors">
                              Escolher
                            </span>
                          } @else {
                            <span class="w-full inline-flex items-center justify-center px-2 py-2 rounded-full bg-[#EEF3F5] text-[#536B73] text-xs font-medium">
                              Outras datas
                            </span>
                          }
                        </span>
                      </span>
                    </button>
                  }
                </div>
                <div class="mt-5 pt-4 border-t border-[#DCE6EA] flex justify-between gap-3">
                  <button
                    type="button"
                    class="px-5 py-2.5 text-sm font-semibold text-[#536B73] border border-[#DCE6EA] hover:border-[#054054]/50 hover:text-[#054054] transition-colors cursor-pointer"
                    (click)="voltar()"
                  >
                    Voltar
                  </button>
                  <button
                    type="button"
                    class="btn-primary px-6 py-2.5 text-sm cursor-pointer"
                    (click)="avancar()"
                  >
                    Continuar
                  </button>
                </div>
              </div>
              }

              @if (etapa() === 3) {
                <div class="bg-white p-5 sm:p-7 border border-[#DCE6EA] shadow-sm">
                  <span class="type-eyebrow text-[#8A5A1E] block mb-2">03 · Seus Dados</span>
                  <h2 class="font-serif text-2xl text-[#054054] mb-2">Quase lá</h2>
                  <p class="type-caption text-[#536B73] mb-4">
                    Confira o resumo ao lado e complete seus dados para garantir a reserva.
                  </p>
                  <button
                    type="button"
                    class="text-xs font-semibold text-[#8A5A1E] underline underline-offset-2 hover:text-[#054054] mb-6"
                    (click)="voltar()"
                  >
                    ← Voltar e trocar a acomodação
                  </button>

                <form (submit)="onSubmitBooking()" class="space-y-4">
                  <div class="grid grid-cols-1 sm:grid-cols-2 gap-4">
                    <div>
                      <label for="book-name" class="type-eyebrow block mb-1 text-xs">Nome Completo</label>
                      <input
                        id="book-name"
                        type="text"
                        [ngModel]="guestName()"
                        (ngModelChange)="guestName.set($event)"
                        name="guestName"
                        required
                        class="w-full bg-white border border-[#DCE6EA] p-3 text-sm text-[#054054] focus:outline-none focus:border-[#054054]"
                      />
                    </div>

                    <div>
                      <label for="book-email" class="type-eyebrow block mb-1 text-xs">E-mail</label>
                      <input
                        id="book-email"
                        type="email"
                        [ngModel]="guestEmail()"
                        (ngModelChange)="guestEmail.set($event)"
                        name="guestEmail"
                        required
                        class="w-full bg-white border border-[#DCE6EA] p-3 text-sm text-[#054054] focus:outline-none focus:border-[#054054]"
                      />
                    </div>
                  </div>

                  <div>
                    <label for="book-phone" class="type-eyebrow block mb-1 text-xs">Telefone (celular/WhatsApp)</label>
                    <div class="flex gap-2">
                      <select
                        id="book-phone-ddi"
                        name="guestPhoneDdi"
                        [ngModel]="guestPhoneDdi()"
                        (ngModelChange)="guestPhoneDdi.set($event)"
                        aria-label="Código do país (DDI)"
                        class="bg-white border border-[#DCE6EA] p-3 text-sm text-[#054054] focus:outline-none focus:border-[#054054] w-28 flex-shrink-0"
                      >
                        @for (d of ddiOptions; track d.code) {
                          <option [value]="d.code">{{ d.label }}</option>
                        }
                      </select>
                      <input
                        id="book-phone"
                        type="tel"
                        [ngModel]="guestPhone()"
                        (ngModelChange)="guestPhone.set($event)"
                        name="guestPhone"
                        placeholder="DDD + número, ex.: 85 99999-1234"
                        required
                        class="w-full bg-white border border-[#DCE6EA] p-3 text-sm text-[#054054] focus:outline-none focus:border-[#054054]"
                      />
                    </div>
                  </div>

                  @if (!extrasBloqueados()) {
                    <div class="flex flex-col gap-2">
                      <label class="flex items-center gap-2 text-sm text-[#054054] cursor-pointer">
                        <input type="checkbox" [ngModel]="earlyCheckin()" (ngModelChange)="earlyCheckin.set($event)" name="earlyCheckin" class="accent-[#054054]" />
                        Early check-in (entrada antecipada — sujeito à disponibilidade{{ taxaEarly() > 0 ? '; + ' + fmtTaxa(taxaEarly()) : '; taxa adicional, se aplicável' }})
                      </label>
                      <label class="flex items-center gap-2 text-sm text-[#054054] cursor-pointer">
                        <input type="checkbox" [ngModel]="lateCheckout()" (ngModelChange)="lateCheckout.set($event)" name="lateCheckout" class="accent-[#054054]" />
                        Late checkout (saída estendida — sujeito à disponibilidade{{ taxaLate() > 0 ? '; + ' + fmtTaxa(taxaLate()) : '; taxa adicional, se aplicável' }})
                      </label>
                    </div>
                  }

                  <div>
                    <label for="book-corporate" class="type-eyebrow block mb-1 text-xs">Código corporativo (opcional)</label>
                    <input
                      id="book-corporate"
                      type="text"
                      [ngModel]="codigoCorporativo()"
                      (ngModelChange)="onCodigoChange($event)"
                      name="codigoCorporativo"
                      placeholder="Ex.: ACME2025"
                      autocomplete="off"
                      class="w-full bg-white border border-[#DCE6EA] p-3 text-sm text-[#054054] focus:outline-none focus:border-[#054054]"
                    />
                    @if (descontoCorporativo() !== null) {
                      <p class="text-xs mt-1 text-[#1a6f4a]">Desconto de {{ descontoCorporativo() }}% aplicado na diária.</p>
                    } @else if (codigoInvalido()) {
                      <p class="text-xs mt-1 text-[#536B73]">Código não reconhecido — tarifa padrão aplicada.</p>
                    }
                  </div>

                  <div>
                    <label for="book-requests" class="type-eyebrow block mb-1 text-xs">Observações ou Preferências</label>
                    <textarea
                      id="book-requests"
                      rows="3"
                      [ngModel]="specialRequests()"
                      (ngModelChange)="specialRequests.set($event)"
                      name="specialRequests"
                      placeholder="Informe se deseja quarto com varanda, vaga no estacionamento ou outras dúvidas..."
                      class="w-full bg-white border border-[#DCE6EA] p-3 text-sm text-[#054054] focus:outline-none focus:border-[#054054] resize-none"
                    ></textarea>
                  </div>

                  <div>
                    <label class="flex items-start gap-2 cursor-pointer text-xs text-[#536B73]">
                      <input type="checkbox" [ngModel]="aceiteTermos()" (ngModelChange)="aceiteTermos.set($event)" name="aceiteTermos" required class="accent-[#054054] mt-0.5" />
                      <span>
                        Li e aceito a <a routerLink="/privacidade" target="_blank" class="underline text-[#054054]">Política de Privacidade</a>
                        e os <a routerLink="/termos-de-reserva" target="_blank" class="underline text-[#054054]">Termos de Reserva</a>,
                        incluindo a política de cancelamento. Autorizo o tratamento dos meus dados
                        para a execução da hospedagem (LGPD 13.709/18).
                      </span>
                    </label>
                    <label class="flex items-start gap-2 cursor-pointer text-xs text-[#536B73] mt-2">
                      <input type="checkbox" [ngModel]="aceiteWhatsapp()" (ngModelChange)="aceiteWhatsapp.set($event)" name="aceiteWhatsapp" class="accent-[#054054] mt-0.5" />
                      <span>
                        Autorizo receber pelo WhatsApp avisos sobre esta reserva
                        (confirmação, status do pagamento e cancelamento) — mensagens
                        transacionais apenas, sem publicidade.
                      </span>
                    </label>
                    <label class="flex items-start gap-2 cursor-pointer text-xs text-[#536B73] mt-2">
                      <input type="checkbox" [ngModel]="aceiteMarketing()" (ngModelChange)="aceiteMarketing.set($event)" name="aceiteMarketing" class="accent-[#054054] mt-0.5" />
                      <span>
                        Aceito receber ofertas e novidades da pousada por e-mail e WhatsApp
                        (opcional — posso descadastrar a qualquer momento).
                      </span>
                    </label>
                  </div>

                  @if (errorMessage()) {
                    <div class="p-3 bg-red-50 border border-red-200 text-red-700 text-xs">
                      {{ errorMessage() }}
                    </div>
                  }

                  <button
                    type="submit"
                    [disabled]="isLoading() || !aceiteTermos()"
                    class="btn-primary w-full mt-2 cursor-pointer"
                  >
                    @if (isLoading()) {
                      <span>Enviando consulta...</span>
                    } @else {
                      <span>Reservar agora</span>
                    }
                  </button>
                </form>
                </div>
              }
            </div>

            <!-- Right: Resumo + dados do hóspede (col 8-12) -->
            <div class="lg:col-span-5 flex flex-col gap-6 sm:gap-8">

              <aside aria-label="Resumo da Consulta">
                <div class="bg-white p-5 sm:p-7 border border-[#DCE6EA] shadow-sm">
                  <span class="type-eyebrow text-[#8A5A1E] block mb-2">Resumo da Consulta</span>
                  <h3 class="font-serif text-2xl text-[#054054] mb-4 sm:mb-5">Pousada Espírito do Mar</h3>

                  @if (selectedAccommodation(); as acc) {
                    <div class="mb-5 pb-5 border-b border-[#DCE6EA]">
                      <img [src]="acc.coverImage" [alt]="(selectedCategory()?.nome || acc.name) + ' (imagem ilustrativa)'" class="w-full aspect-[16/10] object-cover mb-3" />
                      <h4 class="font-serif text-xl text-[#054054]">{{ selectedCategory()?.nome || acc.name }}</h4>
                      <span class="type-caption block text-[#536B73]">{{ acc.view }} · {{ acc.beds }}</span>
                    </div>

                    <div class="space-y-2 text-xs text-[#536B73] mb-5 pb-5 border-b border-[#DCE6EA]">
                      <div class="flex justify-between">
                        <span>Período:</span>
                        <span class="text-[#054054] font-medium">{{ formatDateBr(checkIn()) }} a {{ formatDateBr(checkOut()) }}</span>
                      </div>
                      <div class="flex justify-between">
                        <span>Diárias:</span>
                        <span class="text-[#054054] font-medium">{{ datesValid() ? calculatedNights() : '—' }}</span>
                      </div>
                      <div class="flex justify-between">
                        <span>Hóspedes:</span>
                        <span class="text-[#054054] font-medium">{{ guests() }}</span>
                      </div>
                      <div class="flex justify-between">
                        <span>Tarifa:</span>
                        <span class="text-[#054054] font-medium">{{ acc.priceLabel }}</span>
                      </div>
                    </div>
                  }

                  <div class="pt-2 text-center space-y-2">
                    <a
                      [href]="'tel:' + hotelConfig.phoneHref"
                      class="btn-secondary w-full"
                    >
                      <span>Atendimento por Telefone: {{ hotelConfig.phone }}</span>
                    </a>
                    <span class="type-caption block text-[#536B73]">
                      Bairro Peró · Cabo Frio, RJ
                    </span>
                  </div>

                </div>
              </aside>

            </div>
          </div>
        } @else {
          <!-- Confirmation Screen -->
          <div class="max-w-xl mx-auto bg-white p-8 sm:p-12 border border-[#DCE6EA] text-center shadow-sm">
            <span class="w-12 h-12 rounded-full bg-[#054054] text-white flex items-center justify-center mx-auto mb-6">
              <app-icon name="check" [size]="22"></app-icon>
            </span>
            <span class="type-eyebrow text-[#8A5A1E] block mb-2">Reserva &amp; Consulta Registrada</span>
            <h2 class="font-serif text-3xl text-[#054054] mb-4">Agradecemos o seu contato</h2>
            <p class="type-body text-sm max-w-md mx-auto mb-8">
              {{ serverMessage() || ('Registramos seu interesse na categoria ' + (selectedCategory()?.nome || 'selecionada') + '.') }}
            </p>

            @if (reservaToken()) {
              <!-- Pagamento online — integral ou sinal (30%) -->
              <div class="mb-8 p-5 bg-[#EEF3F5] border border-[#DCE6EA] text-left">
                <span class="type-eyebrow text-[#8A5A1E] block mb-2">Garanta sua reserva</span>
                <p class="text-xs text-[#536B73] mb-4 leading-relaxed">
                  Sua acomodação fica reservada por <strong>30 minutos</strong>.
                  Confirme agora com cartão ou Pix e tenha a reserva garantida na hora.
                </p>

                @if (estimatedTotal() > 0) {
                  <div class="space-y-2 mb-4">
                    <label class="flex items-start gap-3 p-3 border cursor-pointer"
                      [class]="tipoPagamento() === 'integral' ? 'border-[#054054] bg-white' : 'border-[#DCE6EA]'">
                      <input type="radio" name="tipoPagamento" value="integral"
                        [checked]="tipoPagamento() === 'integral'"
                        (change)="tipoPagamento.set('integral')" class="mt-0.5" />
                      <span class="flex-1">
                        <span class="block text-sm font-medium text-[#054054]">Pagamento integral</span>
                        <span class="block text-xs text-[#536B73]">{{ paymentService.formatCentavos(estimatedTotal()) }}</span>
                      </span>
                    </label>
                    <label class="flex items-start gap-3 p-3 border cursor-pointer"
                      [class]="tipoPagamento() === 'sinal' ? 'border-[#054054] bg-white' : 'border-[#DCE6EA]'">
                      <input type="radio" name="tipoPagamento" value="sinal"
                        [checked]="tipoPagamento() === 'sinal'"
                        (change)="tipoPagamento.set('sinal')" class="mt-0.5" />
                      <span class="flex-1">
                        <span class="block text-sm font-medium text-[#054054]">Sinal de 30% agora</span>
                        <span class="block text-xs text-[#536B73]">{{ paymentService.formatCentavos(estimatedTotal() * 0.3) }} — restante no check-in</span>
                      </span>
                    </label>
                  </div>
                }

                @if (paymentError()) {
                  <div class="p-3 bg-red-50 border border-red-200 text-red-700 text-xs mb-3">
                    {{ paymentError() }}
                  </div>
                }

                <button
                  type="button"
                  (click)="pagarAgora()"
                  [disabled]="isPaying()"
                  class="btn-primary w-full cursor-pointer"
                >
                  @if (isPaying()) {
                    <span>Redirecionando ao pagamento seguro…</span>
                  } @else {
                    <span>Pagar agora — cartão ou Pix</span>
                  }
                </button>
                <p class="type-caption text-center text-[#536B73] mt-2">
                  Ambiente seguro Stripe · Ou pague na recepção no check-in
                </p>
              </div>
            }

            <div class="flex flex-col sm:flex-row items-center justify-center gap-4">
              <a
                routerLink="/"
                class="btn-primary"
              >
                Voltar ao Início
              </a>
              <a
                [href]="'tel:' + hotelConfig.phoneHref"
                class="btn-secondary"
              >
                Ligar: {{ hotelConfig.phone }}
              </a>
            </div>
          </div>
        }

      </div>
    </section>
  `
})
export class BookingComponent implements OnInit {
  public readonly hotelConfig = HOTEL_CONFIG;
  private readonly route = inject(ActivatedRoute);
  public readonly bookingService = inject(BookingService);
  public readonly paymentService = inject(PaymentService);
  public readonly accommodationService = inject(AccommodationService);
  private readonly seoService = inject(SeoService);
  private readonly el = inject(ElementRef);
  private readonly destroyRef = inject(DestroyRef);
  private readonly motion = inject(MotionService);
  private readonly availability = inject(AvailabilityService);
  private readonly searchState = inject(SearchStateService);

  /** Total exato da estadia (centavos) — a busca pública soma noite a
   * noite com tarifa de período; `null` cai na estimativa por diária. */
  public readonly precoReal = signal<number | null>(null);
  private precoReq = 0;

  /** Unidades livres no período consultado (slug → total em centavos).
   * `null` = período inválido/ainda não consultado → categorias sem selo. */
  private readonly dispSlugs = signal<Set<string> | null>(null);
  private readonly dispPrecos = signal<Record<string, number>>({});

  public readonly checkIn = signal<string>(this.bookingService.filter().checkIn);
  public readonly checkOut = signal<string>(this.bookingService.filter().checkOut);
  public readonly guests = signal<number>(this.bookingService.filter().guests);
  public readonly selectedSuiteSlug = signal<string>('quarto-duplo-standard');

  public readonly codigoCorporativo = signal<string>('');
  public readonly descontoCorporativo = signal<number | null>(null);
  public readonly codigoInvalido = signal<boolean>(false);
  private codigoTimer: ReturnType<typeof setTimeout> | null = null;

  public readonly guestName = signal<string>('');
  public readonly guestEmail = signal<string>('');
  public readonly guestPhone = signal<string>('');
  public readonly guestPhoneDdi = signal<string>('55');
  /** DDI: países de origem mais comuns dos hóspedes — Brasil primeiro. */
  public readonly ddiOptions = [
    { code: '55', label: '+55 BR' },
    { code: '1', label: '+1 US/CA' },
    { code: '351', label: '+351 PT' },
    { code: '34', label: '+34 ES' },
    { code: '44', label: '+44 UK' },
    { code: '49', label: '+49 DE' },
    { code: '33', label: '+33 FR' },
    { code: '39', label: '+39 IT' },
    { code: '46', label: '+46 SE' },
    { code: '47', label: '+47 NO' },
    { code: '54', label: '+54 AR' },
    { code: '598', label: '+598 UY' },
    { code: '595', label: '+595 PY' },
    { code: '56', label: '+56 CL' },
    { code: '57', label: '+57 CO' },
    { code: '52', label: '+52 MX' },
  ];
  public readonly specialRequests = signal<string>('');
  public readonly earlyCheckin = signal<boolean>(false);
  public readonly lateCheckout = signal<boolean>(false);
  /** Alta temporada bloqueia early/late — janelas vêm de /publico/regras;
   *  o servidor revalida no envio (a URL nunca é autoridade). */
  public readonly extrasBloqueados = computed(() =>
    this.bookingService.emAltaTemporada(this.checkIn(), this.checkOut())
  );
  public readonly taxaEarly = computed(() => this.bookingService.regras().taxa_early);
  public readonly taxaLate = computed(() => this.bookingService.regras().taxa_late);
  public readonly aceiteTermos = signal<boolean>(false);
  public readonly aceiteMarketing = signal<boolean>(false);
  public readonly aceiteWhatsapp = signal<boolean>(true);
  public readonly isLoading = signal<boolean>(false);
  public readonly isSuccess = signal<boolean>(false);

  /** Wizard — período → categoria → dados; o resumo fica sempre à direita. */
  public readonly etapa = signal<1 | 2 | 3>(1);
  public readonly etapas = [
    { n: 1, rotulo: 'Período' },
    { n: 2, rotulo: 'Acomodação' },
    { n: 3, rotulo: 'Seus dados' },
  ];
  public readonly serverMessage = signal<string>('');
  public readonly errorMessage = signal<string>('');

  // Pagamento online — token opaco da reserva criada + escolha do tipo.
  public readonly reservaToken = signal<string | null>(null);
  public readonly tipoPagamento = signal<TipoPagamento>('integral');
  public readonly isPaying = signal<boolean>(false);
  public readonly paymentError = signal<string>('');

  constructor() {
    afterNextRender(() => {
      // Aquece DNS+TLS do checkout hospedado — ao clicar "Pagar agora" o
      // browser já tem a conexão pronta e a página do Stripe abre antes.
      const link = document.createElement('link');
      link.rel = 'preconnect';
      link.href = 'https://checkout.stripe.com';
      link.crossOrigin = 'anonymous';
      document.head.appendChild(link);
      this.initAnimations();
    });

    // Preço real da estadia: datas+hóspedes válidos disparam a busca
    // pública (rate-limitada) e o total exato substitui a estimativa —
    // resposta fora de ordem é descartada pelo contador de requisição.
    effect(() => {
      const ci = this.checkIn();
      const co = this.checkOut();
      const g = this.guests();
      const slug = this.selectedSuiteSlug();
      if (!this.datesValid()) {
        this.dispSlugs.set(null);
        this.dispPrecos.set({});
        this.precoReal.set(null);
        return;
      }
      const req = ++this.precoReq;
      this.availability
        .buscar({
          date: { mode: 'dates', checkIn: ci, checkOut: co, toleranceDays: 0 },
          guests: { adults: Math.max(1, g), children: 0, infants: 0, pets: 0 },
          acomodacaoSlug: slug,
        })
        .then((resp) => {
          if (req !== this.precoReq) return;
          const unidades = resp.alternativas
            .find((a) => a.inicio === ci && a.fim === co)
            ?.acomodacoes ?? [];
          this.dispSlugs.set(new Set(unidades.map((u) => u.slug)));
          const precos: Record<string, number> = {};
          for (const u of unidades) {
            if (u.valor_total) precos[u.slug] = Math.round(Number(u.valor_total) * 100);
          }
          this.dispPrecos.set(precos);
          const livre = this.selectedCategory()?.unidades.find((u) => precos[u.slug] !== undefined);
          this.precoReal.set(precos[slug] ?? (livre ? precos[livre.slug] : null));
        })
        .catch(() => {
          this.dispSlugs.set(null);
          this.dispPrecos.set({});
          this.precoReal.set(null);
        });
    });
  }

  public readonly todayIso = this.toIsoDate(new Date());

  /** Datas válidas: ambas preenchidas, check-in não no passado, saída após entrada. */
  public readonly datesValid = computed(() => {
    const ci = this.checkIn();
    const co = this.checkOut();
    if (!ci || !co) return false;
    const start = new Date(`${ci}T00:00:00`).getTime();
    const end = new Date(`${co}T00:00:00`).getTime();
    if (Number.isNaN(start) || Number.isNaN(end)) return false;
    const today = new Date(`${this.todayIso}T00:00:00`).getTime();
    return start >= today && end > start;
  });

  public readonly dateError = computed(() => {
    const ci = this.checkIn();
    const co = this.checkOut();
    if (!ci || !co) return 'Informe as datas de check-in e check-out para consultar a disponibilidade.';
    const start = new Date(`${ci}T00:00:00`).getTime();
    const end = new Date(`${co}T00:00:00`).getTime();
    if (Number.isNaN(start) || Number.isNaN(end)) return 'As datas informadas não são válidas.';
    const today = new Date(`${this.todayIso}T00:00:00`).getTime();
    if (start < today) return 'A data de check-in não pode ser anterior a hoje.';
    if (end <= start) return 'A data de check-out deve ser posterior à data de check-in.';
    return '';
  });

  public readonly calculatedNights = computed(() => {
    if (!this.datesValid()) return 0;
    const start = new Date(`${this.checkIn()}T00:00:00`).getTime();
    const end = new Date(`${this.checkOut()}T00:00:00`).getTime();
    return Math.ceil((end - start) / (1000 * 60 * 60 * 24));
  });

  public readonly selectedAccommodation = computed<Accommodation | undefined>(() => {
    return this.accommodationService.getBySlug(this.selectedSuiteSlug()) || this.accommodationService.accommodations()[0];
  });

  /** Chave da categoria — nome da unidade sem o número final
   * ("Standard 101" → "Standard"). Sem número, o nome inteiro é a chave. */
  private catKey(acc: Accommodation): string {
    return acc.name.replace(/\s*\d+\s*$/, '').trim() || acc.name;
  }

  /** Acomodações agrupadas por categoria, ordenadas da mais barata à
   * mais cara — o hóspede compara tipos, não unidades numeradas. */
  public readonly categorias = computed<CategoriaAcomodacao[]>(() => {
    const grupos = new Map<string, CategoriaAcomodacao>();
    for (const acc of this.accommodationService.accommodations()) {
      const key = this.catKey(acc);
      const cat = grupos.get(key);
      if (cat) {
        cat.unidades.push(acc);
        cat.maxGuests = Math.max(cat.maxGuests, acc.guests);
        if (acc.price != null && (cat.minPreco == null || acc.price < cat.minPreco)) {
          cat.minPreco = acc.price;
        }
      } else {
        grupos.set(key, {
          key,
          nome: key,
          slug: acc.slug,
          coverImage: acc.coverImage,
          view: acc.view,
          maxGuests: acc.guests,
          minPreco: acc.price ?? null,
          priceLabel: acc.priceLabel,
          unidades: [acc],
        });
      }
    }
    return [...grupos.values()].sort((a, b) => (a.minPreco ?? 0) - (b.minPreco ?? 0));
  });

  public readonly selectedCategory = computed<CategoriaAcomodacao | undefined>(() => {
    const acc = this.selectedAccommodation();
    if (!acc) return undefined;
    const key = this.catKey(acc);
    return this.categorias().find((c) => c.key === key);
  });

  /** Unidade livre no período — `null` no conjunto (período não
   * consultado ainda) libera todas. */
  public accDisponivel(acc: Accommodation): boolean {
    const slugs = this.dispSlugs();
    return slugs === null || slugs.has(acc.slug);
  }

  /** Total exato da estadia da unidade (centavos) quando consultado. */
  public accTotal(acc: Accommodation): number | null {
    return this.dispPrecos()[acc.slug] ?? null;
  }

  /** Carrossel de quartos — rola um card por clique na seta. */
  public rolarQuartos(dir: 1 | -1): void {
    const track: HTMLElement | null = this.el.nativeElement.querySelector('#trilhaQuartos');
    if (!track) return;
    const card = track.querySelector('.qt-card');
    const passo = card ? (card as HTMLElement).clientWidth + 12 : track.clientWidth / 2;
    track.scrollBy({ left: passo * dir, behavior: 'smooth' });
  }

  public brl(centavos: number): string {
    return (centavos / 100).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });
  }

  /** Taxa early/late — vem em R$ da API (não em centavos). */
  public fmtTaxa(reais: number): string {
    return reais.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });
  }

  /** Avança no wizard — o passo 1 exige datas válidas (botão já vem
   * desabilitado; o guard cobre Enter/teclado). */
  public avancar(): void {
    const e = this.etapa();
    if (e === 1 && !this.datesValid()) return;
    if (e < 3) {
      this.etapa.set((e + 1) as 1 | 2 | 3);
      this.rolarAoFluxo();
    }
  }

  public voltar(): void {
    const e = this.etapa();
    if (e > 1) {
      this.etapa.set((e - 1) as 1 | 2 | 3);
      this.rolarAoFluxo();
    }
  }

  private rolarAoFluxo(): void {
    this.el.nativeElement
      .querySelector('.booking-workflow-grid')
      ?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  }

  private toIsoDate(d: Date): string {
    const y = d.getFullYear();
    const m = String(d.getMonth() + 1).padStart(2, '0');
    const day = String(d.getDate()).padStart(2, '0');
    return `${y}-${m}-${day}`;
  }

  public formatDateBr(iso: string): string {
    if (!iso) return '—';
    const [y, m, d] = iso.split('-');
    return `${d}/${m}/${y}`;
  }

  public ngOnInit(): void {
    this.seoService.updateSeo({
      title: 'Consultar Disponibilidade | Pousada Espírito do Mar, Cabo Frio',
      description: 'Consulte a disponibilidade de hospedagem na Pousada Espírito do Mar, localizada no bairro Peró, em Cabo Frio (RJ).',
      url: `${HOTEL_CONFIG.siteUrl}/reservar`
    });

    this.route.queryParamMap.subscribe((params) => {
      const suite = params.get('suite');
      const checkIn = params.get('checkIn');
      const checkOut = params.get('checkOut');
      const guests = params.get('guests');

      if (suite) this.selectedSuiteSlug.set(suite);
      if (checkIn) this.checkIn.set(checkIn);
      if (checkOut) this.checkOut.set(checkOut);
      if (guests) this.guests.set(Number(guests));

      // A pílula espelha o link — hóspede vê as datas/hóspedes já preenchidos.
      if (checkIn) this.searchState.checkIn.set(checkIn);
      if (checkOut) this.searchState.checkOut.set(checkOut);
      if (guests) {
        this.searchState.guests.set({ adults: Number(guests), children: 0, infants: 0, pets: 0 });
      }
    });
  }

  /** A pílula aplica o critério à reserva. Datas exatas vão direto aos
   * campos; modo flexível resolve a primeira janela com unidade livre —
   * a reserva sempre precisa de check-in/check-out concretos. */
  public async aplicarBusca(): Promise<void> {
    const g = this.searchState.guests();
    this.guests.set(Math.max(1, g.adults + g.children));

    if (this.searchState.mode() === 'dates') {
      this.checkIn.set(this.searchState.checkIn());
      this.checkOut.set(this.searchState.checkOut());
      return;
    }

    this.searchState.loading.set(true);
    this.errorMessage.set('');
    try {
      const resp = await this.availability.buscar({
        date: {
          mode: 'flexible',
          stayPreset: this.searchState.stayPreset(),
          months: this.searchState.months(),
        },
        guests: { adults: g.adults, children: g.children, infants: g.infants, pets: g.pets },
      });
      const janela = resp.alternativas.find((a) => a.acomodacoes.length > 0);
      if (!janela) {
        this.errorMessage.set('Não encontramos disponibilidade nesses critérios — ajuste as datas ou fale com a recepção.');
        return;
      }
      this.checkIn.set(janela.inicio);
      this.checkOut.set(janela.fim);
    } catch {
      this.errorMessage.set('Não foi possível consultar a disponibilidade agora. Tente novamente.');
    } finally {
      this.searchState.loading.set(false);
    }
  }

  public async onSubmitBooking(): Promise<void> {
    if (this.isLoading()) return;
    if (!this.datesValid()) {
      this.errorMessage.set(this.dateError());
      return;
    }
    if (!this.guestName() || !this.guestEmail() || !this.guestPhone()) return;

    const acc = this.selectedAccommodation();
    if (!acc) {
      this.errorMessage.set('Selecione uma categoria de acomodação para continuar.');
      return;
    }

    this.isLoading.set(true);
    this.errorMessage.set('');

    const resp = await this.bookingService.submitBookingRequest({
      checkIn: this.checkIn(),
      checkOut: this.checkOut(),
      guests: this.guests(),
      accommodationSlug: acc.slug,
      accommodationName: this.selectedCategory()?.nome ?? acc.name,
      guestName: this.guestName(),
      guestEmail: this.guestEmail(),
      guestPhone: this.guestPhone(),
      guestPhoneDdi: this.guestPhoneDdi(),
      specialRequests: this.specialRequests(),
      codigoCorporativo: this.descontoCorporativo() !== null
        ? this.codigoCorporativo().trim().toUpperCase()
        : undefined,
      earlyCheckin: this.earlyCheckin() && !this.extrasBloqueados(),
      lateCheckout: this.lateCheckout() && !this.extrasBloqueados(),
      aceitoTermos: this.aceiteTermos(),
      aceitoMarketing: this.aceiteMarketing(),
      aceitoWhatsapp: this.aceiteWhatsapp(),
      totalNights: this.calculatedNights(),
      estimatedTotal: acc.price ? acc.price * this.calculatedNights() : undefined
    });

    this.isLoading.set(false);
    if (resp.success) {
      this.serverMessage.set(resp.message);
      this.reservaToken.set(resp.token ?? null);
      this.isSuccess.set(true);
    } else {
      this.errorMessage.set(resp.message);
    }
  }

  /** Total exibido ao hóspede — exato da busca pública quando a estadia
   * está precificável; diária do CMS estima quando ainda não. */
  public readonly estimatedTotal = computed(() => {
    const desc = this.descontoCorporativo();
    const fator = desc !== null ? 1 - desc / 100 : 1;
    const real = this.precoReal();
    if (real !== null && real > 0) return Math.round(real * fator);
    const acc = this.selectedAccommodation();
    if (!acc?.price) return 0;
    return Math.round(acc.price * this.calculatedNights() * fator * 100);
  });

  /** Valida o código corporativo com debounce — desconto só se vigente. */
  public onCodigoChange(valor: string): void {
    this.codigoCorporativo.set(valor);
    this.descontoCorporativo.set(null);
    this.codigoInvalido.set(false);
    if (this.codigoTimer) clearTimeout(this.codigoTimer);
    const codigo = valor.trim();
    if (codigo.length < 4) return;
    this.codigoTimer = setTimeout(() => this.validarCodigo(codigo), 500);
  }

  private async validarCodigo(codigo: string): Promise<void> {
    const data = await this.bookingService.validarContrato(codigo);
    // Só aplica se o campo ainda tiver o mesmo código (digitação posterior).
    if (codigo !== this.codigoCorporativo().trim()) return;
    if (data?.valido && typeof data.desconto_pct === 'number') {
      this.descontoCorporativo.set(data.desconto_pct);
      this.codigoInvalido.set(false);
    } else {
      this.descontoCorporativo.set(null);
      this.codigoInvalido.set(data !== null);
    }
  }

  /** Cria a sessão Stripe e redireciona o hóspede ao checkout hospedado. */
  public async pagarAgora(): Promise<void> {
    const token = this.reservaToken();
    if (!token || this.isPaying()) return;
    this.isPaying.set(true);
    this.paymentError.set('');
    const out = await this.paymentService.criarCheckout(token, this.tipoPagamento());
    if (!out?.checkout_url) {
      this.isPaying.set(false);
      this.paymentError.set(
        'Não foi possível iniciar o pagamento agora. Tente novamente ou reserve e pague na recepção.'
      );
      return;
    }
    window.location.href = out.checkout_url;
  }

  private initAnimations(): void {
    const root = this.el.nativeElement as HTMLElement;
    this.motion.createScope(root, () => {
      const header = root.querySelector<HTMLElement>('.booking-page-header');
      const workflow = root.querySelector<HTMLElement>('.booking-workflow-grid');

      if (header) {
        this.motion.animateScrollReveal(header, { y: 28, duration: 0.85 });
      }

      if (workflow) {
        this.motion.animateScrollReveal(workflow, { y: 24, duration: 0.8, delay: 0.1, trigger: workflow });
      }
    }, this.destroyRef);
  }
}
