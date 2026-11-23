// Sino de notificações — estado do inbox no header.
//
// Padrão dos grandes sistemas (Courier/GitHub/Facebook):
//   badge = contagem persistida de não-lidas (server é a fonte da verdade),
//   incremento otimista quando um `aviso` chega pelo SSE,
//   painel com histórico + read receipts (uma e "todas").

import { Service, computed, effect, inject, signal } from '@angular/core';
import { NotificacoesApi } from '@core/api/notificacoes.api';
import { Notificacao } from '@core/models/notificacoes.models';
import { AuthStore } from './auth.store';
import { RealtimeService } from './realtime.service';

export type FiltroNotificacao = 'todas' | 'nao_lidas';

export type TomNotificacao = 'alerta' | 'sucesso' | 'info' | 'reserva';

export interface GrupoNotificacao {
  rotulo: string;
  itens: Notificacao[];
}

@Service()
export class NotificacoesService {
  private readonly notificacoesApi = inject(NotificacoesApi);
  private readonly rt = inject(RealtimeService);
  private readonly auth = inject(AuthStore);

  /** Badge do sino — não-lidas. */
  readonly naoLidas = signal(0);
  /** Painel aberto/fechado. */
  readonly aberto = signal(false);
  /** Inbox carregado sob demanda (ao abrir o painel). */
  readonly inbox = signal<Notificacao[]>([]);
  /** Filtro ativo no painel (padrão Airbnb: Todas | Não lidas). */
  readonly filtro = signal<FiltroNotificacao>('todas');
  /** true por ~900ms quando chega aviso — balanço do sino. */
  readonly tocando = signal(false);
  readonly carregando = signal(false);

  /** Lista filtrada pela aba ativa. */
  readonly visiveis = computed(() => {
    const f = this.filtro();
    const todas = this.inbox();
    return f === 'nao_lidas' ? todas.filter((n) => !n.lida) : todas;
  });

  /** Agrupamento temporal — Hoje / Ontem / Anteriores. */
  readonly grupos = computed<GrupoNotificacao[]>(() => {
    const agora = new Date();
    const inicioHoje = new Date(agora.getFullYear(), agora.getMonth(), agora.getDate()).getTime();
    const inicioOntem = inicioHoje - 86_400_000;
    const hoje: Notificacao[] = [];
    const ontem: Notificacao[] = [];
    const anteriores: Notificacao[] = [];
    for (const n of this.visiveis()) {
      const t = new Date(n.criado_em).getTime();
      if (t >= inicioHoje) hoje.push(n);
      else if (t >= inicioOntem) ontem.push(n);
      else anteriores.push(n);
    }
    const out: GrupoNotificacao[] = [];
    if (hoje.length) out.push({ rotulo: 'Hoje', itens: hoje });
    if (ontem.length) out.push({ rotulo: 'Ontem', itens: ontem });
    if (anteriores.length) out.push({ rotulo: 'Anteriores', itens: anteriores });
    return out;
  });

  private timerRing: ReturnType<typeof setTimeout> | null = null;

  constructor() {
    // Qualquer aviso recebido pelo SSE → badge++ + animação do sino + atualiza inbox
    let ultimoSeq = 0;
    effect(() => {
      const seq = this.rt.avisoSeq();
      if (seq === 0 || seq === ultimoSeq) return;
      ultimoSeq = seq;
      this.naoLidas.update((n) => n + 1);
      this.tocando.set(true);
      if (this.timerRing) clearTimeout(this.timerRing);
      this.timerRing = setTimeout(() => this.tocando.set(false), 1200);
      if (this.aberto()) this.carregarInbox();
    });

    // deltas nas tabelas do inbox → contagem autoritativa do servidor.
    // É o que faz abas/dispositivos convergirem: ler numa aba emite
    // `notificacao_lida` insert → a outra aba refaz a contagem.
    let ultimo = -1;
    effect(() => {
      const v = this.rt.mudanca('notificacao', 'notificacao_lida');
      if (ultimo < 0) {
        ultimo = v;
        return;
      }
      if (v === ultimo) return;
      ultimo = v;
      this.iniciar();
      if (this.aberto()) this.carregarInbox();
    });
  }

