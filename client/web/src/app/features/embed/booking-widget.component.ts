import { isPlatformBrowser } from '@angular/common';
import {
  Component,
  DestroyRef,
  OnInit,
  PLATFORM_ID,
  computed,
  inject,
  signal,
} from '@angular/core';
import { ActivatedRoute } from '@angular/router';
import { Meta } from '@angular/platform-browser';
import { GuestsDraft } from '../../core/models/search.models';
import {
  CivilDate,
  HORIZONTE_MESES,
  addCalendarMonths,
  diffDays,
  hojeHotel,
  parseDate,
} from '../../core/services/search-periods';
import { DateRangePickerComponent } from '../../shared/components/search/date-range-picker.component';
import { GuestSelectorComponent } from '../../shared/components/search/guest-selector.component';

type Painel = '' | 'datas' | 'hospedes';

/**
 * Widget incorporável do motor — roda em /embed/reservar dentro de um
 * <iframe> em sites externos. Barra segmentada (check-in | check-out |
 * hóspedes | CTA) com calendário e seletor inline; o CTA abre o motor
 * completo já preenchido em nova aba. Reporta a própria altura por
 * postMessage para o snippet de incorporação redimensionar o iframe.
 * `?tema=escuro` renderiza a variante navy.
 */
@Component({
  selector: 'app-booking-widget',
  imports: [DateRangePickerComponent, GuestSelectorComponent],
  styles: `
    :host { display: block; }
    .wg-fld { flex: 1 1 0%; min-width: 0; padding: 12px 18px; text-align: left; background: transparent; transition: background 120ms; }
    .wg-fld:hover { background: #f4f8fa; }
    .wg-fld.aberto { background: #eef4f6; }
    .wg-lbl { display: block; font-size: 11px; font-weight: 600; letter-spacing: .05em; text-transform: uppercase; color: #536b73; }
    .wg-val { display: block; margin-top: 1px; font-size: 14px; font-weight: 600; color: #054054; white-space: nowrap; }
    .wg-val.vazio { color: #8ba0a8; font-weight: 400; }
    .wg-cta { display: flex; align-items: center; justify-content: center; gap: 8px; padding: 14px 24px; background: #054054; color: #fff; font-size: 14px; font-weight: 600; white-space: nowrap; transition: background 120ms; }
    .wg-cta:hover { background: #1a6f8a; }
    .wg-painel { padding-top: 16px; }

    /* Tema escuro — moldura navy mantendo painéis claros (legível em qualquer fundo). */
    .escuro { background: #032b38 !important; border-color: rgba(255,255,255,.14) !important; }
    .escuro .wg-head-tit { color: #fff !important; }
    .escuro .wg-head-sub, .escuro .wg-lbl, .escuro .wg-foot { color: #8fbecb !important; }
    .escuro .wg-val { color: #fff !important; }
    .escuro .wg-bar { border-color: rgba(255,255,255,.2) !important; }
    .escuro .wg-sep { border-color: rgba(255,255,255,.14) !important; }
    .escuro .wg-fld:hover { background: rgba(255,255,255,.06); }
    .escuro .wg-fld.aberto { background: rgba(255,255,255,.1); }
    .escuro .wg-painel { background: #fff; border-radius: 14px; padding: 12px; margin-top: 12px; }
    .escuro .wg-foot { border-color: rgba(255,255,255,.1) !important; }
    .escuro .wg-badge { background: rgba(255,255,255,.1) !important; color: #8fbecb !important; }
  `,
  template: `
    <div class="min-h-dvh p-2 sm:p-3">
      <section
        class="w-full max-w-3xl mx-auto rounded-2xl border border-[#DCE7EB] bg-white shadow-[0_10px_30px_rgba(4,26,34,.10)] overflow-hidden"
        [class.escuro]="escuro()"
        aria-label="Widget de reservas"
      >
        <header class="flex items-center justify-between gap-3 px-5 pt-4 pb-1">
          <div class="flex items-center gap-2.5 min-w-0">
            <img src="/emblem.svg" alt="" class="h-9 w-9 shrink-0" loading="eager" />
            <div class="min-w-0">
              <p class="wg-head-tit text-[15px] font-semibold text-[var(--color-ocean-deep)] leading-tight truncate">
                Pousada Espírito do Mar
              </p>
              <p class="wg-head-sub text-xs text-[#536B73] leading-tight">
                Reserva direta · melhor tarifa garantida
              </p>
            </div>
          </div>
          <span
            class="wg-badge hidden sm:inline-flex items-center gap-1.5 rounded-full bg-[var(--color-ocean-tint)] px-3 py-1 text-[11px] font-medium text-[var(--color-ocean-medium)]"
          >
            <span class="inline-block h-1.5 w-1.5 rounded-full bg-[var(--color-ocean-medium)]"></span>
            Site oficial
          </span>
        </header>

        <div class="px-4 pb-4 pt-3 sm:px-5">
          <div
            class="wg-bar flex flex-col overflow-hidden rounded-2xl border border-[#DCE7EB] sm:flex-row sm:items-stretch sm:rounded-full"
          >
            <button
              type="button"
              class="wg-fld"
              [class.aberto]="painel() === 'datas'"
              [attr.aria-expanded]="painel() === 'datas'"
              (click)="togglePainel('datas')"
            >
              <span class="wg-lbl">Check-in</span>
              <span class="wg-val" [class.vazio]="!checkIn()">
                {{ checkIn() ? dataBr(checkIn()) : 'Adicionar data' }}
              </span>
            </button>
            <button
              type="button"
              class="wg-fld wg-sep border-t border-[#DCE7EB] sm:border-t-0 sm:border-l"
              [class.aberto]="painel() === 'datas'"
              (click)="togglePainel('datas')"
            >
              <span class="wg-lbl">Check-out</span>
              <span class="wg-val" [class.vazio]="!checkOut()">
                {{ checkOut() ? dataBr(checkOut()) : 'Adicionar data' }}
              </span>
            </button>
            <button
              type="button"
              class="wg-fld wg-sep border-t border-[#DCE7EB] sm:border-t-0 sm:border-l"
              [class.aberto]="painel() === 'hospedes'"
              [attr.aria-expanded]="painel() === 'hospedes'"
              (click)="togglePainel('hospedes')"
            >
              <span class="wg-lbl">Hóspedes</span>
              <span class="wg-val">{{ hospedesTxt() }}</span>
            </button>
            <a
              class="wg-cta"
              [href]="reservarHref()"
              target="_blank"
              rel="noopener"
              aria-label="Ver disponibilidade no site da pousada"
            >
              Ver disponibilidade
            </a>
          </div>

          @if (painel() === 'datas') {
            <div class="wg-painel">
              <app-date-range-picker
                [(checkIn)]="checkIn"
                [(checkOut)]="checkOut"
                [hoje]="hoje()"
                [horizonte]="horizonte()"
                [hospedes]="guests()"
              />
              <p class="pt-3 text-xs text-[#536B73]">
                @if (noites() > 0) {
                  {{ noites() }} {{ noites() === 1 ? 'noite' : 'noites' }} selecionadas — toque nas datas para ajustar.
                } @else {
                  Toque na data de entrada e depois na de saída.
                }
              </p>
            </div>
          }
          @if (painel() === 'hospedes') {
            <div class="wg-painel">
              <app-guest-selector [(guests)]="guests" />
            </div>
          }
        </div>

        <footer class="wg-foot border-t border-[#DCE7EB] px-5 py-3 text-center text-[11px] text-[#536B73]">
          Confirmação imediata · Pagamento seguro · Sem taxa de reserva
        </footer>
      </section>
    </div>
  `,
})
export class BookingWidgetComponent implements OnInit {
  private readonly route = inject(ActivatedRoute);
  private readonly meta = inject(Meta);
  private readonly platformId = inject(PLATFORM_ID);
  private readonly destroyRef = inject(DestroyRef);

