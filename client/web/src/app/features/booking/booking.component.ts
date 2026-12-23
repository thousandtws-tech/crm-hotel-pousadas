import { IdentidadeVisualService } from '../../core/services/identidade-visual.service';
import { Component, afterNextRender, ElementRef, inject, DestroyRef, OnInit, signal, computed, effect } from '@angular/core';
import { ActivatedRoute, RouterLink } from '@angular/router';
import { FormsModule } from '@angular/forms';
import { NgTemplateOutlet } from '@angular/common';
import { BookingService, BookingResult } from '../../core/services/booking.service';
import { PaymentService, PixDireto } from '../../core/services/payment.service';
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
import { compareDates, diffDays, formatDate, parseDate } from '../../core/services/search-periods';
import type { SearchAcomodacao } from '../../core/models/search.models';
import type { PagamentoReserva } from '../../core/models/booking-request.model';
import { centavos } from '../../core/utils/preco-reserva';
import { catalogoReserva, FILTROS_QUARTOS_INICIAIS, resultadosReserva, type FiltrosQuartos } from './booking-catalog';

@Component({
  selector: 'app-booking',
  imports: [
    RouterLink,
    FormsModule,
    NgTemplateOutlet,
    IconComponent,
    DateRangePickerComponent,
    DateToleranceSelectorComponent,
    FlexibleStayPickerComponent,
    GuestSelectorComponent,
    CardSlideshowComponent,
  ],
  styles: [`
    .booking-workflow-grid { --booking-header-offset: 4.5rem; scroll-margin-top: var(--booking-header-offset); }
    .booking-search-strip {
      position: sticky; top: var(--booking-header-offset); z-index: 20;
      display: grid; gap: .375rem; margin-bottom: 1rem; padding: .5rem;
      border: 1px solid #dce6ea; border-radius: 1rem; background: #f6f9fa;
      box-shadow: 0 3px 10px #19343f12;
    }
    .booking-search-line { display: flex; align-items: center; justify-content: space-between; gap: .5rem; padding: 0 .375rem; min-height: 2rem; }
    .booking-mobile-summary summary { list-style: none; }
    .booking-mobile-summary summary::-webkit-details-marker { display: none; }
    .booking-mobile-summary-body { max-height: min(30dvh, 14rem); overflow: auto; overscroll-behavior: contain; }
    .booking-disclosure { display: inline-block; }
    .booking-mobile-summary[open] .booking-disclosure { transform: rotate(180deg); }
    @media (min-width: 640px) { .booking-workflow-grid { --booking-header-offset: 5rem; } }
    @media (min-width: 1024px) {
      .booking-workflow-grid { --booking-header-offset: 5.5rem; }
      .booking-search-strip { grid-template-columns: minmax(0, 1fr) minmax(0, 2fr); align-items: center; }
      .booking-desktop-summary {
        position: sticky; top: calc(var(--booking-header-offset) + 6rem);
        max-height: calc(100dvh - var(--booking-header-offset) - 7rem);
        overflow: auto;
      }
    }
  `],
  template: `
    <header class="booking-page-header relative pt-28 pb-12 sm:pt-32 sm:pb-14 lg:pt-36 lg:pb-16 bg-[var(--color-ocean-dark)] text-white overflow-hidden">
      <div class="absolute inset-0 z-0">
        <img
          src="https://images.unsplash.com/photo-1566665797739-1674de7a421a?auto=format&fit=crop&w=2200&q=85"
          alt="Consultar disponibilidade na Pousada Espírito do Mar em Cabo Frio"
          class="w-full h-full object-cover object-center filter brightness-[0.5]"
        />
        <div class="absolute inset-0 bg-gradient-to-t from-[var(--color-ocean-dark)] via-[var(--color-ocean-dark)]/50 to-transparent"></div>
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
          <div class="booking-workflow-grid">
            <div class="booking-search-strip">
              <div class="booking-search-line">
                <div class="min-w-0">
                  <span class="block text-xs font-semibold text-[var(--color-ocean-deep)] truncate">{{ buscaCompacta() }}</span>
                  <span class="hidden sm:block text-xs text-[#536B73] truncate">{{ resumoQuemDetalhado() }}</span>
                </div>
                <button type="button" [hidden]="etapa() === 1" class="shrink-0 px-2 py-2 text-xs font-semibold text-[var(--color-ocean-deep)] underline underline-offset-4" (click)="irParaEtapa(1)">Alterar busca</button>
              </div>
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
                            ? 'bg-[var(--color-ocean-deep)] text-white shadow-sm cursor-pointer'
                            : s.n > 1 && !datesValid()
                              ? 'text-[#536B73]/50 cursor-not-allowed'
                              : 'text-[var(--color-ocean-deep)] hover:bg-[#F5F8F9] cursor-pointer')"
                      >
                        <span
                          [class]="'w-7 h-7 rounded-full shrink-0 inline-flex items-center justify-center text-xs font-semibold leading-none transition-colors ' +
                            (etapa() === s.n
                              ? 'bg-white text-[var(--color-ocean-deep)]'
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
                              (etapa() === s.n ? 'text-white' : 'text-[var(--color-ocean-deep)]')"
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
              <details class="booking-mobile-summary lg:hidden rounded-xl border border-[#DCE6EA] bg-white">
                <summary class="flex items-center justify-between gap-2 px-3 py-2 cursor-pointer">
                  <span class="text-sm font-semibold">Resumo <span class="booking-disclosure" aria-hidden="true">⌄</span></span>
                  <span class="text-xs font-semibold tabular-nums text-right">{{ rotuloTotalResumo() }}</span>
                </summary>
                <div class="booking-mobile-summary-body border-t border-[#DCE6EA] p-3">
                  <ng-container [ngTemplateOutlet]="resumoConteudo" />
                </div>
              </details>
            </div>
            <div class="grid grid-cols-1 lg:grid-cols-12 gap-6 xl:gap-8 items-start">
              <div class="min-w-0 flex flex-col gap-6 lg:col-span-8">
              @if (etapa() === 1) {
              <!-- Step 1: Quando (Datas ou Flexível) + Quem (Adultos, Crianças, Bebês, Pets) abertos direto -->
              <div class="bg-white p-5 sm:p-7 border border-[#DCE6EA] shadow-sm rounded-2xl">
                <div class="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 mb-6 pb-4 border-b border-[#EEF3F5]">
                  <div>
                    <span class="type-eyebrow text-[#8A5A1E] block mb-1">01 · Período e Hóspedes</span>
                    <h2 class="font-serif text-2xl text-[var(--color-ocean-deep)]">Datas da viagem e quem vai com você</h2>
                  </div>

                  <!-- Toggle Datas / Flexível (Um fim de semana · Uma semana · Um mês) -->
                  <div class="inline-flex self-start sm:self-auto bg-[#EEF3F5] rounded-xl p-1" role="tablist" aria-label="Modo de datas">
                    <button
                      type="button"
                      role="tab"
                      [attr.aria-selected]="searchState.mode() === 'dates'"
                      class="px-5 py-2 rounded-lg text-xs sm:text-sm font-semibold transition-colors cursor-pointer"
                      [class]="searchState.mode() === 'dates' ? 'bg-white text-[var(--color-ocean-deep)] shadow-sm' : 'text-[#536B73] hover:text-[var(--color-ocean-deep)]'"
                      (click)="searchState.mode.set('dates')"
                    >Datas</button>
                    <button
                      type="button"
                      role="tab"
                      [attr.aria-selected]="searchState.mode() === 'flexible'"
                      class="px-5 py-2 rounded-lg text-xs sm:text-sm font-semibold transition-colors cursor-pointer"
                      [class]="searchState.mode() === 'flexible' ? 'bg-white text-[var(--color-ocean-deep)] shadow-sm' : 'text-[#536B73] hover:text-[var(--color-ocean-deep)]'"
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
                        <span class="block text-sm sm:text-base font-semibold text-[var(--color-ocean-deep)] mt-0.5">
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
                          class="text-xs font-medium text-[#536B73] underline underline-offset-2 hover:text-[var(--color-ocean-deep)] cursor-pointer"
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
                        [hospedes]="searchState.guests()"
                        [acomodacaoSlug]="searchState.acomodacaoSlug()"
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
                        <span class="block text-sm sm:text-base font-semibold text-[var(--color-ocean-deep)] mt-0.5">
                          {{ resumoQuemDetalhado() }}
                        </span>
                      </div>
                      <button
                        type="button"
                        class="text-xs font-medium text-[#536B73] underline underline-offset-2 hover:text-[var(--color-ocean-deep)] cursor-pointer"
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
                    @if (precosCarregando()) {
                      <span role="status">Consultando diárias…</span>
                    } @else if (menorTotal() !== null) {
                      <span>Total da estadia a partir de </span><strong>{{ brl(menorTotal()!) }}</strong>
                    } @else if (precosErro()) {
                      <span>Não foi possível consultar as tarifas.</span>
                    } @else {
                      <span>Selecione as datas para consultar as tarifas.</span>
                    }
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
                  <h2 class="font-serif text-2xl text-[var(--color-ocean-deep)] mb-1">Escolha a acomodação</h2>
                  <p class="type-caption text-[#536B73]">Compare o total para o período e escolha um quarto disponível.</p>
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

                @if (precosCarregando()) {
                  <p class="type-caption mb-3" role="status">Consultando diárias…</p>
                } @else if (precosErro()) {
                  <p class="type-caption mb-3" role="alert">A disponibilidade não pôde ser confirmada.
                    <button type="button" class="underline font-semibold" (click)="atualizarDisponibilidade()">Tentar novamente</button>
                  </p>
                }
                @if (!accommodationService.loading() && disponibilidadePronta() && catalogoQuartos().items.length) {
                  <div class="mb-6 rounded-xl border border-[#DCE6EA] bg-[#F7FAFA] p-4">
                    <fieldset class="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-3">
                      <legend class="mb-3 text-sm font-semibold text-[var(--color-ocean-deep)]">Filtre as acomodações</legend>
                      <label class="flex min-w-0 flex-col gap-1 text-xs font-semibold text-[#425C65]">
                        Categoria
                        <select class="w-full rounded-lg border border-[#ACBDC3] bg-white px-3 py-2.5 text-sm" [ngModel]="filtrosQuartos().categoria" (ngModelChange)="alterarFiltroQuarto('categoria', $event)">
                          <option value="">Todas as categorias</option>
                          @for (categoria of catalogoQuartos().categorias; track categoria.chave) {
                            <option [value]="categoria.chave">{{ categoria.nome }}</option>
                          }
                        </select>
                      </label>
                      <label class="flex min-w-0 flex-col gap-1 text-xs font-semibold text-[#425C65]">
                        Total máximo da estadia (R$)
                        <input class="w-full rounded-lg border border-[#ACBDC3] bg-white px-3 py-2.5 text-sm" type="number" min="0" step="0.01" inputmode="decimal" placeholder="Sem limite"
                          [ngModel]="filtrosQuartos().maximoReais" (ngModelChange)="alterarFiltroQuarto('maximoReais', $event)" />
                      </label>
                      <label class="flex min-w-0 flex-col gap-1 text-xs font-semibold text-[#425C65]">
                        Capacidade mínima
                        <select class="w-full rounded-lg border border-[#ACBDC3] bg-white px-3 py-2.5 text-sm" [ngModel]="filtrosQuartos().capacidade" (ngModelChange)="alterarFiltroQuarto('capacidade', $event)">
                          <option [ngValue]="0">Qualquer capacidade</option>
                          @for (capacidade of catalogoQuartos().capacidades; track capacidade) {
                            <option [ngValue]="capacidade">{{ capacidade }} hóspedes</option>
                          }
                        </select>
                      </label>
                      @if (catalogoQuartos().comodidades.length) {
                        <label class="flex min-w-0 flex-col gap-1 text-xs font-semibold text-[#425C65]">
                          Comodidade
                          <select class="w-full rounded-lg border border-[#ACBDC3] bg-white px-3 py-2.5 text-sm" [ngModel]="filtrosQuartos().comodidade" (ngModelChange)="alterarFiltroQuarto('comodidade', $event)">
                            <option value="">Todas as comodidades</option>
                            @for (comodidade of catalogoQuartos().comodidades; track comodidade.chave) {
                              <option [value]="comodidade.chave">{{ comodidade.nome }}</option>
                            }
                          </select>
                        </label>
                      }
                      <label class="flex min-w-0 flex-col gap-1 text-xs font-semibold text-[#425C65]">
                        Ordenar categorias por
                        <select class="w-full rounded-lg border border-[#ACBDC3] bg-white px-3 py-2.5 text-sm" [ngModel]="filtrosQuartos().ordem" (ngModelChange)="alterarFiltroQuarto('ordem', $event)">
                          <option value="preco">Menor total da estadia</option>
                          <option value="categoria">Categoria (A–Z)</option>
                          <option value="capacidade">Maior capacidade</option>
                          <option value="comodidades">Mais comodidades</option>
                        </select>
                      </label>
                      @if (filtrosQuartosAtivos()) {
                        <button type="button" class="self-end justify-self-start px-2 py-2.5 text-sm font-semibold underline" (click)="limparFiltrosQuartos()">Limpar filtros</button>
                      }
                    </fieldset>
                  </div>

                  <p aria-live="polite" class="mb-3 text-sm font-semibold text-[var(--color-ocean-deep)]">
                    @if (resultadoQuartos().total === 1) { 1 quarto disponível para esta busca }
                    @else if (resultadoQuartos().total > 1) { {{ resultadoQuartos().total }} quartos disponíveis para esta busca }
                    @else if (filtrosQuartosAtivos()) { Nenhum quarto disponível com estes filtros. Tente ajustar ou limpar os filtros. }
                    @else { Nenhum quarto disponível para estas datas e hóspedes. Volte para alterar a busca. }
                  </p>
                  <ng-container [ngTemplateOutlet]="gruposQuartos" [ngTemplateOutletContext]="{ $implicit: resultadoQuartos().disponiveis }" />
                  @if (resultadoQuartos().indisponiveis.length) {
                    <details class="mt-6 rounded-xl border border-[#DCE6EA] px-4 py-3">
                      <summary class="cursor-pointer py-1 text-sm font-semibold text-[#425C65]">Ver quartos indisponíveis nesta busca</summary>
                      <div class="pt-3">
                        <ng-container [ngTemplateOutlet]="gruposQuartos" [ngTemplateOutletContext]="{ $implicit: resultadoQuartos().indisponiveis }" />
                      </div>
                    </details>
                  }
                } @else if (!accommodationService.loading() && disponibilidadePronta() && accommodationService.accommodations().length) {
                  <p class="text-sm text-[#536B73]" role="alert">Não foi possível confirmar o catálogo de acomodações. Recarregue a página ou fale com a recepção.</p>
                }

                <ng-template #gruposQuartos let-grupos>
                  @for (grupo of grupos; track grupo.categoria.chave) {
                    <section class="mb-6 last:mb-0" [attr.aria-label]="grupo.categoria.nome">
                      <div class="mb-2 flex flex-wrap items-baseline gap-x-2">
                        <h3 class="font-serif text-lg font-semibold text-[var(--color-ocean-deep)]">{{ grupo.categoria.nome }}</h3>
                        @if (grupo.itens[0]?.total !== null && grupo.itens.length) {
                          <span class="text-xs text-[#536B73]">{{ grupo.itens.length === 1 ? '1 quarto disponível' : grupo.itens.length + ' quartos disponíveis' }}</span>
                        }
                      </div>
                      <div class="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
                        @for (item of grupo.itens; track item.acc.id) {
                          @let acc = item.acc;
                          <button type="button"
                            [attr.aria-label]="'Ver fotos e detalhes de ' + rotuloUnidade(acc)"
                            (click)="abrirQuarto(acc)"
                            class="qt-card group flex min-w-0 w-full cursor-pointer flex-col overflow-hidden rounded-xl border border-[#DCE6EA] text-left transition-shadow hover:shadow-md focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--color-ocean-deep)]"
                            [class.border-current]="selectedSuiteSlug() === acc.slug">
                            <span class="relative block aspect-[8/5] w-full overflow-hidden bg-[#EEF3F5]">
                              <app-card-slideshow [images]="acc.images" [alt]="acc.midiaIlustrativa !== false ? 'Imagem ilustrativa da categoria' : acc.name" class="block h-full w-full" />
                              @if (item.total === null) {
                                <span class="absolute top-2 left-2 rounded-full bg-white px-2.5 py-1 text-xs font-semibold text-[#425C65]">{{ item.cotado ? 'Cotação indisponível' : 'Indisponível nesta busca' }}</span>
                              } @else if (selectedSuiteSlug() === acc.slug) {
                                <span class="absolute top-2 right-2 flex items-center gap-1 rounded-full bg-[var(--color-ocean-deep)] px-2.5 py-1 text-xs font-semibold text-white">
                                  <app-icon name="check" [size]="11"></app-icon> Selecionado
                                </span>
                              }
                              @if (acc.midiaIlustrativa !== false) {
                                <span class="absolute bottom-2 left-2 rounded bg-white/95 px-2 py-0.5 text-[11px] font-medium text-[#425C65]">Foto ilustrativa</span>
                              }
                            </span>
                            <span class="flex w-full flex-1 flex-col gap-1 p-3">
                              <span class="font-serif text-base font-bold leading-snug text-[var(--color-ocean-deep)]">{{ rotuloUnidade(acc) }}</span>
                              <span class="type-caption text-[#536B73]">Até {{ acc.guests }} hóspedes @if (acc.view) { · {{ acc.view }} }</span>
                              @if (item.comodidades.length) {
                                <span class="flex flex-wrap gap-1 pt-1 text-[11px] text-[#425C65]">
                                  @for (c of item.comodidades.slice(0, 3); track c.chave) {
                                    <span class="rounded bg-[#EEF3F5] px-1.5 py-0.5">{{ item.total !== null && c.chave === 'cafe da manha' ? 'Café da manhã incluso' : c.nome }}</span>
                                  }
                                </span>
                              }
                              <span class="mt-auto pt-2 text-sm">
                                @if (item.total !== null) {
                                  @if (item.diaria) {
                                    <span class="block type-caption text-[#536B73]">
                                      {{ item.diaria.min === item.diaria.max ? brl(item.diaria.min) + ' por noite' : 'De ' + brl(item.diaria.min) + ' a ' + brl(item.diaria.max) + ' por noite' }}
                                    </span>
                                  }
                                  <span class="block"><strong class="font-semibold text-[var(--color-ocean-deep)]">{{ brl(item.total) }}</strong> <span class="type-caption text-[#536B73]">total da estadia</span></span>
                                  <span class="block text-xs text-[#536B73]">Inclui impostos e taxas obrigatórias</span>
                                } @else {
                                  <span class="type-caption text-[#536B73]">Total da estadia não disponível</span>
                                }
                              </span>
                            </span>
                          </button>
                        }
                      </div>
                    </section>
                  }
                </ng-template>
                <div class="sticky bottom-0 z-10 -mx-5 sm:-mx-7 -mb-5 sm:-mb-7 px-5 sm:px-7 py-4 mt-5 border-t border-[#DCE6EA] bg-white flex justify-end gap-3">
                  <button
                    type="button"
                    class="px-5 py-2.5 text-sm font-semibold text-[#536B73] border border-[#DCE6EA] hover:border-[var(--color-ocean-deep)]/50 hover:text-[var(--color-ocean-deep)] transition-colors cursor-pointer bg-white"
                    (click)="voltar()"
                  >
                    Voltar
                  </button>
                  <button
                    type="button"
                    class="btn-primary px-6 py-2.5 text-sm cursor-pointer disabled:opacity-50"
                    [disabled]="!selecaoDisponivel() || !quartoSelecionadoVisivel()"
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
                  <h2 class="font-serif text-2xl text-[var(--color-ocean-deep)] mb-2">Quase lá</h2>
                  <p class="type-caption text-[#536B73] mb-4">
                    Complete seus dados e confira as diárias no resumo antes de continuar.
                  </p>
                  <button
                    type="button"
                    class="text-xs font-semibold text-[#8A5A1E] underline underline-offset-2 hover:text-[var(--color-ocean-deep)] mb-6"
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
                        class="w-full bg-white border border-[#DCE6EA] p-3 text-sm text-[var(--color-ocean-deep)] focus:outline-none focus:border-[var(--color-ocean-deep)]"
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
                        class="w-full bg-white border border-[#DCE6EA] p-3 text-sm text-[var(--color-ocean-deep)] focus:outline-none focus:border-[var(--color-ocean-deep)]"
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
                        class="w-full bg-white border border-[#DCE6EA] p-3 text-sm text-[var(--color-ocean-deep)] focus:outline-none focus:border-[var(--color-ocean-deep)]"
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
                        class="w-full bg-white border border-[#DCE6EA] p-3 text-sm text-[var(--color-ocean-deep)] focus:outline-none focus:border-[var(--color-ocean-deep)]"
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
                        class="bg-white border border-[#DCE6EA] p-3 text-sm text-[var(--color-ocean-deep)] focus:outline-none focus:border-[var(--color-ocean-deep)] w-28 flex-shrink-0"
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
                        class="w-full bg-white border border-[#DCE6EA] p-3 text-sm text-[var(--color-ocean-deep)] focus:outline-none focus:border-[var(--color-ocean-deep)]"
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
                      class="w-full bg-white border border-[#DCE6EA] p-3 text-sm text-[var(--color-ocean-deep)] focus:outline-none focus:border-[var(--color-ocean-deep)]"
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
                      class="w-full bg-white border border-[#DCE6EA] p-3 text-sm text-[var(--color-ocean-deep)] focus:outline-none focus:border-[var(--color-ocean-deep)] resize-none"
                    ></textarea>
                  </div>

                  <fieldset class="space-y-3 border-t border-[#DCE6EA] pt-4">
                    <legend class="font-serif text-lg text-[var(--color-ocean-deep)]">Como prefere pagar?</legend>
                    @if (paymentService.infinite(); as ip) {
                      @if (ip.ativo) {
                        <label class="flex items-start gap-3 rounded-xl border border-[#DCE6EA] p-3 cursor-pointer">
                          <input type="radio" name="pagamento" value="infinitepay" [ngModel]="pagamento()" (ngModelChange)="pagamento.set($event)" />
                          <span><strong class="block text-sm">Pagar agora com {{ip.pix ? 'Pix ou ' : ''}}cartão em até 12x</strong>
                            <span class="text-xs">Você pagará a hospedagem na página segura da InfinitePay. Pague em até {{ip.minutos}} minutos ou a vaga será liberada.
                            Preservados os direitos legais, inclusive o arrependimento, a política específica do Pix antes da chegada é: mais de 15 dias, reembolso integral. De 7 a 15 dias, 50%. Menos de 7 dias ou não comparecimento, sem reembolso. Para cartão, solicite análise à recepção.</span>
                          </span>
                        </label>
                      }
                    }
                    @if (paymentService.recepcao()?.ativo === true) {
                      <label class="flex items-start gap-3 rounded-xl border border-[#DCE6EA] p-3 cursor-pointer">
                        <input type="radio" name="pagamento" value="recepcao" [ngModel]="pagamento()" (ngModelChange)="pagamento.set($event)" class="mt-1" />
                        <span><strong class="block text-sm">Pagar na recepção</strong>
                          <span class="text-xs text-[#536B73]">{{ paymentService.recepcaoGaranteReserva()
                            ? 'Sem cobrança online. Após a confirmação, pague na chegada.'
                            : 'Sem cobrança online. A vaga é temporária; fale com a recepção antes de viajar.' }}</span></span>
                      </label>
                    }
                    @if (paymentService.pixDisponivel() === true) {
                      <label class="flex items-start gap-3 rounded-xl border border-[#DCE6EA] p-3 cursor-pointer">
                        <input type="radio" name="pagamento" value="pix" [ngModel]="pagamento()" (ngModelChange)="pagamento.set($event)" class="mt-1" />
                        <span><strong class="block text-sm">Pagar agora via Pix</strong>
                          <span class="text-xs text-[#536B73]">O QR Code só aparece depois que você escolher Pix e registrar a pré-reserva.</span></span>
                      </label>
                    }
                    @if (paymentService.recepcao() === null || paymentService.pixDisponivel() === null) {
                      <p role="status" class="text-xs text-[#536B73]">Consultando formas de pagamento…</p>
                    } @else if (paymentService.recepcao()?.ativo !== true && paymentService.pixDisponivel() !== true && !paymentService.infinite()?.ativo) {
                      <p role="alert" class="text-xs text-[#536B73]">Pagamento online indisponível. <a class="underline" [href]="'tel:' + hotelConfig.phoneHref">Fale com a recepção</a> para reservar.</p>
                    }
                  </fieldset>

                  @let oferta = bookingService.regras().oferta;
                  <section class="rounded-xl border border-[#DCE6EA] p-4 text-sm leading-relaxed space-y-2 text-[#183D47]">
                    <strong>{{ oferta?.nome || hotelConfig.name }} @if (oferta?.cnpj) { · CNPJ {{ oferta?.cnpj }} }</strong>
                    <p>{{ oferta?.endereco || hotelConfig.address.fullFormatted }}</p>
                    <p>{{ oferta?.telefone || hotelConfig.phone }} · WhatsApp {{ oferta?.celular || hotelConfig.whatsapp }} {{ oferta?.email }}</p>
                    @if (oferta?.meios) { <p>Pagamento: {{ oferta?.meios }}</p> }
                    @if (oferta?.saldo) { <p>Vencimento do saldo: {{ oferta?.saldo }}</p> }
                    <h4 class="font-bold">Cancelamento, reembolso e condições da hospedagem</h4>
                    @for (aviso of oferta?.orientacoes ?? []; track $index) {
                      <p class="break-words">{{ aviso }}</p>
                    } @empty {
                      <p>Na contratação à distância, você pode desistir em sete dias da assinatura ou do recebimento do serviço, com devolução integral e imediata dos valores pagos. Use o canal de compra ou o voucher para enviar o pedido.</p>
                      <p>A limpeza e a arrumação estão incluídas na diária. Tempo estimado de 2 horas.</p>
                    }
                  </section>
                  <div>
                    <label class="flex items-start gap-2 cursor-pointer text-xs text-[#536B73]">
                      <input type="checkbox" [ngModel]="aceiteTermos()" (ngModelChange)="aceiteTermos.set($event)" name="aceiteTermos" required class="accent-[var(--color-ocean-deep)] mt-0.5" />
                      <span>
                        Li e aceito a
                        <button
                          type="button"
                          class="underline text-[var(--color-ocean-deep)] font-medium hover:text-[#8A5A1E] cursor-pointer"
                          (click)="abrirLegal('privacidade', $event)"
                        >Política de Privacidade</button>
                        e os
                        <button
                          type="button"
                          class="underline text-[var(--color-ocean-deep)] font-medium hover:text-[#8A5A1E] cursor-pointer"
                          (click)="abrirLegal('termos', $event)"
                        >Termos de Reserva</button>,
                        incluindo a política de cancelamento. Autorizo o tratamento dos meus dados
                        para a execução da hospedagem (LGPD 13.709/18).
                      </span>
                    </label>
                    <label class="flex items-start gap-2 cursor-pointer text-xs text-[#536B73] mt-2">
                      <input type="checkbox" [ngModel]="aceiteWhatsapp()" (ngModelChange)="aceiteWhatsapp.set($event)" name="aceiteWhatsapp" class="accent-[var(--color-ocean-deep)] mt-0.5" />
                      <span>
                        Autorizo receber pelo WhatsApp avisos sobre esta reserva
                        (confirmação, status do pagamento e cancelamento) — mensagens
                        transacionais apenas, sem publicidade.
                      </span>
                    </label>
                    <label class="flex items-start gap-2 cursor-pointer text-xs text-[#536B73] mt-2">
                      <input type="checkbox" [ngModel]="aceiteMarketing()" (ngModelChange)="aceiteMarketing.set($event)" name="aceiteMarketing" class="accent-[var(--color-ocean-deep)] mt-0.5" />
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
                    [disabled]="isLoading() || !aceiteTermos() || !pagamento() || !selecaoDisponivel()"
                    class="btn-primary w-full mt-2 cursor-pointer"
                  >
                    @if (isLoading()) {
                      <span>Enviando consulta...</span>
                    } @else {
                      <span>{{ pagamento() === 'infinitepay' ? 'Continuar na InfinitePay' : pagamento() === 'pix' ? 'Registrar e seguir para o Pix' : paymentService.recepcaoGaranteReserva() ? 'Confirmar reserva' : 'Solicitar pré-reserva' }}</span>
                    }
                  </button>
                </form>
                </div>
              }
            </div>

              <aside class="booking-desktop-summary hidden lg:block lg:col-span-4 bg-white border border-[#DCE6EA] rounded-2xl p-5 shadow-sm" aria-label="Resumo da estadia">
                <h3 class="font-serif text-xl text-[var(--color-ocean-deep)] mb-3">Resumo da estadia</h3>
                <ng-container [ngTemplateOutlet]="resumoConteudo" />
              </aside>
            </div>
          </div>
        } @else {
          <!-- Confirmation & Checkout Screen — estilo Airbnb "Confirmar e pagar" (2 colunas) -->
          <div class="max-w-5xl mx-auto">
            <!-- Cabeçalho de confirmação -->
            <div class="flex flex-col sm:flex-row sm:items-center justify-between gap-4 pb-6 mb-8 border-b border-[#DCE6EA]">
              <div class="flex items-start sm:items-center gap-4">
                <span class="w-12 h-12 rounded-full bg-[var(--color-ocean-deep)] text-white shrink-0 inline-flex items-center justify-center shadow-sm">
                  <app-icon name="check" [size]="22"></app-icon>
                </span>
                <div>
                  <span class="type-eyebrow text-[#8A5A1E] block mb-0.5">
                    Registro da reserva
                    @if (reservaId()) { · #{{ reservaId() }} }
                  </span>
                  <h2 class="font-serif text-2xl sm:text-3xl text-[var(--color-ocean-deep)]">{{ tituloResultado() }}</h2>
                  <p class="text-xs sm:text-sm text-[#536B73] mt-0.5">
                    {{ mensagemResultado() }}
                  </p>
                </div>
              </div>
              <span class="inline-flex items-center gap-2 self-start sm:self-auto px-3.5 py-1.5 rounded-full bg-[#FAF3E6] border border-[#E5C98B] text-[#8A5A1E] text-xs font-semibold">
                <span class="w-2 h-2 rounded-full bg-[var(--color-gold)]"></span>
                {{ rotuloResultado() }}
              </span>
            </div>

            <!-- Grid 2 colunas estilo Airbnb: Esquerda (viagem + pagamento + ações) / Direita (card do quarto + resumo de valores) -->
            <div class="grid grid-cols-1 lg:grid-cols-12 gap-8 lg:gap-10 items-start">
              <!-- Coluna Esquerda (7 cols) -->
              <div class="lg:col-span-7 space-y-6">
                <!-- Sua viagem -->
                <div class="bg-white border border-[#DCE6EA] rounded-2xl p-5 sm:p-6 shadow-sm">
                  <h3 class="font-serif text-xl text-[var(--color-ocean-deep)] mb-4">Sua viagem</h3>
                  <div class="grid grid-cols-1 sm:grid-cols-3 gap-4 text-sm">
                    <div class="p-3.5 rounded-xl bg-[#F8FAFB] border border-[#EEF3F5]">
                      <span class="block text-[11px] font-semibold uppercase tracking-wider text-[#536B73]">Datas</span>
                      <strong class="block text-[var(--color-ocean-deep)] font-semibold mt-0.5">
                        {{ formatDateBr(checkIn()) }} → {{ formatDateBr(checkOut()) }}
                      </strong>
                      <span class="block text-xs text-[#536B73] mt-0.5">
                        {{ calculatedNights() }} {{ calculatedNights() === 1 ? 'diária' : 'diárias' }}
                      </span>
                    </div>
                    <div class="p-3.5 rounded-xl bg-[#F8FAFB] border border-[#EEF3F5]">
                      <span class="block text-[11px] font-semibold uppercase tracking-wider text-[#536B73]">Hóspedes</span>
                      <strong class="block text-[var(--color-ocean-deep)] font-semibold mt-0.5">
                        {{ resumoQuemDetalhado() }}
                      </strong>
                      <span class="block text-xs text-[#536B73] mt-0.5">Titular: {{ guestName() }}</span>
                    </div>
                    <div class="p-3.5 rounded-xl bg-[#F8FAFB] border border-[#EEF3F5]">
                      <span class="block text-[11px] font-semibold uppercase tracking-wider text-[#536B73]">Contato</span>
                      <strong class="block text-[var(--color-ocean-deep)] font-semibold truncate mt-0.5">{{ guestEmail() }}</strong>
                      <span class="block text-xs text-[#536B73] mt-0.5">+{{ guestPhoneDdi() }} {{ guestPhone() }}</span>
                    </div>
                  </div>
                </div>

                @if (reservaToken(); as tok) {
                  @if (pagamento() === 'infinitepay' && (falhaInfinite() || prazoExpirado()) && resultado()?.token && !confirmacaoAtiva()) {
                    <p role="alert">Pagamento não concluído. Se você já pagou, fale com a recepção antes de tentar novamente.</p>
                    <button type="button" class="underline" (click)="iniciarInfinite(resultado()!.token!)">Tentar de novo</button>
                    @if (paymentService.recepcao()?.ativo) {
                      <button type="button" class="underline" (click)="iniciarInfinite(resultado()!.token!, true)">Pagar na recepção</button>
                    }
                  }
                  @if (pagamento() === 'pix' && !confirmacaoAtiva() && !prazoExpirado()) {
                    <div class="bg-white border border-[#DCE6EA] rounded-2xl p-5 sm:p-6 shadow-sm space-y-3">
                      <h3 class="font-serif text-xl text-[var(--color-ocean-deep)]">Pagar agora via Pix</h3>
                      @if (pixDados(); as pix) {
                        <div class="flex flex-wrap items-center gap-4">
                          <img [src]="pixSrc()" alt="QR Code Pix com o valor do pagamento" class="w-36 h-36 border border-[#DCE6EA] rounded-lg" />
                          <div>
                            <p class="text-lg font-semibold">{{ brl(pix.valor_centavos) }}</p>
                            <p class="text-xs text-[#536B73]">Beneficiário: {{ pix.beneficiario }}</p>
                            <button type="button" class="btn-secondary mt-2 px-4 py-2 text-xs" (click)="copiarPix()">
                              {{ pixCopiado() ? 'Copiado!' : 'Copiar código Pix' }}
                            </button>
                          </div>
                        </div>
                        <p class="text-xs text-[#536B73]">O envio do comprovante, por si só, não confirma a reserva.</p>
                        <a [href]="whatsappComprovante()" target="_blank" rel="noopener" class="inline-block text-xs font-semibold underline">
                          Enviar comprovante por WhatsApp
                        </a>
                      } @else if (pixCarregando()) {
                        <p role="status" class="text-sm text-[#536B73]">Preparando o Pix…</p>
                      } @else {
                        <p role="alert" class="text-sm text-[#536B73]">Não foi possível preparar o Pix agora. Confira o prazo antes de tentar novamente.</p>
                        <button type="button" class="btn-secondary px-4 py-2 text-xs" (click)="carregarPix()">Tentar novamente</button>
                      }
                    </div>
                  }
                  <!-- Documentos e Autoatendimento da Reserva -->
                  <div class="bg-white border border-[#DCE6EA] rounded-2xl p-5 sm:p-6 shadow-sm">
                    <h3 class="font-serif text-lg text-[var(--color-ocean-deep)] mb-1">Acesso rápido da sua reserva</h3>
                    <p class="text-xs text-[#536B73] mb-4">
                      @if (confirmacaoAtiva()) {
                        Seu voucher já está disponível. Use o portal para acompanhar sua reserva.
                      } @else {
                        Acompanhe o status pelo portal. O voucher será liberado quando a reserva for confirmada.
                      }
                    </p>
                    <div class="grid grid-cols-1 sm:grid-cols-2 gap-3">
                      @if (confirmacaoAtiva()) {
                      <button
                        type="button"
                        (click)="abrirVoucher(tok)"
                        class="text-left p-3.5 rounded-xl border border-[#DCE6EA] hover:border-[var(--color-ocean-deep)] hover:bg-[#F8FAFB] transition-colors flex flex-col gap-1 cursor-pointer"
                      >
                        <span class="text-xs font-semibold text-[var(--color-ocean-deep)]">Voucher da Reserva</span>
                        <span class="text-[11px] text-[#536B73]">Visualizar ou imprimir comprovante</span>
                      </button>
                      }
                      <button
                        type="button"
                        (click)="abrirPortal(tok)"
                        class="text-left p-3.5 rounded-xl border border-[#DCE6EA] hover:border-[var(--color-ocean-deep)] hover:bg-[#F8FAFB] transition-colors flex flex-col gap-1 cursor-pointer"
                      >
                        <span class="text-xs font-semibold text-[var(--color-ocean-deep)]">Portal do Hóspede</span>
                        <span class="text-[11px] text-[#536B73]">Acompanhar status e serviços</span>
                      </button>
                    </div>
                  </div>
                }

                <div class="flex flex-wrap items-center gap-3 pt-1">
                  <a routerLink="/" class="btn-secondary px-5 py-2.5 text-xs sm:text-sm rounded-xl">
                    Voltar ao Início
                  </a>
                  <a [href]="'tel:' + hotelConfig.phoneHref" class="px-5 py-2.5 text-xs sm:text-sm font-semibold text-[var(--color-ocean-deep)] border border-[#DCE6EA] rounded-xl hover:bg-[#F8FAFB]">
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
                      class="w-24 h-20 rounded-xl object-cover shrink-0 bg-[var(--color-ocean-dark)]"
                    />
                    <div class="min-w-0">
                      <span class="text-[11px] font-semibold uppercase tracking-wider text-[#8A5A1E] block">
                        {{ identidade.nome() }}
                      </span>
                      <h3 class="font-serif text-xl text-[var(--color-ocean-deep)] truncate">{{ rotuloUnidade(acc, true) }}</h3>
                      <p class="text-xs text-[#536B73] truncate mt-0.5">
                        {{ acc.view }} · Até {{ acc.guests }} hóspedes
                      </p>
                    </div>
                  </div>
                }

                <div class="py-5 border-b border-[#DCE6EA] space-y-2.5 text-sm">
                  <h4 class="font-serif text-lg text-[var(--color-ocean-deep)] mb-2">Detalhamento do preço</h4>
                  <ng-container [ngTemplateOutlet]="detalhamento" />
                </div>

                <div class="pt-4 text-xs text-[#536B73] space-y-1.5 leading-relaxed">
                  <p class="font-semibold text-[var(--color-ocean-deep)]">Informações importantes</p>
                  <p>• Check-in a partir das {{ hotelConfig.checkInLabel }} · Check-out até as {{ hotelConfig.checkOutLabel }}.</p>
                  <p>• Café da manhã e Wi-Fi inclusos nas reservas feitas por este site.</p>
                </div>
              </aside>
            </div>
          </div>
        }

      </div>
    </section>

    <ng-template #resumoConteudo>
                @if (selectedAccommodation(); as acc) {
                  <p class="font-semibold text-sm">{{ rotuloUnidade(acc) }}</p>
                }
                <p class="text-xs text-[#536B73] mb-4">{{ buscaCompacta() }} · {{ resumoQuemDetalhado() }}</p>
                @if (selectedAccommodation() && datesValid()) {
                  <ng-container [ngTemplateOutlet]="detalhamento" />
                } @else {
                  <p class="text-sm text-[#536B73]">
                    @if (precosCarregando()) { Consultando diárias… }
                    @else if (precosErro()) { Não foi possível consultar as tarifas. }
                    @else if (menorTotal() !== null && datesValid()) {
                      Diárias a partir de {{ brl(menorTotal()!) }} no período.
                    } @else { Escolha as datas e uma acomodação para ver o preço da estadia. }
                  </p>
                }
                @if (etapa() === 3 && pagamento() && estimatedTotal() !== null) {
                  <dl aria-label="Quando pagar" class="mt-4 p-3 bg-[#F4F8FA] rounded-lg text-sm space-y-1">
                    @if (pagamento() === 'recepcao') {
                      <div class="flex justify-between gap-2"><dt>Cobrado agora</dt><dd>{{ brl(0) }}</dd></div>
                      <div class="flex justify-between gap-2"><dt>Na recepção</dt><dd>{{ brl(estimatedTotal()!) }}</dd></div>
                    } @else {
                      <div class="flex justify-between gap-2"><dt>{{ pagamento() === 'infinitepay' ? 'Agora na InfinitePay' : 'Agora via Pix' }}</dt><dd>{{ brl(estimatedTotal()!) }}</dd></div>
                    }
                  </dl>
                }
    </ng-template>

    <ng-template #detalhamento>
      @if (!isSuccess() && precosCarregando()) {
        <p class="text-xs text-[#536B73]" role="status">Consultando diárias…</p>
      } @else if (linhasDiarias().length) {
        <dl class="space-y-2 text-sm">
          @for (linha of linhasDiarias(); track linha.data) {
            <div class="flex items-center justify-between gap-3">
              <dt class="text-[#536B73]">{{ formatDateBr(linha.data) }}</dt>
              <dd class="tabular-nums font-medium">{{ brl(linha.centavos) }}</dd>
            </div>
          }
          @if (descontoEmCentavos() > 0) {
            <div class="flex items-center justify-between text-[#1a6f4a]">
              <dt>Desconto corporativo</dt><dd>−{{ brl(descontoEmCentavos()) }}</dd>
            </div>
          }
          @if (extrasEmCentavos() > 0) {
            <div class="flex items-center justify-between text-[#536B73]">
              <dt>Horários especiais selecionados</dt><dd>{{ brl(extrasEmCentavos()) }}</dd>
            </div>
          }
        </dl>
      } @else {
        <p class="text-xs text-[#536B73]">Detalhamento por dia indisponível. Nenhuma média será exibida.</p>
      }
      @if (estimatedTotal() !== null) {
        <div class="mt-3 pt-3 border-t border-[#DCE6EA] flex items-center justify-between gap-3 font-semibold text-[var(--color-ocean-deep)]">
          <span>Total da estadia (BRL)</span><span class="tabular-nums">{{ brl(estimatedTotal()!) }}</span>
        </div>
      }
    </ng-template>
  `
})
export class BookingComponent implements OnInit {
  protected readonly identidade = inject(IdentidadeVisualService);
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