  /** Contagem inicial — chamado quando o shell sobe. */
  iniciar(): void {
    this.notificacoesApi.naoLidas().subscribe({
      next: (r) => this.naoLidas.set(r.total),
      error: () => undefined,
    });
  }

  alternarPainel(): void {
    const abrir = !this.aberto();
    this.aberto.set(abrir);
    if (abrir) this.carregarInbox();
  }

  fecharPainel(): void {
    this.aberto.set(false);
  }

  carregarInbox(): void {
    this.carregando.set(true);
    this.notificacoesApi.notificacoes(1, 30).subscribe({
      next: (p) => {
        this.inbox.set(p.items);
        this.carregando.set(false);
      },
      error: () => this.carregando.set(false),
    });
  }

  ler(n: Notificacao): void {
    if (n.lida) return;
    this.inbox.update((l) => l.map((x) => (x.id === n.id ? { ...x, lida: true } : x)));
    this.naoLidas.update((x) => Math.max(0, x - 1));
    this.notificacoesApi.lerNotificacao(n.id).subscribe({ error: () => undefined });
  }

  lerTodas(): void {
    if (this.naoLidas() === 0) return;
    this.naoLidas.set(0);
    this.inbox.update((l) => l.map((n) => ({ ...n, lida: true })));
    this.notificacoesApi.lerTodasNotificacoes().subscribe({ error: () => undefined });
  }

  /** Remove do histórico (só admin — a linha é compartilhada). */
  excluir(n: Notificacao): void {
    if (!n.lida) this.naoLidas.update((x) => Math.max(0, x - 1));
    this.inbox.update((l) => l.filter((x) => x.id !== n.id));
    this.notificacoesApi.excluirNotificacao(n.id).subscribe({ error: () => undefined });
  }

  /** "agora", "5 min", "2 h", "3 d" ou data curta. */
  tempoAtras(iso: string): string {
    const seg = Math.max(0, (Date.now() - new Date(iso).getTime()) / 1000);
    if (seg < 60) return 'agora';
    if (seg < 3600) return `${Math.floor(seg / 60)} min`;
    if (seg < 86400) return `${Math.floor(seg / 3600)} h`;
    const d = Math.floor(seg / 86400);
    if (d < 30) return `${d} d`;
    return new Date(iso).toLocaleDateString('pt-BR', { day: '2-digit', month: 'short' });
  }

  /** Ícone semântico pelo assunto/tipo — dá leitura rápida sem ler o texto. */
  icone(n: Notificacao): string {
    const t = `${n.titulo} ${n.mensagem}`.toLowerCase();
    if (t.includes('whatsapp')) return 'chat';
    if (t.includes('e-mail') || t.includes('email')) return 'mail_outline';
    if (t.includes('sms')) return 'sms_failed';
    if (t.includes('nfs-e') || t.includes('nf-e') || t.includes('fiscal')) return 'receipt_long';
    if (t.includes('lgpd') || t.includes('anonimiz')) return 'verified_user';
    if (t.includes('avalia')) return 'star_outline';
    if (t.includes('maria') || t.includes('protocolo') || t.includes('atendimento'))
      return 'support_agent';
    if (t.includes('ficha') || t.includes('fnrh') || t.includes('documento')) return 'badge';
    if (t.includes('pagamento') || t.includes('sinal') || t.includes('pix')) return 'payments';
    if (t.includes('reserva') || n.dados?.idreserva) return 'event_available';
    if (n.tipo === 'alerta') return 'error_outline';
    if (n.tipo === 'sucesso') return 'check_circle_outline';
    return 'notifications_none';
  }

  /** Tom de cor do avatar circular. */
  tom(n: Notificacao): TomNotificacao {
    if (n.tipo === 'alerta') return 'alerta';
    if (n.tipo === 'sucesso') return 'sucesso';
    if (n.dados?.idreserva) return 'reserva';
    return 'info';
  }

  /** Limpa pontuação duplicada ("provedor..") vinda de registros antigos. */
  limparTexto(s: string): string {
    return s.replace(/\.{2,}$/g, '.');
  }
}