  protected readonly escuro = signal(false);
  protected readonly painel = signal<Painel>('');
  protected readonly checkIn = signal('');
  protected readonly checkOut = signal('');
  protected readonly guests = signal<GuestsDraft>({ adults: 2, children: 0, infants: 0, pets: 0 });
  protected readonly hoje = computed<CivilDate>(() => hojeHotel(new Date()));
  protected readonly horizonte = computed(() => addCalendarMonths(this.hoje(), HORIZONTE_MESES));

  protected readonly totalPessoas = computed(() => {
    const g = this.guests();
    return g.adults + g.children + g.infants;
  });
  protected readonly hospedesTxt = computed(
    () => `${this.totalPessoas()} ${this.totalPessoas() === 1 ? 'hóspede' : 'hóspedes'}`,
  );
  protected readonly noites = computed(() => {
    const i = parseDate(this.checkIn());
    const f = parseDate(this.checkOut());
    return i && f ? diffDays(f, i) : 0;
  });
  /** Link direto — o motor /reservar já lê checkIn/checkOut/guests da URL. */
  protected readonly reservarHref = computed(() => {
    const q = new URLSearchParams();
    if (this.checkIn()) q.set('checkIn', this.checkIn());
    if (this.checkOut()) q.set('checkOut', this.checkOut());
    q.set('guests', String(Math.max(1, this.totalPessoas())));
    return `/reservar?${q.toString()}`;
  });

  ngOnInit(): void {
    this.meta.updateTag({ name: 'robots', content: 'noindex' });
    this.escuro.set(this.route.snapshot.queryParamMap.get('tema') === 'escuro');
    if (!isPlatformBrowser(this.platformId)) return;
    // Auto-resize: o snippet ouve 'edsm-reservas-h' e ajusta a altura do iframe.
    const ro = new ResizeObserver(() => {
      parent.postMessage({ type: 'edsm-reservas-h', h: document.body.scrollHeight }, '*');
    });
    ro.observe(document.body);
    this.destroyRef.onDestroy(() => ro.disconnect());
  }

  protected togglePainel(p: Painel): void {
    this.painel.update((atual) => (atual === p ? '' : p));
  }

  protected dataBr(iso: string): string {
    const c = parseDate(iso);
    return c ? `${String(c.d).padStart(2, '0')}/${String(c.m).padStart(2, '0')}/${c.y}` : '';
  }
}
