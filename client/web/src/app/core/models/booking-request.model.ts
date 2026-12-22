export interface BookingFilter {
  checkIn: string;
  checkOut: string;
  guests: number;
  accommodationSlug?: string;
}

export type PagamentoReserva = 'recepcao' | 'pix' | 'infinitepay';

export interface BookingSubmission {
  pagamento?: PagamentoReserva;
  unidadeExata?: boolean;
  idAcomodacao?: number;
  valorEsperadoCentavos?: number;
  checkIn: string;
  checkOut: string;
  guests: number;
  accommodationSlug: string;
  accommodationName: string;
  guestName: string;
  guestCpf?: string;
  guestBirthDate?: string;
  guestEmail: string;
  guestPhone: string;
  guestPhoneDdi?: string;
  specialRequests?: string;
  earlyCheckin?: boolean;
  lateCheckout?: boolean;
  aceitoTermos?: boolean;
  aceitoMarketing?: boolean;
  aceitoWhatsapp?: boolean;
  codigoCorporativo?: string;
  totalNights?: number;
  estimatedTotal?: number;
}