  private precoReq = 0;
  private readonly recarregarPrecos = signal(0);
  private readonly cotacoes = signal<Record<string, SearchAcomodacao> | null>(null);
  public readonly precosCarregando = signal(false);
  public readonly precosErro = signal(false);
  public readonly disponibilidadePronta = computed(() => this.cotacoes() !== null);
  public readonly filtrosQuartos = signal<FiltrosQuartos>(FILTROS_QUARTOS_INICIAIS);
  public readonly filtrosQuartosAtivos = computed(() => {
    const f = this.filtrosQuartos();
    return !!(f.categoria || f.capacidade || f.comodidade || f.maximoReais !== null);
  });
  public readonly catalogoQuartos = computed(() => catalogoReserva(
    this.accommodationService.accommodations(), this.cotacoes() ?? {}, this.checkIn(), this.checkOut()));
  public readonly resultadoQuartos = computed(() => resultadosReserva(this.catalogoQuartos().items, this.filtrosQuartos()));
  public readonly quartoSelecionadoVisivel = computed(() => this.resultadoQuartos().disponiveis
    .some((g) => g.itens.some((i) => i.acc.slug === this.selectedSuiteSlug())));
  public readonly menorTotal = computed(() => {
    const valores = Object.values(this.cotacoes() ?? {}).flatMap((u) => {
      const valor = centavos(u.valor_total);
      return valor === null ? [] : [valor];
    });
    return valores.length ? Math.min(...valores) : null;
  });

