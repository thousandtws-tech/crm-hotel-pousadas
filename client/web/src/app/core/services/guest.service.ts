import { Injectable, InjectionToken, Type, inject } from '@angular/core';
import { HttpClient } from '@angular/common/http';
import { NoopScrollStrategy } from '@angular/cdk/overlay';
import type { MatBottomSheet } from '@angular/material/bottom-sheet';
import { Observable } from 'rxjs';
import { API_URL } from '../config/api-url';
import { MotionService } from './motion.service';

export interface GuestSheetLoaders {
  voucher: () => Promise<Type<unknown>>;
  portal: () => Promise<Type<unknown>>;
}

export const GUEST_SHEET_LOADERS = new InjectionToken<GuestSheetLoaders>('GUEST_SHEET_LOADERS');

export interface PreFichaInfo {
  cliente_nome: string;
  acomodacao: string;
  entrada: string;
  saida: string;
  fnrh_assinatura: boolean;
  /** Já há foto do documento na ficha (retomada do link). */
  tem_documento?: boolean;
}

export interface AvaliacaoInfo {
  respondida: boolean;
  comentario: string | null;
  resposta: string | null;
  nota_geral: number | null;
}

export interface RespostaAvaliacao {
  nota_geral: number;
  nota_limpeza?: number;
  nota_atendimento?: number;
  nota_custo?: number;
  nota_localizacao?: number;
  nps?: number;
  comentario?: string;
}

/** Roteamento pós-envio — crítica vira atendimento privado; promotor ganha link do Google. */
export interface AvaliacaoFeedback {
  critica: boolean;
  google_url?: string | null;
}

export interface MensagemChat {
  origem: 'hospede' | 'inna';
  texto: string;
  criado_em?: string;
}

export interface PortalInfo {
  hospede: string;
  acomodacao: string | null;
  entrada: string;
  saida: string;
  historico: MensagemChat[];
}

export interface RespostaConcierge {
  resposta: string;
  escalar: boolean;
}

/** Oferta de upsell — preço calculado no servidor; o checkout revalida. */
export interface OfertaUpsell {
  oferta: 'early_checkin' | 'late_checkout' | 'upgrade';
  idacomodacao?: number;
  titulo: string;
  descricao: string;
  valor_centavos: number;
}

export interface CheckoutExtraOut {
  checkout_url: string;
  valor_centavos: number;
  expira_em: string;
  idpagamento: number;
}

/** Voucher público da reserva — documento completo do hóspede. */
export interface VoucherInfo {
  reserva: {
    id: number;
    criado_em: string;
    entrada: string;
    saida: string;
    noites: number;
    hospedes: number;
    canal: string;
    status: string;
    status_pagamento: string;
    metodo_pagamento: string | null;
    observacoes: string | null;
  };
  estabelecimento: {
    nome: string | null;
    cnpj: string | null;
    email: string | null;
    telefone: string | null;
    celular: string | null;
    site: string | null;
    endereco: string;
  };
  hospede: {
    nome: string;
    nascimento: string | null;
    documento: string | null;
    telefone: string | null;
    email: string | null;
    acompanhantes: string | null;
  };
  acomodacao: {
    nome: string | null;
    capacidade: number | null;
    quarto: string | null;
    quantidade: number;
    early_checkin: boolean;
    late_checkout: boolean;
  };
  valores: {
    diaria_media: number;
    noites: number;
    base: number;
    taxas_horario: number;
    extras: number;
    desconto: number;
    estadia: number;
    total_reserva: number;
    total_consumo: number | null;
    total_pago: number;
    saldo: number;
  };
  condicoes: {
    checkin: string | null;
    checkout: string | null;
    cafe: string | null;
    info_servicos: string | null;
    politica_cancelamento: { faixas?: { ate_dias: number; pct: number }[] } | null;
  };
}

/** Endpoints públicos de hóspede — acesso por token opaco, sem login. */
@Injectable({ providedIn: 'root' })
export class GuestService {
  private readonly http = inject(HttpClient);
  private readonly api = inject(API_URL);
  private readonly loaders = inject(GUEST_SHEET_LOADERS, { optional: true });
  private readonly motion = inject(MotionService);
  private readonly base = `${this.api}/publico`;

