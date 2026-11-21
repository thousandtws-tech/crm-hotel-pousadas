import { environment } from '../../../environments/environment';

/** URL pública da página de pagamento — o token opaco identifica a reserva. */
export function linkPagamento(token: string): string {
  return `${environment.siteUrl}/pagar/${token}`;
}

/** Deep link do WhatsApp com mensagem pronta — com telefone vai direto à
 *  conversa do hóspede; sem telefone abre o seletor de contato. */
export function whatsappUrl(telefone: string | null | undefined, texto: string): string {
  const digits = (telefone ?? '').replace(/\D/g, '');
  const numero =
    digits.length >= 12 ? digits : digits.length >= 10 ? `55${digits}` : '';
  const base = numero ? `https://wa.me/${numero}` : 'https://wa.me/';
  return `${base}?text=${encodeURIComponent(texto)}`;
}

interface MsgCtx {
  hospede: string;
  acomodacao: string;
  entrada: string; // ISO yyyy-mm-dd
  saida: string;
  url: string;
}

function br(iso: string): string {
  const [y, m, d] = iso.split('-');
  return `${d}/${m}/${y}`;
}

/** Texto pronto para enviar ao hóspede junto ao link de pagamento. */
export function msgLinkPagamento(c: MsgCtx): string {
  const nome = c.hospede.trim().split(' ')[0] || c.hospede;
  return (
    `Olá, ${nome}! Sua reserva na Pousada Espírito do Mar está quase pronta: ` +
    `${c.acomodacao}, de ${br(c.entrada)} a ${br(c.saida)}. ` +
    `Para garanti-la agora, pague pelo link seguro: ${c.url} ` +
    `(cartão ou Pix). Qualquer dúvida, estamos por aqui.`
  );
}

/** Link de reserva pré-preenchido — o hóspede abre /reservar já com
 *  datas e hóspedes definidos; `slug` vazio deixa o quarto por conta
 *  dele (a página lista todas as acomodações, igual o site). */
export function linkReserva(p: {
  slug?: string;
  entrada: string;
  saida: string;
  hospedes: number;
}): string {
  const q = new URLSearchParams({
    checkIn: p.entrada,
    checkOut: p.saida,
    guests: String(p.hospedes),
  });
  if (p.slug) q.set('suite', p.slug);
  return `${environment.siteUrl}/reservar?${q.toString()}`;
}

interface MsgReservaCtx {
  acomodacao: string;
  entrada: string;
  saida: string;
  url: string;
}

/** Texto do convite de reserva por link (o hóspede é quem reserva). */
export function msgLinkReserva(c: MsgReservaCtx): string {
  return (
    `Olá! Segue o link para reservar na Pousada Espírito do Mar — ` +
    `${c.acomodacao}, de ${br(c.entrada)} a ${br(c.saida)}. ` +
    `Abra, complete seus dados e garanta com cartão ou Pix: ${c.url}`
  );
}