  public readonly checkIn = signal<string>(this.bookingService.filter().checkIn);
  public readonly checkOut = signal<string>(this.bookingService.filter().checkOut);
  public readonly guests = signal<number>(this.bookingService.filter().guests);
  public readonly selectedSuiteSlug = signal<string>('');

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
  public readonly aceiteWhatsapp = signal<boolean>(false);
  public readonly isLoading = signal<boolean>(false);
  public readonly isSuccess = signal<boolean>(false);

  /** Wizard — período → categoria → dados; o resumo fica sempre à direita. */
  public readonly etapa = signal<1 | 2 | 3>(1);
  public readonly etapas: { n: 1 | 2 | 3; rotulo: string }[] = [
    { n: 1, rotulo: 'Período' },
    { n: 2, rotulo: 'Acomodação' },
    { n: 3, rotulo: 'Seus dados' },
  ];
  public readonly errorMessage = signal('');
  public readonly pagamento = signal<PagamentoReserva | null>(null);
  private readonly resultado = signal<BookingResult | null>(null);
  public readonly reservaId = computed(() => this.resultado()?.idreserva ?? null);
  public readonly reservaToken = computed(() => this.resultado()?.token ?? null);
  private readonly statusAtual = signal<Awaited<ReturnType<PaymentService['status']>>>(null);
  private readonly relogio = signal(Date.now());
  private statusTimer: ReturnType<typeof setInterval> | undefined;
  private statusCarregando = false;
  public readonly confirmacaoAtiva = computed(() =>
    this.statusAtual()?.status_reserva !== 'c' && (this.statusAtual()?.confirmada === true || this.resultado()?.status === 'reserva_pagamento_recepcao'));
  private readonly expiraEm = computed(() => this.statusAtual()?.expira_em ?? this.resultado()?.expira_em ?? null);
  public readonly prazoExpirado = computed(() => {
    if (this.confirmacaoAtiva()) return false;
    const prazo = this.expiraEm();
    return this.statusAtual()?.prazo_expirado === true
      || this.statusAtual()?.status_reserva === 'c'
      || (!!prazo && Date.parse(prazo) <= this.relogio());
  });
  public readonly dataLimite = computed(() => {
    const prazo = this.expiraEm();
    if (!prazo || !Number.isFinite(Date.parse(prazo))) return null;
    return new Intl.DateTimeFormat('pt-BR', {
      timeZone: 'America/Sao_Paulo', day: '2-digit', month: '2-digit',
      hour: '2-digit', minute: '2-digit',
    }).format(new Date(prazo));
  });
  public readonly tituloResultado = computed(() => this.confirmacaoAtiva() ? 'Reserva confirmada'
    : this.prazoExpirado() ? 'Pré-reserva não está mais ativa'
    : this.reservaId() ? 'Pré-reserva registrada' : 'Solicitação recebida');
  public readonly rotuloResultado = computed(() => this.confirmacaoAtiva()
    ? (this.pagamento() === 'recepcao' ? 'Pagamento na recepção' : 'Confirmação concluída')
    : this.prazoExpirado() ? 'Prazo encerrado'
    : this.pagamento() === 'pix' && this.reservaId() ? 'Aguardando Pix' : 'Aguardando confirmação');
  public readonly mensagemResultado = computed(() => {
    if (this.confirmacaoAtiva()) {
      return this.pagamento() === 'recepcao' ? 'Pague na chegada. Nenhum pagamento online foi solicitado.' : 'A pousada confirmou sua reserva.';
    }
    if (this.prazoExpirado()) return this.pagamento() === 'pix'
      ? 'Não pague por um QR antigo. Consulte a pousada ou pesquise novamente.'
      : 'Consulte a pousada ou pesquise novamente antes de viajar.';
    const limite = this.dataLimite();
    if (limite && this.reservaId() && this.pagamento() === 'recepcao') {
      return 'Nenhuma cobrança online. O quarto fica separado até ' + limite
        + ' (horário de Brasília) e depois pode voltar a ficar disponível. Fale com a recepção antes de viajar.';
    }
    if (limite && this.reservaId()) {
      return `O quarto fica separado até ${limite} (horário de Brasília). Se a pousada não confirmar até lá, a vaga pode voltar a ficar disponível.`;
    }
    return this.resultado()?.message || 'A pousada ainda não confirmou sua solicitação.';
  });

