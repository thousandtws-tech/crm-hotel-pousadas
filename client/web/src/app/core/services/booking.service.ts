import { HttpClient, HttpErrorResponse } from '@angular/common/http';
import { Injectable, computed, inject, signal } from '@angular/core';
import { firstValueFrom } from 'rxjs';
import { API_URL } from '../config/api-url';
import { HOTEL_CONFIG } from '../config/hotel-config';
import { BookingFilter, BookingSubmission } from '../models/booking-request.model';
import { addDays, formatDate, hojeHotel } from './search-periods';
import type { DiariaInformada } from '../utils/preco-reserva';

interface DetalhesReserva {
  status?: string;
  expira_em?: string | null;
  acomodacao_nome?: string;
  acomodacao_numero?: number;
  diarias?: DiariaInformada[];
  valor_total?: string | number;
  desconto_corporativo?: string | number;
  taxas_horario?: string | number;
}
interface ReservaCriadaResponse extends DetalhesReserva {
  idreserva?: number | null;
  token_publico?: string | null;
  mensagem?: string;
  erro?: { mensagem?: string };
}

interface ContratoResponse {
  valido?: boolean;
  desconto_pct?: number;
}

export interface BookingResult extends DetalhesReserva {
  success: boolean;
  message: string;
  conflito?: boolean;
  idreserva?: number | null;
  token?: string | null;
}

export interface JanelaTemporada {
  inicio: string;
  fim: string;
  rotulo?: string | null;
}

export interface RegrasPublicas {
  oferta?: {
    nome?: string; cnpj?: string; telefone?: string; celular?: string; email?: string;
    endereco?: string; saldo?: string; meios?: string; orientacoes?: string[];
  } | null;
  temporada_alta: JanelaTemporada[];
  taxa_early: number;
  taxa_late: number;
}

@Injectable({
  providedIn: 'root'
})
export class BookingService {
  private readonly http = inject(HttpClient);
  private readonly api = inject(API_URL);
  private readonly hoje = hojeHotel(new Date());
  private readonly defaultCheckIn = formatDate(this.hoje);
  private readonly defaultCheckOut = formatDate(addDays(this.hoje, 2));

  private readonly filterState = signal<BookingFilter>({
    checkIn: this.defaultCheckIn,
    checkOut: this.defaultCheckOut,
    guests: 2,
    accommodationSlug: ''
  });

  public readonly filter = this.filterState.asReadonly();

  /** Regras públicas do motor — janelas de alta temporada e taxas early/late. */
  private readonly regrasState = signal<RegrasPublicas>({
    temporada_alta: [],
    taxa_early: 0,
    taxa_late: 0,
  });
  public readonly regras = this.regrasState.asReadonly();

  public constructor() {
    this.carregarRegras();
  }

  private carregarRegras(): void {
    this.http.get<RegrasPublicas>(`${this.api}/publico/regras`).subscribe({
      next: (r) => this.regrasState.set(r),
      // Falha → janelas vazias: o servidor revalida no envio de qualquer forma.
      error: () => {},
    });
  }

  /** Estadia [checkIn, checkOut) encosta em janela de alta temporada? */
  public emAltaTemporada(checkIn: string, checkOut: string): boolean {
    if (!checkIn || !checkOut) return false;
    return this.regras().temporada_alta.some((j) => checkIn < j.fim && checkOut > j.inicio);
  }

  public readonly nights = computed(() => {
    const f = this.filterState();
    if (!f.checkIn || !f.checkOut) return 1;
    const start = new Date(f.checkIn).getTime();
    const end = new Date(f.checkOut).getTime();
    const diff = Math.ceil((end - start) / (1000 * 60 * 60 * 24));
    return diff > 0 ? diff : 1;
  });

  public updateFilter(partial: Partial<BookingFilter>): void {
    this.filterState.update((current) => ({
      ...current,
      ...partial
    }));
  }

  public get hasConfirmedWhatsApp(): boolean {
    return Boolean(HOTEL_CONFIG.whatsapp);
  }

  public generateWhatsAppUrl(customText?: string): string | null {
    if (!HOTEL_CONFIG.whatsapp) {
      return null;
    }
    const f = this.filterState();
    const baseMessage = customText || HOTEL_CONFIG.whatsappDefaultMessage;
    const details = `\n\nDatas pretendidas: ${f.checkIn} a ${f.checkOut} (${this.nights()} noites)\nHóspedes: ${f.guests}`;
    const accommodation = f.accommodationSlug ? `\nAcomodação: ${f.accommodationSlug}` : '';
    const fullMessage = encodeURIComponent(`${baseMessage}${details}${accommodation}`);
    return `https://wa.me/${HOTEL_CONFIG.whatsapp}?text=${fullMessage}`;
  }

  /** Valida código corporativo — desconto só se o contrato estiver vigente. */
  public async validarContrato(codigo: string): Promise<ContratoResponse | null> {
    try {
      return await firstValueFrom(
        this.http.get<ContratoResponse>(
          `${this.api}/publico/contrato/${encodeURIComponent(codigo)}`
        )
      );
    } catch {
      return null;
    }
  }

  public async submitBookingRequest(submission: BookingSubmission): Promise<BookingResult> {
    try {
      const data = await firstValueFrom(
        this.http.post<ReservaCriadaResponse>(`${this.api}/publico/reservas`, {
          slug: submission.accommodationSlug,
          ...(submission.valorEsperadoCentavos !== undefined
            ? { valor_total_esperado_centavos: submission.valorEsperadoCentavos } : {}),
          ...(submission.pagamento ? { pagamento: submission.pagamento } : {}),
          ...(submission.unidadeExata ? { unidade_exata: true, idacomodacao: submission.idAcomodacao } : {}),
          check_in: submission.checkIn,
          check_out: submission.checkOut,
          hospedes: Number(submission.guests) || 2,
          nome: submission.guestName,
          cpf: submission.guestCpf || null,
          data_nascimento: submission.guestBirthDate || null,
          email: submission.guestEmail,
          telefone: submission.guestPhone,
          telefone_ddi: submission.guestPhoneDdi || null,
          observacoes: submission.specialRequests || null,
          early_checkin: submission.earlyCheckin === true,
          late_checkout: submission.lateCheckout === true,
          aceito_termos: submission.aceitoTermos === true,
          aceito_marketing: submission.aceitoMarketing === true,
          aceito_whatsapp: submission.aceitoWhatsapp === true,
          codigo_corporativo: submission.codigoCorporativo || null
        })
      );
      return {
        success: true,
        idreserva: data?.idreserva ?? null,
        token: data?.token_publico ?? null,
        status: data?.status,
        expira_em: data?.expira_em,
        acomodacao_nome: data?.acomodacao_nome,
        acomodacao_numero: data?.acomodacao_numero,
        diarias: data?.diarias,
        valor_total: data?.valor_total,
        desconto_corporativo: data?.desconto_corporativo,
        taxas_horario: data?.taxas_horario,
        message:
          data?.mensagem ||
          'Reserva registrada com sucesso! Nossa recepção já foi notificada em tempo real.'
      };
    } catch (e) {
      const mensagem =
        e instanceof HttpErrorResponse && e.status > 0
          ? (e.error as ReservaCriadaResponse | null)?.erro?.mensagem ||
            'Não foi possível registrar a reserva. Verifique os dados informados.'
          : 'Falha de conexão com o servidor. Por favor, tente novamente ou fale conosco pelo telefone.';
      return { success: false, message: mensagem, conflito: e instanceof HttpErrorResponse && e.status === 409 };
    }
  }

}