  async abrirVoucherSheet(sheet: MatBottomSheet, token: string): Promise<void> {
    if (!this.loaders) return;
    const cmp = await this.loaders.voucher();
    this.motion.pausarLenis();
    const ref = sheet.open(cmp, {
      data: token,
      panelClass: ['qt-sheet-pane', 'qt-sheet-wide'],
      scrollStrategy: new NoopScrollStrategy(),
      autoFocus: false,
      restoreFocus: false,
      disableClose: false,
      ariaLabel: 'Voucher da Reserva',
    });
    ref.afterDismissed().subscribe(() => this.motion.retomarLenis());
  }

  async abrirPortalSheet(sheet: MatBottomSheet, token: string): Promise<void> {
    if (!this.loaders) return;
    const cmp = await this.loaders.portal();
    this.motion.pausarLenis();
    const ref = sheet.open(cmp, {
      data: token,
      panelClass: ['qt-sheet-pane', 'qt-sheet-wide'],
      scrollStrategy: new NoopScrollStrategy(),
      autoFocus: false,
      restoreFocus: false,
      disableClose: false,
      ariaLabel: 'Portal do Hóspede',
    });
    ref.afterDismissed().subscribe(() => this.motion.retomarLenis());
  }

  preFicha(token: string): Observable<PreFichaInfo> {
    return this.http.get<PreFichaInfo>(`${this.base}/fnrh/${token}`);
  }

  gravarPreFicha(token: string, dados: Record<string, unknown>): Observable<void> {
    return this.http.post<void>(`${this.base}/fnrh/${token}`, dados);
  }

  /** Foto do documento da pré-ficha — imagem crua no corpo (≤4MB). */
  enviarDocumentoFnrh(token: string, arquivo: File): Observable<unknown> {
    return this.http.post(`${this.base}/fnrh/${token}/documento`, arquivo, {
      headers: { 'Content-Type': arquivo.type },
    });
  }

  /** Voucher da reserva — dados completos do documento (token opaco). */
  voucher(token: string): Observable<VoucherInfo> {
    return this.http.get<VoucherInfo>(`${this.base}/voucher/${token}`);
  }

  avaliacao(token: string): Observable<AvaliacaoInfo> {
    return this.http.get<AvaliacaoInfo>(`${this.base}/avaliacoes/${token}`);
  }

  responderAvaliacao(token: string, resposta: RespostaAvaliacao): Observable<AvaliacaoFeedback> {
    return this.http.post<AvaliacaoFeedback>(`${this.base}/avaliacoes/${token}`, resposta);
  }

  /** Portal do hóspede — contexto + histórico do concierge (token opaco). */
  portal(token: string): Observable<PortalInfo> {
    return this.http.get<PortalInfo>(`${this.base}/concierge/${token}`);
  }

  enviarMensagem(token: string, mensagem: string): Observable<RespostaConcierge> {
    return this.http.post<RespostaConcierge>(`${this.base}/concierge/${token}`, { mensagem });
  }

  /** Upsell do portal — ofertas disponíveis agora pra esta reserva. */
  ofertas(token: string): Observable<OfertaUpsell[]> {
    return this.http.get<OfertaUpsell[]>(`${this.base}/portal/${token}/ofertas`);
  }

  /** Cria o checkout Stripe do extra — a confirmação vem só por webhook;
   *  o redirect de sucesso nunca marca o extra como pago. */
  checkoutExtra(token: string, oferta: string, idacomodacao?: number): Observable<CheckoutExtraOut> {
    return this.http.post<CheckoutExtraOut>(`${this.base}/portal/${token}/extras/checkout`, {
      oferta,
      idacomodacao,
    });
  }

  /** LGPD art. 18 — documento PDF legível com os dados do titular.
   *  URL direta: o navegador baixa via Content-Disposition do backend. */
  dadosPdfUrl(token: string): string {
    return `${this.base}/lgpd/${token}/dados.pdf`;
  }

  /** LGPD — enfileira o documento do titular no canal pedido
   *  (e-mail com PDF anexo ou WhatsApp com o link do documento). */
  enviarDados(token: string, canal: 'email' | 'whatsapp'): Observable<void> {
    return this.http.post<void>(`${this.base}/lgpd/${token}/enviar`, { canal });
  }

  /** LGPD — nova solicitação do titular (protocolo + prazo de 15 dias). */
  solicitarLgpd(token: string, tipo: string, detalhe?: string): Observable<{ protocolo: number; prazo_dias: number }> {
    return this.http.post<{ protocolo: number; prazo_dias: number }>(`${this.base}/lgpd/${token}`, { tipo, detalhe });
  }
}