  public readonly pixDados = signal<PixDireto | null>(null);
  public readonly pixCopiado = signal(false);
  public readonly pixCarregando = signal(false);
  public readonly pixSrc = computed(() => {
    const svg = this.pixDados()?.qr_svg;
    return svg ? `data:image/svg+xml;utf8,${encodeURIComponent(svg)}` : '';
  });

  constructor() {
    afterNextRender(() => this.initAnimations());
    this.destroyRef.onDestroy(() => clearInterval(this.statusTimer));

    // Mantém `guests` (total de pessoas na reserva) sincronizado quando o
    // usuário altera Adultos/Crianças/Bebês/Pets em `app-guest-selector`.
    effect(() => {
      const g = this.searchState.guests();
      const totalPessoas = Math.max(1, g.adults + g.children + g.infants);
      if (this.guests() !== totalPessoas) {
        this.guests.set(totalPessoas);
      }
    });

    effect(() => {
      const ci = this.checkIn();
      const co = this.checkOut();
      const g = this.searchState.guests();
      this.recarregarPrecos();
      // A resposta do catálogo se renova no delta do site, inclusive inventário.
      this.accommodationService.accommodations();
      const req = ++this.precoReq;
      this.cotacoes.set(null);
      this.precosErro.set(false);
      if (!this.datesValid() || this.isSuccess()) {
        this.precosCarregando.set(false);
        return;
      }
      this.precosCarregando.set(true);
      void this.availability.buscar({
        date: { mode: 'dates', checkIn: ci, checkOut: co, toleranceDays: 0 },
        guests: { adults: g.adults, children: g.children, infants: g.infants, pets: g.pets },
      }).then((resp) => {
        if (req !== this.precoReq) return;
        const unidades = resp.alternativas.find((a) => a.inicio === ci && a.fim === co)?.acomodacoes ?? [];
        this.cotacoes.set(Object.fromEntries(unidades.map((u) => [u.slug, u])));
      }).catch(() => {
        if (req === this.precoReq) this.precosErro.set(true);
      }).finally(() => {
        if (req === this.precoReq) this.precosCarregando.set(false);
      });
    });
  }

