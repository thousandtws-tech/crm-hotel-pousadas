import { Component, afterNextRender, ElementRef, inject, DestroyRef, OnInit, signal, computed, effect } from '@angular/core';
import { ActivatedRoute, RouterLink } from '@angular/router';
import { FormsModule } from '@angular/forms';
import { BookingService } from '../../core/services/booking.service';
import { PaymentService, PixDireto, TipoPagamento } from '../../core/services/payment.service';
import { AccommodationService } from '../../core/services/accommodation.service';
import { AvailabilityService } from '../../core/services/availability.service';
import { Accommodation } from '../../core/models/accommodation.model';
import { SeoService } from '../../core/services/seo.service';
import { IconComponent } from '../../shared/components/icons/icon.component';
import { HOTEL_CONFIG } from '../../core/config/hotel-config';
import { MotionService } from '../../core/services/motion.service';
import { DateRangePickerComponent } from '../../shared/components/search/date-range-picker.component';
import { DateToleranceSelectorComponent } from '../../shared/components/search/date-tolerance-selector.component';
import { FlexibleStayPickerComponent } from '../../shared/components/search/flexible-stay-picker.component';
import { GuestSelectorComponent } from '../../shared/components/search/guest-selector.component';
import { CardSlideshowComponent } from '../../shared/components/card-slideshow/card-slideshow.component';
import { MatBottomSheet } from '@angular/material/bottom-sheet';
import { NoopScrollStrategy } from '@angular/cdk/overlay';
import { QuartoSheetComponent, QuartoSheetData } from './quarto-sheet.component';
import { LegalSheetComponent, TipoLegal } from './legal-sheet.component';
import { GuestService } from '../../core/services/guest.service';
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
  imports: [
    RouterLink,
    FormsModule,
    IconComponent,
    DateRangePickerComponent,
    DateToleranceSelectorComponent,
    FlexibleStayPickerComponent,
    GuestSelectorComponent,
    CardSlideshowComponent,
  ],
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
        <h1 class="font-serif text-4xl sm:text-6xl text-white font-bold mb-3 sm:mb-4 leading-tight">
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
            
            <!-- Workflow Steps — passos 1 e 2 usam largura ampla; passo 3 fica centralizado -->
            <div
              [class]="'flex flex-col gap-6 sm:gap-8 ' +
                (etapa() <= 2 ? 'lg:col-span-12' : 'lg:col-span-8 lg:col-start-3')"
            >

              <!-- Stepper estilo pílula Airbnb — centralizado, clicável e com resumo vivo -->
              <nav class="flex justify-center" aria-label="Etapas da reserva">
                <ol class="w-full max-w-3xl bg-white border border-[#DCE6EA] rounded-full shadow-sm p-1.5 grid grid-cols-3 items-stretch">
                  @for (s of etapas; track s.n) {
                    <li class="flex">
                      <button
                        type="button"
                        (click)="irParaEtapa(s.n)"
                        [disabled]="s.n > 1 && !datesValid()"
                        [attr.aria-current]="etapa() === s.n ? 'step' : null"
                        [class]="'w-full rounded-full px-3 sm:px-5 py-2 sm:py-2.5 flex items-center gap-2.5 text-left transition-all ' +
                          (etapa() === s.n
                            ? 'bg-[#054054] text-white shadow-sm cursor-pointer'
                            : s.n > 1 && !datesValid()
                              ? 'text-[#536B73]/50 cursor-not-allowed'
                              : 'text-[#054054] hover:bg-[#F5F8F9] cursor-pointer')"
                      >
                        <span
                          [class]="'w-7 h-7 rounded-full shrink-0 inline-flex items-center justify-center text-xs font-semibold leading-none transition-colors ' +
                            (etapa() === s.n
                              ? 'bg-white text-[#054054]'
                              : etapa() > s.n
                                ? 'bg-[#8A5A1E] text-white'
                                : 'bg-[#EEF3F5] text-[#536B73]')"
                        >
                          @if (etapa() > s.n) {
                            <app-icon name="check" [size]="13"></app-icon>
                          } @else {
                            {{ s.n }}
                          }
                        </span>
                        <span class="min-w-0 flex-1">
                          <span
                            [class]="'block text-[11px] sm:text-xs font-semibold leading-tight truncate ' +
                              (etapa() === s.n ? 'text-white' : 'text-[#054054]')"
                          >
                            {{ s.rotulo }}
                          </span>
                          <span
                            [class]="'hidden sm:block text-[11px] leading-tight truncate mt-0.5 ' +
                              (etapa() === s.n ? 'text-white/80' : 'text-[#536B73]')"
                          >
                            {{ resumoEtapa(s.n) }}
                          </span>
                        </span>
                      </button>
                    </li>
                  }
                </ol>
              </nav>

              @if (etapa() === 1) {
              <!-- Step 1: Quando (Datas ou Flexível) + Quem (Adultos, Crianças, Bebês, Pets) abertos direto -->
              <div class="bg-white p-5 sm:p-7 border border-[#DCE6EA] shadow-sm rounded-2xl">
                <div class="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 mb-6 pb-4 border-b border-[#EEF3F5]">
                  <div>
                    <span class="type-eyebrow text-[#8A5A1E] block mb-1">01 · Período e Hóspedes</span>
                    <h2 class="font-serif text-2xl text-[#054054]">Datas da viagem e quem vai com você</h2>
                  </div>

                  <!-- Toggle Datas / Flexível (Um fim de semana · Uma semana · Um mês) -->
                  <div class="inline-flex self-start sm:self-auto bg-[#EEF3F5] rounded-xl p-1" role="tablist" aria-label="Modo de datas">
                    <button
                      type="button"
                      role="tab"
                      [attr.aria-selected]="searchState.mode() === 'dates'"
                      class="px-5 py-2 rounded-lg text-xs sm:text-sm font-semibold transition-colors cursor-pointer"
                      [class]="searchState.mode() === 'dates' ? 'bg-white text-[#054054] shadow-sm' : 'text-[#536B73] hover:text-[#054054]'"
                      (click)="searchState.mode.set('dates')"
                    >Datas</button>
                    <button
                      type="button"
                      role="tab"
                      [attr.aria-selected]="searchState.mode() === 'flexible'"
                      class="px-5 py-2 rounded-lg text-xs sm:text-sm font-semibold transition-colors cursor-pointer"
                      [class]="searchState.mode() === 'flexible' ? 'bg-white text-[#054054] shadow-sm' : 'text-[#536B73] hover:text-[#054054]'"
                      (click)="searchState.mode.set('flexible')"
                    >Flexível</button>
                  </div>
                </div>

                <!-- Grid responsiva: Quando (esquerda, 7 col) + Quem (direita, 5 col) -->
                <div class="grid grid-cols-1 lg:grid-cols-12 gap-6 lg:gap-8 items-start">
                  <!-- Coluna Quando -->
                  <div class="lg:col-span-7 bg-[#FBFDFF] border border-[#DCE6EA] rounded-2xl p-4 sm:p-6">
                    <div class="flex flex-wrap items-center justify-between gap-2 mb-4 pb-3 border-b border-[#EEF3F5]">
                      <div>
                        <span class="block text-xs font-semibold uppercase tracking-wider text-[#536B73]">Quando</span>
                        <span class="block text-sm sm:text-base font-semibold text-[#054054] mt-0.5">
                          @if (searchState.mode() === 'dates') {
                            @if (checkIn() && checkOut()) {
                              {{ formatDateBr(checkIn()) }} → {{ formatDateBr(checkOut()) }}
                              ({{ calculatedNights() }} {{ calculatedNights() === 1 ? 'diária' : 'diárias' }})
                            } @else if (checkIn()) {
                              Entrada {{ formatDateBr(checkIn()) }} — escolha a saída
                            } @else {
                              Selecione a entrada e a saída no calendário
                            }
                          } @else {
                            Estadia flexível — escolha a duração e os meses
                          }
                        </span>
                      </div>
                      @if (checkIn() || checkOut() || searchState.months().length) {
                        <button
                          type="button"
                          class="text-xs font-medium text-[#536B73] underline underline-offset-2 hover:text-[#054054] cursor-pointer"
                          (click)="limparDatas()"
                        >Limpar</button>
                      }
                    </div>

                    @if (searchState.mode() === 'dates') {
                      <app-date-range-picker
                        [(checkIn)]="checkIn"
                        [(checkOut)]="checkOut"
                        [hoje]="searchState.hoje()"
                        [horizonte]="searchState.horizonte()"
                      />
                      <div class="mt-5 pt-4 border-t border-[#EEF3F5]">
                        <app-tolerance-selector
                          [(tolerance)]="searchState.tolerance"
                          [noites]="calculatedNights() || null"
                        />
                      </div>
                    } @else {
                      <app-flexible-stay-picker
                        [(stayPreset)]="searchState.stayPreset"
                        [(months)]="searchState.months"
                        [hoje]="searchState.hoje()"
                        [horizonte]="searchState.horizonte()"
                      />
                    }
                  </div>

                  <!-- Coluna Quem: Adultos, Crianças, Bebês e Animais de estimação -->
                  <div class="lg:col-span-5 bg-[#FBFDFF] border border-[#DCE6EA] rounded-2xl p-4 sm:p-6">
                    <div class="flex items-center justify-between gap-2 mb-2 pb-3 border-b border-[#EEF3F5]">
                      <div>
                        <span class="block text-xs font-semibold uppercase tracking-wider text-[#536B73]">Quem</span>
                        <span class="block text-sm sm:text-base font-semibold text-[#054054] mt-0.5">
                          {{ resumoQuemDetalhado() }}
                        </span>
                      </div>
                      <button
                        type="button"
                        class="text-xs font-medium text-[#536B73] underline underline-offset-2 hover:text-[#054054] cursor-pointer"
                        (click)="limparHospedes()"
                      >Limpar</button>
                    </div>

                    <app-guest-selector [(guests)]="searchState.guests" />
                  </div>
                </div>

                @if (errorMessage()) {
                  <p class="mt-4 p-3 rounded-lg bg-[#FFF8F6] border border-[#C65D47] text-xs text-[#9E3B26]" role="alert">
                    {{ errorMessage() }}
                  </p>
                } @else if (searchState.mode() === 'dates' && dateError() && (checkIn() || checkOut())) {
                  <p class="mt-4 p-3 rounded-lg bg-[#FFF8F6] border border-[#C65D47] text-xs text-[#9E3B26]" role="alert">
                    {{ dateError() }}
                  </p>
                }

                <!-- Rodapé de ação do Passo 1 -->
                <div class="mt-6 pt-4 border-t border-[#DCE6EA] flex flex-wrap items-center justify-between gap-4">
                  <div class="text-xs sm:text-sm text-[#536B73]">
                    <span>Por diária: </span>
                    <strong class="font-semibold text-[#054054]">
                      @if (diariaMin(); as d) {
                        a partir de {{ brl(d) }}
                      } @else {
                        selecione as datas para ver as tarifas
                      }
                    </strong>
                  </div>
                  <button
                    type="button"
                    class="btn-primary px-6 py-2.5 text-sm cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed"
                    (click)="avancar()"
                    [disabled]="!passo1Pronto() || searchState.loading()"
                  >
                    {{ searchState.loading() ? 'Consultando…' : 'Continuar' }}
                  </button>
                </div>
              </div>
              }

              @if (etapa() === 2) {
              <!-- Step 2: Choose Accommodation -->
              <div class="bg-white p-5 sm:p-7 border border-[#DCE6EA] shadow-sm">
                <span class="type-eyebrow text-[#8A5A1E] block mb-2">02 · Categoria</span>
                <div class="mb-4 sm:mb-5">
                  <h2 class="font-serif text-2xl text-[#054054] mb-1">Escolha a acomodação</h2>
                  <p class="type-caption text-[#536B73]">Navegue pelos quartos — os livres nas suas datas mostram o total da estadia.</p>
                </div>

                @if (accommodationService.loading()) {
                  <div class="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 2xl:grid-cols-5 gap-x-5 gap-y-7" aria-busy="true" aria-label="Carregando acomodações">
                    @for (ph of [1, 2, 3, 4]; track ph) {
                      <div>
                        <div class="aspect-[20/19] bg-[#EEF3F5] animate-pulse rounded-xl"></div>
                        <div class="mt-2.5 h-4 w-2/3 bg-[#EEF3F5] animate-pulse rounded"></div>
                        <div class="mt-1.5 h-3 w-1/2 bg-[#EEF3F5] animate-pulse rounded"></div>
                      </div>
                    }
                  </div>
                } @else if (accommodationService.accommodations().length === 0) {
                  <p class="type-body text-sm text-[#536B73] p-4 bg-[#EEF3F5] border border-[#DCE6EA]">
                    O catálogo de acomodações está em atualização. Ligue para {{ hotelConfig.phone }} para consultar as categorias disponíveis.
                  </p>
                }

                <!-- Galeria estilo Airbnb — grade de quartos, fotos atravessam no hover -->
                <div
                  class="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 2xl:grid-cols-5 gap-x-5 gap-y-7"
                  role="radiogroup"
                  aria-label="Quartos disponíveis"
                >
                  @for (acc of accommodationService.accommodations(); track acc.id) {
                    <button
                      type="button"
                      role="radio"
                      [attr.aria-checked]="selectedSuiteSlug() === acc.slug"
                      [attr.aria-label]="'Ver fotos e detalhes de ' + acc.name"
                      (click)="abrirQuarto(acc)"
                      [class]="'qt-card group relative flex flex-col text-left transition-all duration-200 ' +
                        (!accDisponivel(acc) ? 'opacity-60 cursor-pointer' : 'cursor-pointer')"
                    >
                      <span
                        [class]="'relative block w-full aspect-[20/19] rounded-xl overflow-hidden ' +
                          (selectedSuiteSlug() === acc.slug
                            ? 'ring-2 ring-[#054054] ring-offset-2'
                            : 'group-hover:shadow-lg')"
                      >
                        <app-card-slideshow
                          [images]="acc.images"
                          [alt]="acc.name + ' (imagem ilustrativa)'"
                          class="block w-full h-full"
                        />
                        @if (!accDisponivel(acc)) {
                          <span class="absolute top-2.5 left-2.5 px-2.5 py-1 rounded-full bg-[#032B38]/90 text-white text-[10px] font-semibold tracking-wide uppercase">Esgotado</span>
                        } @else if (selectedSuiteSlug() === acc.slug) {
                          <span class="absolute top-2.5 right-2.5 px-2.5 py-1 rounded-full bg-[#054054] text-white text-[10px] font-semibold flex items-center gap-1">
                            <app-icon name="check" [size]="11"></app-icon> Selecionado
                          </span>
                        } @else {
                          <span class="absolute top-2.5 right-2.5 px-2.5 py-1 rounded-full bg-white/95 text-[#054054] text-[10px] font-semibold opacity-0 group-hover:opacity-100 transition-opacity">Ver quarto</span>
                        }
                      </span>
                      <span class="pt-2.5 flex flex-col gap-0.5">
                        <span class="font-serif text-base text-[#054054] font-bold leading-snug truncate">{{ acc.name }}</span>
                        <span class="type-caption text-[#536B73] truncate">{{ acc.view }} · Até {{ acc.guests }}</span>
                        <span class="mt-1 text-sm">
                          @if (accTotal(acc); as total) {
                            <strong class="text-[#054054] font-semibold">{{ brl(total) }}</strong>
                            <span class="type-caption text-[#536B73]"> total da estadia</span>
                          } @else {
                            <strong class="text-[#054054] font-semibold">{{ acc.priceLabel }}</strong>
                            <span class="type-caption text-[#536B73]"> a partir de</span>
                          }
                        </span>
                      </span>
                    </button>
                  }
                </div>
                <div class="sticky bottom-0 z-10 -mx-5 sm:-mx-7 -mb-5 sm:-mb-7 px-5 sm:px-7 py-4 mt-5 border-t border-[#DCE6EA] bg-white flex justify-end gap-3">
                  <button
                    type="button"
                    class="px-5 py-2.5 text-sm font-semibold text-[#536B73] border border-[#DCE6EA] hover:border-[#054054]/50 hover:text-[#054054] transition-colors cursor-pointer bg-white"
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
                        placeholder="Como consta no documento"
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
                        placeholder="seu@email.com"
                        required
                        class="w-full bg-white border border-[#DCE6EA] p-3 text-sm text-[#054054] focus:outline-none focus:border-[#054054]"
                      />
                    </div>
                  </div>

                  <div class="grid grid-cols-1 sm:grid-cols-2 gap-4">
                    <div>
                      <label for="book-cpf" class="type-eyebrow block mb-1 text-xs">CPF</label>
                      <input
                        id="book-cpf"
                        type="text"
                        inputmode="numeric"
                        maxlength="14"
                        [ngModel]="guestCpf()"
                        (ngModelChange)="onCpfChange($event)"
                        name="guestCpf"
                        placeholder="000.000.000-00"
                        required
                        class="w-full bg-white border border-[#DCE6EA] p-3 text-sm text-[#054054] focus:outline-none focus:border-[#054054]"
                      />
                    </div>

                    <div>
                      <label for="book-birth" class="type-eyebrow block mb-1 text-xs">Data de Nascimento</label>
                      <input
                        id="book-birth"
                        type="date"
                        [max]="todayIso"
                        [ngModel]="guestBirthDate()"
                        (ngModelChange)="guestBirthDate.set($event)"
                        name="guestBirthDate"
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
                        Li e aceito a
                        <button
                          type="button"
                          class="underline text-[#054054] font-medium hover:text-[#8A5A1E] cursor-pointer"
                          (click)="abrirLegal('privacidade', $event)"
                        >Política de Privacidade</button>
                        e os
                        <button
                          type="button"
                          class="underline text-[#054054] font-medium hover:text-[#8A5A1E] cursor-pointer"
                          (click)="abrirLegal('termos', $event)"
                        >Termos de Reserva</button>,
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

          </div>
        } @else {
          <!-- Confirmation & Checkout Screen — estilo Airbnb "Confirmar e pagar" (2 colunas) -->
          <div class="max-w-5xl mx-auto">
            <!-- Cabeçalho de confirmação -->
            <div class="flex flex-col sm:flex-row sm:items-center justify-between gap-4 pb-6 mb-8 border-b border-[#DCE6EA]">
              <div class="flex items-start sm:items-center gap-4">
                <span class="w-12 h-12 rounded-full bg-[#054054] text-white shrink-0 inline-flex items-center justify-center shadow-sm">
                  <app-icon name="check" [size]="22"></app-icon>
                </span>
                <div>
                  <span class="type-eyebrow text-[#8A5A1E] block mb-0.5">
                    Reserva &amp; Consulta Registrada
                    @if (reservaId()) { · #{{ reservaId() }} }
                  </span>
                  <h2 class="font-serif text-2xl sm:text-3xl text-[#054054]">Confirmar e garantir estadia</h2>
                  <p class="text-xs sm:text-sm text-[#536B73] mt-0.5">
                    {{ serverMessage() || ('Registramos sua solicitação para ' + (selectedAccommodation()?.name || 'a acomodação selecionada') + '.') }}
                  </p>
                </div>
              </div>
              <span class="inline-flex items-center gap-2 self-start sm:self-auto px-3.5 py-1.5 rounded-full bg-[#FAF3E6] border border-[#E5C98B] text-[#8A5A1E] text-xs font-semibold">
                <span class="w-2 h-2 rounded-full bg-[#DDA554]"></span>
                Pré-reserva ativa por 30 min
              </span>
            </div>

            <!-- Grid 2 colunas estilo Airbnb: Esquerda (viagem + pagamento + ações) / Direita (card do quarto + resumo de valores) -->
            <div class="grid grid-cols-1 lg:grid-cols-12 gap-8 lg:gap-10 items-start">
              <!-- Coluna Esquerda (7 cols) -->
              <div class="lg:col-span-7 space-y-6">
                <!-- Sua viagem -->
                <div class="bg-white border border-[#DCE6EA] rounded-2xl p-5 sm:p-6 shadow-sm">
                  <h3 class="font-serif text-xl text-[#054054] mb-4">Sua viagem</h3>
                  <div class="grid grid-cols-1 sm:grid-cols-3 gap-4 text-sm">
                    <div class="p-3.5 rounded-xl bg-[#F8FAFB] border border-[#EEF3F5]">
                      <span class="block text-[11px] font-semibold uppercase tracking-wider text-[#536B73]">Datas</span>
                      <strong class="block text-[#054054] font-semibold mt-0.5">
                        {{ formatDateBr(checkIn()) }} → {{ formatDateBr(checkOut()) }}
                      </strong>
                      <span class="block text-xs text-[#536B73] mt-0.5">
                        {{ calculatedNights() }} {{ calculatedNights() === 1 ? 'diária' : 'diárias' }}
                      </span>
                    </div>
                    <div class="p-3.5 rounded-xl bg-[#F8FAFB] border border-[#EEF3F5]">
                      <span class="block text-[11px] font-semibold uppercase tracking-wider text-[#536B73]">Hóspedes</span>
                      <strong class="block text-[#054054] font-semibold mt-0.5">
                        {{ resumoQuemDetalhado() }}
                      </strong>
                      <span class="block text-xs text-[#536B73] mt-0.5">Titular: {{ guestName() }}</span>
                    </div>
                    <div class="p-3.5 rounded-xl bg-[#F8FAFB] border border-[#EEF3F5]">
                      <span class="block text-[11px] font-semibold uppercase tracking-wider text-[#536B73]">Contato</span>
                      <strong class="block text-[#054054] font-semibold truncate mt-0.5">{{ guestEmail() }}</strong>
                      <span class="block text-xs text-[#536B73] mt-0.5">+{{ guestPhoneDdi() }} {{ guestPhone() }}</span>
                    </div>
                  </div>
                </div>

                @if (reservaToken(); as tok) {
                  @if (paymentService.online() === true) {
                  <!-- Escolha como pagar (padrão Airbnb) -->
                  <div class="bg-white border border-[#DCE6EA] rounded-2xl p-5 sm:p-6 shadow-sm">
                    <div class="mb-4">
                      <span class="type-eyebrow text-[#8A5A1E] block mb-1">Pagamento Online Seguro</span>
                      <h3 class="font-serif text-xl text-[#054054]">Escolha como você prefere pagar</h3>
                      <p class="text-xs text-[#536B73] mt-1">
                        Pague agora com <strong>Pix ou Cartão de Crédito</strong> e confirme sua reserva imediatamente.
                      </p>
                    </div>

                    @if (estimatedTotal() > 0) {
                      <div class="space-y-3 mb-5" role="radiogroup" aria-label="Modalidade de pagamento">
                        <!-- Opção 1: Pagamento integral -->
                        <label
                          class="flex items-start justify-between gap-4 p-4 rounded-xl border transition-all cursor-pointer"
                          [class]="tipoPagamento() === 'integral'
                            ? 'border-2 border-[#054054] bg-[#F4F8FA] shadow-sm'
                            : 'border-[#DCE6EA] bg-white hover:border-[#054054]/50'"
                        >
                          <div class="flex items-start gap-3">
                            <input
                              type="radio"
                              name="tipoPagamento"
                              value="integral"
                              [checked]="tipoPagamento() === 'integral'"
                              (change)="escolherTipoPagamento('integral')"
                              class="mt-1 accent-[#054054]"
                            />
                            <div>
                              <span class="block text-sm font-semibold text-[#054054]">Pagar o valor total agora</span>
                              <span class="block text-xs text-[#536B73] mt-0.5">
                                Quite o valor integral da estadia agora e faça o check-in sem pendências.
                              </span>
                            </div>
                          </div>
                          <strong class="text-sm sm:text-base font-semibold text-[#054054] shrink-0 tabular-nums">
                            {{ paymentService.formatCentavos(estimatedTotal()) }}
                          </strong>
                        </label>

                        <!-- Opção 2: Sinal de 30% -->
                        <label
                          class="flex items-start justify-between gap-4 p-4 rounded-xl border transition-all cursor-pointer"
                          [class]="tipoPagamento() === 'sinal'
                            ? 'border-2 border-[#054054] bg-[#F4F8FA] shadow-sm'
                            : 'border-[#DCE6EA] bg-white hover:border-[#054054]/50'"
                        >
                          <div class="flex items-start gap-3">
                            <input
                              type="radio"
                              name="tipoPagamento"
                              value="sinal"
                              [checked]="tipoPagamento() === 'sinal'"
                              (change)="escolherTipoPagamento('sinal')"
                              class="mt-1 accent-[#054054]"
                            />
                            <div>
                              <span class="block text-sm font-semibold text-[#054054]">
                                Pagar parte agora e o restante no check-in (Sinal 30%)
                              </span>
                              <span class="block text-xs text-[#536B73] mt-0.5">
                                Pague {{ paymentService.formatCentavos(estimatedTotal() * 0.3) }} hoje para garantir o quarto e
                                {{ paymentService.formatCentavos(estimatedTotal() * 0.7) }} na recepção.
                              </span>
                            </div>
                          </div>
                          <strong class="text-sm sm:text-base font-semibold text-[#054054] shrink-0 tabular-nums">
                            {{ paymentService.formatCentavos(estimatedTotal() * 0.3) }}
                          </strong>
                        </label>
                      </div>
                    }

                    @if (paymentError()) {
                      <div class="p-3 rounded-xl bg-red-50 border border-red-200 text-red-700 text-xs mb-4" role="alert">
                        {{ paymentError() }}
                      </div>
                    }

                    <button
                      type="button"
                      (click)="pagarAgora()"
                      [disabled]="isPaying()"
                      class="btn-primary w-full py-3.5 text-sm sm:text-base font-semibold rounded-xl cursor-pointer shadow-sm"
                    >
                      @if (isPaying()) {
                        <span>Redirecionando ao ambiente seguro Stripe…</span>
                      } @else if (estimatedTotal() > 0) {
                        <span>
                          Confirmar e pagar
                          {{ paymentService.formatCentavos(tipoPagamento() === 'sinal' ? estimatedTotal() * 0.3 : estimatedTotal()) }}
                          — Cartão ou Pix
                        </span>
                      } @else {
                        <span>Pagar agora — Cartão ou Pix</span>
                      }
                    </button>

                    <p class="text-[11px] text-center text-[#536B73] mt-2.5">
                      Processamento criptografado via Stripe · Confirmação automática em tempo real
                    </p>
                  </div>
                  } @else {
                  <!-- Pagamento online indisponível (gateway em modo teste) — cobrança na recepção -->
                  <div class="bg-white border border-[#DCE6EA] rounded-2xl p-5 sm:p-6 shadow-sm">
                    <div class="mb-4">
                      <span class="type-eyebrow text-[#8A5A1E] block mb-1">Reserva registrada</span>
                      <h3 class="font-serif text-xl text-[#054054]">Pagamento na recepção</h3>
                      <p class="text-xs text-[#536B73] mt-1">
                        Sua pré-reserva está garantida. A recepção confirma sua reserva e você paga
                        na chegada — <strong>Pix, cartão ou dinheiro</strong>, sem cobrança antecipada.
                      </p>
                    </div>
                    <div class="flex items-center justify-between gap-4 p-4 rounded-xl bg-[#F4F8FA] border border-[#DCE6EA]">
                      <span class="text-xs text-[#536B73]">Total da estadia</span>
                      <strong class="text-sm sm:text-base font-semibold text-[#054054] tabular-nums">
                        {{ paymentService.formatCentavos(estimatedTotal()) }}
                      </strong>
                    </div>
                    <p class="text-[11px] text-center text-[#536B73] mt-2.5">
                      Dúvidas? Fale com a recepção:
                      <a [href]="'tel:' + hotelConfig.phoneHref" class="font-semibold text-[#054054] underline underline-offset-2">{{ hotelConfig.phone }}</a>
                    </p>
                  </div>
                  }

                  @if (pixDados(); as pix) {
                  <!-- Pix direto à pousada — sem taxa de gateway, confirmação manual -->
                  <div class="bg-emerald-50/50 border border-emerald-200 rounded-2xl p-5 sm:p-6 shadow-sm">
                    <div class="mb-4">
                      <span class="type-eyebrow text-emerald-700 block mb-1">Sem taxa de gateway</span>
                      <h3 class="font-serif text-xl text-[#054054]">Ou pague direto no Pix da pousada</h3>
                      <p class="text-xs text-[#536B73] mt-1">
                        O valor vai integralmente para a pousada — a recepção confirma manualmente.
                      </p>
                    </div>

                    @if (paymentService.online() !== true && estimatedTotal() > 0) {
                      <div class="flex flex-wrap gap-2 mb-4">
                        <button type="button" (click)="escolherTipoPagamento('integral')"
                          class="px-3 py-1.5 text-xs rounded-full border cursor-pointer"
                          [class]="tipoPagamento() === 'integral' ? 'border-[#054054] bg-white font-semibold' : 'border-gray-300 text-gray-600'">
                          Integral — {{ paymentService.formatCentavos(estimatedTotal()) }}
                        </button>
                        <button type="button" (click)="escolherTipoPagamento('sinal')"
                          class="px-3 py-1.5 text-xs rounded-full border cursor-pointer"
                          [class]="tipoPagamento() === 'sinal' ? 'border-[#054054] bg-white font-semibold' : 'border-gray-300 text-gray-600'">
                          Sinal de 30% — {{ paymentService.formatCentavos(estimatedTotal() * 0.3) }}
                        </button>
                      </div>
                    }

                    <div class="flex flex-col sm:flex-row items-center gap-5">
                      <img [src]="pixSrc()" alt="QR Code Pix com o valor do pagamento"
                        class="w-44 h-44 rounded-xl border border-gray-200 bg-white p-2" width="176" height="176" />
                      <div class="flex-1 space-y-2 text-center sm:text-left">
                        <p class="text-2xl font-semibold text-[#054054]">{{ paymentService.formatCentavos(pix.valor_centavos) }}</p>
                        <p class="text-xs text-[#536B73]">Beneficiário: <strong>{{ pix.beneficiario }}</strong></p>
                        <button type="button" (click)="copiarPix()"
                          class="inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-[#054054] text-white text-sm cursor-pointer">
                          {{ pixCopiado() ? '✓ Copiado!' : 'Copiar código Pix' }}
                        </button>
                      </div>
                    </div>

                    <div class="border-t border-emerald-200 pt-3 mt-4 text-xs text-[#536B73] space-y-1">
                      <p>
                        <strong>Importante:</strong> após pagar, envie o comprovante pelo WhatsApp —
                        a recepção confirma sua reserva manualmente:
                      </p>
                      <a [href]="whatsappComprovante()" target="_blank" rel="noopener"
                        class="inline-flex items-center gap-1 font-semibold text-emerald-700 underline underline-offset-2">
                        Enviar comprovante por WhatsApp
                      </a>
                    </div>
                  </div>
                  }

                  <!-- Documentos e Autoatendimento da Reserva -->
                  <div class="bg-white border border-[#DCE6EA] rounded-2xl p-5 sm:p-6 shadow-sm">
                    <h3 class="font-serif text-lg text-[#054054] mb-1">Acesso rápido da sua reserva</h3>
                    <p class="text-xs text-[#536B73] mb-4">
                      Você já pode visualizar seu voucher ou acompanhar a reserva pelo portal:
                    </p>
                    <div class="grid grid-cols-1 sm:grid-cols-2 gap-3">
                      <button
                        type="button"
                        (click)="abrirVoucher(tok)"
                        class="text-left p-3.5 rounded-xl border border-[#DCE6EA] hover:border-[#054054] hover:bg-[#F8FAFB] transition-colors flex flex-col gap-1 cursor-pointer"
                      >
                        <span class="text-xs font-semibold text-[#054054]">Voucher da Reserva</span>
                        <span class="text-[11px] text-[#536B73]">Visualizar ou imprimir comprovante</span>
                      </button>
                      <button
                        type="button"
                        (click)="abrirPortal(tok)"
                        class="text-left p-3.5 rounded-xl border border-[#DCE6EA] hover:border-[#054054] hover:bg-[#F8FAFB] transition-colors flex flex-col gap-1 cursor-pointer"
                      >
                        <span class="text-xs font-semibold text-[#054054]">Portal do Hóspede</span>
                        <span class="text-[11px] text-[#536B73]">Acompanhar status e serviços</span>
                      </button>
                    </div>
                  </div>
                }

                <div class="flex flex-wrap items-center gap-3 pt-1">
                  <a routerLink="/" class="btn-secondary px-5 py-2.5 text-xs sm:text-sm rounded-xl">
                    Voltar ao Início
                  </a>
                  <a [href]="'tel:' + hotelConfig.phoneHref" class="px-5 py-2.5 text-xs sm:text-sm font-semibold text-[#054054] border border-[#DCE6EA] rounded-xl hover:bg-[#F8FAFB]">
                    Ligar para a recepção: {{ hotelConfig.phone }}
                  </a>
                </div>
              </div>

              <!-- Coluna Direita (5 cols, sticky): Card da Acomodação + Resumo de Preço estilo Airbnb -->
              <aside class="lg:col-span-5 lg:sticky lg:top-28 bg-white border border-[#DCE6EA] rounded-2xl p-5 sm:p-6 shadow-sm">
                @if (selectedAccommodation(); as acc) {
                  <div class="flex items-center gap-4 pb-5 border-b border-[#DCE6EA]">
                    <img
                      [src]="acc.coverImage"
                      [alt]="acc.name"
                      class="w-24 h-20 rounded-xl object-cover shrink-0 bg-[#032B38]"
                    />
                    <div class="min-w-0">
                      <span class="text-[11px] font-semibold uppercase tracking-wider text-[#8A5A1E] block">
                        {{ hotelConfig.businessName }}
                      </span>
                      <h3 class="font-serif text-xl text-[#054054] truncate">{{ acc.name }}</h3>
                      <p class="text-xs text-[#536B73] truncate mt-0.5">
                        {{ acc.view }} · Até {{ acc.guests }} hóspedes
                      </p>
                    </div>
                  </div>
                }

                <div class="py-5 border-b border-[#DCE6EA] space-y-2.5 text-sm">
                  <h4 class="font-serif text-lg text-[#054054] mb-2">Detalhamento do preço</h4>
                  @if (estimatedTotal() > 0) {
                    <div class="flex items-center justify-between text-[#536B73]">
                      <span>
                        {{ calculatedNights() }} {{ calculatedNights() === 1 ? 'diária' : 'diárias' }}
                        × {{ paymentService.formatCentavos(estimatedTotal() / (calculatedNights() || 1)) }}
                      </span>
                      <span class="text-[#054054] font-medium tabular-nums">
                        {{ paymentService.formatCentavos(estimatedTotal()) }}
                      </span>
                    </div>
                    @if (descontoCorporativo(); as desc) {
                      <div class="flex items-center justify-between text-[#1a6f4a] text-xs">
                        <span>Desconto corporativo ({{ desc }}%)</span>
                        <span>Aplicado</span>
                      </div>
                    }
                    <div class="pt-3 border-t border-[#EEF3F5] flex items-center justify-between font-semibold text-base text-[#054054]">
                      <span>Total da estadia (BRL)</span>
                      <span class="tabular-nums">{{ paymentService.formatCentavos(estimatedTotal()) }}</span>
                    </div>

                    @if (tipoPagamento() === 'sinal') {
                      <div class="mt-3 p-3 rounded-xl bg-[#F4F8FA] border border-[#DCE6EA] space-y-1 text-xs">
                        <div class="flex items-center justify-between font-semibold text-[#054054]">
                          <span>Pagar agora (Sinal 30%)</span>
                          <span class="tabular-nums">{{ paymentService.formatCentavos(estimatedTotal() * 0.3) }}</span>
                        </div>
                        <div class="flex items-center justify-between text-[#536B73]">
                          <span>Restante no check-in (70%)</span>
                          <span class="tabular-nums">{{ paymentService.formatCentavos(estimatedTotal() * 0.7) }}</span>
                        </div>
                      </div>
                    }
                  } @else {
                    <p class="text-xs text-[#536B73]">
                      Tarifa sob confirmação direta com a recepção.
                    </p>
                  }
                </div>

                <div class="pt-4 text-xs text-[#536B73] space-y-1.5 leading-relaxed">
                  <p class="font-semibold text-[#054054]">Informações importantes</p>
                  <p>• Check-in a partir das 14h · Check-out até as 12h.</p>
                  <p>• Café da manhã e Wi-Fi cortesia inclusos na diária.</p>
                </div>
              </aside>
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

  // ---- detalhe do quarto (MatBottomSheet centralizado em todas as telas) ----
  private readonly sheet = inject(MatBottomSheet);
  private readonly guestService = inject(GuestService);

  public readonly codigoCorporativo = signal<string>('');
  public readonly descontoCorporativo = signal<number | null>(null);
  public readonly codigoInvalido = signal<boolean>(false);
  private codigoTimer: ReturnType<typeof setTimeout> | null = null;

  public readonly guestName = signal<string>('');
  public readonly guestCpf = signal<string>('');
  public readonly guestBirthDate = signal<string>('');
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
  public readonly etapas: { n: 1 | 2 | 3; rotulo: string }[] = [
    { n: 1, rotulo: 'Período' },
    { n: 2, rotulo: 'Acomodação' },
    { n: 3, rotulo: 'Seus dados' },
  ];
  public readonly serverMessage = signal<string>('');
  public readonly errorMessage = signal<string>('');

  // Pagamento online — token opaco da reserva criada + escolha do tipo.
  public readonly reservaId = signal<number | null>(null);
  public readonly reservaToken = signal<string | null>(null);
  public readonly tipoPagamento = signal<TipoPagamento>('integral');
  /** Pix direto à pousada — null = chave não configurada (bloco some). */
  public readonly pixDados = signal<PixDireto | null>(null);
  public readonly pixCopiado = signal<boolean>(false);
  public readonly pixSrc = computed(() => {
    const svg = this.pixDados()?.qr_svg;
    return svg ? `data:image/svg+xml;utf8,${encodeURIComponent(svg)}` : '';
  });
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

    // Mantém `guests` (total de pessoas na reserva) sincronizado quando o
    // usuário altera Adultos/Crianças/Bebês/Pets em `app-guest-selector`.
    effect(() => {
      const g = this.searchState.guests();
      const totalPessoas = Math.max(1, g.adults + g.children);
      if (this.guests() !== totalPessoas) {
        this.guests.set(totalPessoas);
      }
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

  /** Menor diária livre nas datas (centavos/noite) — "a partir de" do passo 1. */
  public readonly diariaMin = computed(() => {
    const n = this.calculatedNights();
    if (n <= 0) return null;
    const totais = Object.values(this.dispPrecos());
    if (!totais.length) return null;
    return Math.round(Math.min(...totais) / n);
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

  /** Abre o detalhe do quarto no MatBottomSheet — clique no card.
   *  Centralizado no meio da tela (max 820px no desktop), scroll interno. */
  public abrirQuarto(acc: Accommodation): void {
    const data: QuartoSheetData = {
      acc,
      total: this.accTotal(acc),
      disponivel: this.accDisponivel(acc),
      selecionado: this.selectedSuiteSlug() === acc.slug,
    };
    this.motion.pausarLenis();
    this.sheet
      .open(QuartoSheetComponent, {
        data,
        panelClass: 'qt-sheet-pane',
        scrollStrategy: new NoopScrollStrategy(),
        autoFocus: false,
        restoreFocus: false,
        disableClose: false,
        ariaLabel: `Fotos e detalhes de ${acc.name}`,
      })
      .afterDismissed()
      .subscribe((r) => {
        this.motion.retomarLenis();
        if (r === 'escolher') {
          this.selectedSuiteSlug.set(acc.slug);
          this.avancar();
        }
      });
  }

  /** Abre Política de Privacidade ou Termos de Reserva em sheet/modal
   *  para o hóspede ler sem sair do formulário de reserva. */
  public abrirLegal(tipo: TipoLegal, ev: Event): void {
    ev.preventDefault();
    ev.stopPropagation();
    this.motion.pausarLenis();
    this.sheet
      .open(LegalSheetComponent, {
        data: tipo,
        panelClass: 'qt-sheet-pane',
        scrollStrategy: new NoopScrollStrategy(),
        autoFocus: false,
        restoreFocus: false,
        disableClose: false,
        ariaLabel: tipo === 'privacidade' ? 'Política de Privacidade' : 'Termos de Reserva',
      })
      .afterDismissed()
      .subscribe(() => this.motion.retomarLenis());
  }

  public abrirVoucher(token: string): void {
    void this.guestService.abrirVoucherSheet(this.sheet, token);
  }

  public abrirPortal(token: string): void {
    void this.guestService.abrirPortalSheet(this.sheet, token);
  }

  /** Aplica máscara 000.000.000-00 enquanto o usuário digita o CPF. */
  public onCpfChange(valor: string): void {
    const digitos = (valor ?? '').replace(/\D/g, '').slice(0, 11);
    let fmt = digitos;
    if (digitos.length > 9) {
      fmt = `${digitos.slice(0, 3)}.${digitos.slice(3, 6)}.${digitos.slice(6, 9)}-${digitos.slice(9, 11)}`;
    } else if (digitos.length > 6) {
      fmt = `${digitos.slice(0, 3)}.${digitos.slice(3, 6)}.${digitos.slice(6)}`;
    } else if (digitos.length > 3) {
      fmt = `${digitos.slice(0, 3)}.${digitos.slice(3)}`;
    }
    this.guestCpf.set(fmt);
  }

  public brl(centavos: number): string {
    return (centavos / 100).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });
  }

  /** Taxa early/late — vem em R$ da API (não em centavos). */
  public fmtTaxa(reais: number): string {
    return reais.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });
  }

  public limparDatas(): void {
    this.checkIn.set('');
    this.checkOut.set('');
    this.searchState.checkIn.set('');
    this.searchState.checkOut.set('');
    this.searchState.tolerance.set(0);
    this.searchState.months.set([]);
    this.searchState.stayPreset.set('weekend');
  }

  public limparHospedes(): void {
    this.searchState.guests.set({ adults: 2, children: 0, infants: 0, pets: 0 });
    this.guests.set(2);
  }

  public readonly resumoQuemDetalhado = computed(() => {
    const g = this.searchState.guests();
    const pessoas = g.adults + g.children;
    const partes: string[] = [];
    if (pessoas > 0) partes.push(`${pessoas} ${pessoas === 1 ? 'hóspede' : 'hóspedes'}`);
    if (g.infants > 0) partes.push(`${g.infants} ${g.infants === 1 ? 'bebê' : 'bebês'}`);
    if (g.pets > 0) partes.push(`${g.pets} ${g.pets === 1 ? 'animal' : 'animais'}`);
    return partes.length ? partes.join(' · ') : 'Selecione os hóspedes';
  });

  public readonly passo1Pronto = computed(() => {
    const g = this.searchState.guests();
    if (g.adults + g.children <= 0) return false;
    if (this.searchState.mode() === 'dates') return this.datesValid();
    return this.searchState.months().length > 0;
  });

  /** Navegação direta na pílula do topo (estilo Airbnb) — clicar em Período
   *  ou Acomodação leva direto para editar a etapa sem precisar de Voltar. */
  public irParaEtapa(destino: 1 | 2 | 3): void {
    if (destino > 1 && !this.datesValid()) return;
    if (this.etapa() === destino) return;
    this.etapa.set(destino);
    this.rolarAoFluxo();
  }

  /** Subtítulo vivo de cada etapa na pílula do topo. */
  public resumoEtapa(n: 1 | 2 | 3): string {
    if (n === 1) {
      if (!this.datesValid()) return 'Escolha as datas';
      return `${this.formatDateBr(this.checkIn()).slice(0, 5)} → ${this.formatDateBr(this.checkOut()).slice(0, 5)} · ${this.resumoQuemDetalhado()}`;
    }
    if (n === 2) {
      return this.selectedAccommodation()?.name ?? 'Escolha o quarto';
    }
    return this.guestName().trim() || 'Confirmar reserva';
  }

  /** Avança no wizard — no modo Flexível resolve primeiro uma janela disponível. */
  public async avancar(): Promise<void> {
    const e = this.etapa();
    if (e === 1) {
      if (this.searchState.mode() === 'flexible') {
        await this.aplicarBusca();
      }
      if (!this.datesValid()) return;
    }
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
    if (!this.guestName() || !this.guestEmail() || !this.guestPhone() || !this.guestCpf() || !this.guestBirthDate()) {
      this.errorMessage.set('Preencha nome completo, CPF, data de nascimento, e-mail e telefone.');
      return;
    }
    const cpfDigitos = this.guestCpf().replace(/\D/g, '');
    if (cpfDigitos.length !== 11) {
      this.errorMessage.set('Informe um CPF válido com 11 dígitos.');
      return;
    }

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
      guestCpf: cpfDigitos,
      guestBirthDate: this.guestBirthDate(),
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
      this.reservaId.set(resp.idreserva ?? null);
      this.reservaToken.set(resp.token ?? null);
      void this.carregarPix();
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
  /** Recarrega o copia-e-cola/QR do Pix direto para o tipo escolhido —
   *  o valor é calculado no servidor pela mesma regra do checkout online. */
  public async carregarPix(): Promise<void> {
    const token = this.reservaToken();
    if (!token) return;
    this.pixDados.set(await this.paymentService.pixDireto(token, this.tipoPagamento()));
  }

  /** Troca a modalidade e re-gera o Pix com o novo valor. */
  public escolherTipoPagamento(t: TipoPagamento): void {
    if (this.tipoPagamento() === t) return;
    this.tipoPagamento.set(t);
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
    const nome = this.guestName().trim();
    const msg = nome
      ? `Olá, sou ${nome}! Acabei de concluir o pagamento da minha reserva e vou enviar o comprovante.`
      : 'Olá! Acabei de concluir o pagamento da minha reserva e vou enviar o comprovante.';
    return `https://wa.me/${HOTEL_CONFIG.whatsapp}?text=${encodeURIComponent(msg)}`;
  }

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
