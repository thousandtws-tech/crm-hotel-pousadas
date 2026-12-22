import type { ActivatedRoute } from '@angular/router';

export const CAMINHOS_COM_TOKEN = [
  'pagar',
  'checkout-online',
  'fnrh',
  'avaliacao',
  'portal',
  'voucher',
] as const;

export const CAMINHOS_RETORNO_PAGAMENTO = [
  'infinitepay',
  'reserva/pagamento/sucesso',
  'reserva/pagamento/cancelado',
] as const;

/** Os links novos deixam o token no fragmento. Links anteriores usam o caminho. */
export function tokenDoLink(route: ActivatedRoute | null | undefined): string {
  const snapshot = route?.snapshot;
  const token = snapshot?.paramMap.get('token') ?? snapshot?.fragment ?? '';
  return /^[a-zA-Z0-9_-]{1,128}$/.test(token) ? token : '';
}