    public readonly todayIso = formatDate(this.searchState.hoje());

  public atualizarDisponibilidade(): void { this.recarregarPrecos.update((n) => n + 1); }

  public readonly dateError = computed(() => {
    const ci = this.checkIn();
    const co = this.checkOut();
    if (!ci || !co) return 'Informe as datas de check-in e check-out para consultar a disponibilidade.';
    const start = parseDate(ci);
    const end = parseDate(co);
    if (!start || !end) return 'As datas informadas não são válidas.';
    if (compareDates(start, this.searchState.hoje()) < 0) return 'A data de check-in não pode ser anterior a hoje.';
    if (compareDates(end, start) <= 0) return 'A data de check-out deve ser posterior à data de check-in.';
    return '';
  });

  public readonly datesValid = computed(() => this.dateError() === '');

  public readonly calculatedNights = computed(() => {
    const start = parseDate(this.checkIn());
    const end = parseDate(this.checkOut());
    return start && end && this.datesValid() ? diffDays(end, start) : 0;
  });

  public readonly selectedAccommodation = computed<Accommodation | undefined>(() =>
    this.accommodationService.getBySlug(this.selectedSuiteSlug()));
  private readonly cotacaoSelecionada = computed(() => {
    const acc = this.selectedAccommodation();
    return acc ? this.cotacaoDaUnidade(acc) : undefined;
  });
  public readonly selecaoDisponivel = computed(() =>
    !!this.cotacaoSelecionada() && centavos(this.cotacaoSelecionada()?.valor_total) !== null);

  public alterarFiltroQuarto<K extends keyof FiltrosQuartos>(chave: K, valor: FiltrosQuartos[K]): void {
    this.filtrosQuartos.update((f) => ({ ...f, [chave]: valor }));
  }

  public limparFiltrosQuartos(): void {
    this.filtrosQuartos.update((f) => ({ ...FILTROS_QUARTOS_INICIAIS, ordem: f.ordem }));
  }

  private cotacaoDaUnidade(acc: Accommodation): SearchAcomodacao | undefined {
    const cotacao = this.cotacoes()?.[acc.slug];
    return cotacao && String(cotacao.id) === acc.id ? cotacao : undefined;
  }

  private accTotal(acc: Accommodation): number | null {
    return centavos(this.cotacaoDaUnidade(acc)?.valor_total);
  }

  public rotuloUnidade(acc: Accommodation, confirmada = false): string {
    const resultado = confirmada ? this.resultado() : null;
    const numero = resultado?.acomodacao_numero ?? acc.numero ?? this.cotacoes()?.[acc.slug]?.numero;
    const nome = resultado?.acomodacao_nome || acc.name;
    const codigo = numero && numero > 0 ? String(numero).padStart(2, '0') : null;
    return codigo && !nome.split(/\s+/).includes(codigo) && !nome.split(/\s+/).includes(String(numero))
      ? `${nome} · Quarto ${codigo}` : nome;
  }

  /** Abre o detalhe do quarto no MatBottomSheet — clique no card.
   *  Centralizado no meio da tela (max 820px no desktop), scroll interno. */
  public abrirQuarto(acc: Accommodation): void {
    const total = this.accTotal(acc);
    const data: QuartoSheetData = {
      acc,
      total,
      disponivel: total !== null,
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
    if (destino === 3 && (!this.selecaoDisponivel() || (this.etapa() === 2 && !this.quartoSelecionadoVisivel()))) return;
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
    if (e === 2 && (!this.selecaoDisponivel() || !this.quartoSelecionadoVisivel())) return;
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

  public formatDateBr(iso: string): string {
    if (!iso) return '—';
    const [y, m, d] = iso.split('-');
    return `${d}/${m}/${y}`;
  }

  readonly falhaInfinite = signal(false);
  async iniciarInfinite(token: string, recepcao = false): Promise<void> {
    this.falhaInfinite.set(false);
    try { await this.paymentService.pagarInfinite(token, recepcao); }
    catch { this.falhaInfinite.set(true); }
  }
  public ngOnInit(): void {
    this.paymentService.carregarInfinite();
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
    this.guests.set(Math.max(1, g.adults + g.children + g.infants));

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

    const pagamento = this.pagamento();
    if (!pagamento || !this.aceiteTermos()
        || (pagamento === 'infinitepay' ? !this.paymentService.infinite()?.ativo : pagamento === 'pix' ? this.paymentService.pixDisponivel() !== true : this.paymentService.recepcao()?.ativo !== true)) {
      this.errorMessage.set('Escolha uma forma de pagamento disponível e aceite os termos.');
      return;
    }
    const acc = this.selectedAccommodation();
    const cotacao = this.cotacaoSelecionada();
    if (!acc || !cotacao || !this.selecaoDisponivel()) {
      this.errorMessage.set('Selecione um quarto disponível para continuar.');
      return;
    }

    this.isLoading.set(true);
    this.errorMessage.set('');

    const resp = await this.bookingService.submitBookingRequest({
      checkIn: this.checkIn(),
      checkOut: this.checkOut(),
      guests: this.guests(),
      accommodationSlug: acc.slug,
      accommodationName: acc.name,
      unidadeExata: true,
      idAcomodacao: cotacao.id,
      valorEsperadoCentavos: this.estimatedTotal() ?? undefined,
      pagamento,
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
      totalNights: this.calculatedNights()
    });

    this.isLoading.set(false);
    if (resp.success) {
      this.resultado.set(resp);
      this.relogio.set(Date.now());
      this.isSuccess.set(true);
      if (resp.token) {
        if (pagamento === 'infinitepay') void this.iniciarInfinite(resp.token);
        if (pagamento === 'pix' && resp.status === 'aguardando_pix') void this.carregarPix();
        let ticks = 0;
        this.statusTimer = setInterval(() => {
          this.relogio.set(Date.now());
          if (++ticks % 15 === 0) void this.relerStatus();
        }, 1000);
      }
      this.el.nativeElement.querySelector('.booking-page-header')?.scrollIntoView({ block: 'start' });
    } else {
      this.errorMessage.set(resp.message);
      if (resp.conflito) this.atualizarDisponibilidade();
    }
  }

  private async relerStatus(): Promise<void> {
    const tok = this.reservaToken();
    if (!tok || this.statusCarregando || this.destroyRef.destroyed) return;
    this.statusCarregando = true;
    try {
      const status = await this.paymentService.status(tok);
      if (status && !this.destroyRef.destroyed) {
        const recebidoAntes = this.statusAtual()?.pago_centavos ?? 0;
        this.statusAtual.set(status);
        if (this.pagamento() === 'pix' && recebidoAntes !== status.pago_centavos && !this.confirmacaoAtiva()
            && !this.prazoExpirado()) {
          this.pixDados.set(null);
          void this.carregarPix();
        }
      }
    } finally {
      this.statusCarregando = false;
    }
  }

  public readonly buscaCompacta = computed(() => {
    if (!this.datesValid()) return 'Escolha o período da sua estadia';
    return this.formatDateBr(this.checkIn()) + ' a ' + this.formatDateBr(this.checkOut());
  });
  public readonly rotuloTotalResumo = computed(() => {
    if (!this.datesValid()) return 'Total a calcular';
    if (this.precosCarregando()) return 'Consultando tarifas';
    const selecionado = this.estimatedTotal();
    if (selecionado !== null) return 'Total ' + this.brl(selecionado);
    const menor = this.menorTotal();
    return menor === null ? 'Total a calcular' : 'Total a partir de ' + this.brl(menor);
  });

  public readonly linhasDiarias = computed(() => {
    const dados = this.isSuccess() ? this.resultado()?.diarias : this.cotacaoSelecionada()?.diarias;
    return (dados ?? []).flatMap((d) => {
      const valor = centavos(d.valor);
      return valor === null || !parseDate(d.data) ? [] : [{ data: d.data, centavos: valor }];
    }).sort((a, b) => a.data.localeCompare(b.data));
  });
  public readonly descontoEmCentavos = computed(() =>
    this.isSuccess() ? centavos(this.resultado()?.desconto_corporativo) ?? 0
    : this.descontoDaCotacao());
  private descontoDaCotacao(): number {
    const total = centavos(this.cotacaoSelecionada()?.valor_total) ?? 0;
    const pct = this.descontoCorporativo() ?? 0;
    // O servidor arredonda o subtotal líquido. Em caso de divergência,
    // o total revisto volta para o hóspede antes de qualquer reserva.
    return total - Math.round(total * (100 - pct) / 100);
  }
  public readonly extrasEmCentavos = computed(() => {
    if (this.isSuccess()) return centavos(this.resultado()?.taxas_horario) ?? 0;
    if (this.extrasBloqueados()) return 0;
    return (this.earlyCheckin() ? centavos(this.taxaEarly()) ?? 0 : 0)
      + (this.lateCheckout() ? centavos(this.taxaLate()) ?? 0 : 0);
  });
  public readonly estimatedTotal = computed(() => {
    if (this.isSuccess()) return centavos(this.resultado()?.valor_total);
    const total = centavos(this.cotacaoSelecionada()?.valor_total);
    return total === null ? null : total - this.descontoEmCentavos() + this.extrasEmCentavos();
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

  public async carregarPix(): Promise<void> {
    const token = this.reservaToken();
    if (!token || this.pagamento() !== 'pix' || this.resultado()?.status !== 'aguardando_pix'
        || this.pixCarregando() || this.prazoExpirado() || this.confirmacaoAtiva()) return;
    this.pixCarregando.set(true);
    try {
      const pix = await this.paymentService.pixDireto(token, 'integral');
      if (!this.destroyRef.destroyed && this.reservaToken() === token && !this.prazoExpirado()) {
        this.pixDados.set(pix);
      }
    } finally {
      if (!this.destroyRef.destroyed) this.pixCarregando.set(false);
    }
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

  private initAnimations(): void {
    const root = this.el.nativeElement as HTMLElement;
    this.motion.createScope(root, () => {
      const header = root.querySelector<HTMLElement>('.booking-page-header');

      if (header) {
        this.motion.animateScrollReveal(header, { y: 28, duration: 0.85 });
      }
    }, this.destroyRef);
  }
}
