// Sino de notificações — estado do inbox no header.
//
// Padrão dos grandes sistemas (Courier/GitHub/Facebook):
//   badge = contagem persistida de não-lidas (server é a fonte da verdade),
//   o realtime solicita uma nova contagem autoritativa,
//   painel com histórico + read receipts (uma e "todas").

import { DestroyRef, Service, computed, effect, inject, signal, untracked } from '@angular/core';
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
  private readonly destroyRef = inject(DestroyRef);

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
  readonly carregandoMais = signal(false);
  readonly atualizando = signal(false);
  readonly marcandoTodas = signal(false);
  readonly erro = signal<'inicio' | 'mais' | 'atualizacao' | null>(null);
  readonly erroAcao = signal(false);
  private readonly cursor = signal<number | null>(null);
  readonly temMais = computed(() => this.cursor() !== null);

  /** Lista filtrada pela aba ativa. */
  readonly visiveis = computed(() => {
    if (this.escopoSessao() !== this.sessao()) return [];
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
  private timerAtualizar: ReturnType<typeof setTimeout> | null = null;
  private atualizacaoPendente = false;
  private geracao = 0;
  private seqContagem = 0;
  private readonly sessao = signal<string | null>(null);

  constructor() {
    this.destroyRef.onDestroy(() => {
      if (this.timerRing) clearTimeout(this.timerRing);
      if (this.timerAtualizar) clearTimeout(this.timerAtualizar);
      this.geracao++;
      this.seqContagem++;
    });
    effect(() => {
      const escopo = this.escopoSessao();
      untracked(() => {
        if (escopo === this.sessao()) return;
        this.sessao.set(escopo);
        this.seqContagem++;
        this.naoLidas.set(0);
        this.fecharPainel();
        this.filtro.set('todas');
        this.limparHistorico();
        if (escopo !== null) this.iniciar();
      });
    });

    let ultimoSeq = 0;
    effect(() => {
      const seq = this.rt.avisoSeq();
      if (seq === 0 || seq === ultimoSeq) return;
      ultimoSeq = seq;
      this.tocando.set(true);
      if (this.timerRing) clearTimeout(this.timerRing);
      this.timerRing = setTimeout(() => this.tocando.set(false), 1200);
      untracked(() => this.agendarAtualizacao());
    });

    // Reconciliar inserção, exclusão, mudança de leitura de outra aba ou resync.
    let ultimo = -1;
    effect(() => {
      const v = this.rt.mudanca('notificacao', 'notificacao_lida');
      if (ultimo >= 0 && v !== ultimo) untracked(() => this.agendarAtualizacao());
      ultimo = v;
    });
  }

  private agendarAtualizacao(): void {
    if (this.timerAtualizar) clearTimeout(this.timerAtualizar);
    this.timerAtualizar = setTimeout(() => {
      this.timerAtualizar = null;
      this.iniciar();
      if (this.aberto()) this.carregarInbox();
    }, 180);
  }

  private limparHistorico(): void {
    this.geracao++;
    this.atualizacaoPendente = false;
    this.inbox.set([]);
    this.cursor.set(null);
    this.carregando.set(false);
    this.carregandoMais.set(false);
    this.atualizando.set(false);
    this.marcandoTodas.set(false);
    this.erro.set(null);
    this.erroAcao.set(false);
  }

  /** A mesma conta pode receber um nível de acesso diferente ao renovar a sessão. */
  private escopoSessao(): string | null {
    const usuario = this.auth.user();
    return usuario ? `${usuario.id}:${usuario.nivel}` : null;
  }

  /** Contagem global, incluindo notificações ainda não carregadas no painel. */
  iniciar(): void {
    const escopo = this.escopoSessao();
    if (escopo === null) return;
    const seq = ++this.seqContagem;
    this.notificacoesApi.naoLidas().subscribe({
      next: (r) => {
        if (seq === this.seqContagem && this.escopoSessao() === escopo) this.naoLidas.set(r.total);
      },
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

  definirFiltro(filtro: FiltroNotificacao): void {
    if (filtro === this.filtro()) return;
    this.filtro.set(filtro);
    this.limparHistorico();
    this.carregarInbox();
  }

  private ocupado(): boolean {
    return this.carregando() || this.carregandoMais() || this.atualizando();
  }

  private vigente(geracao: number, escopo: string): boolean {
    return geracao === this.geracao && this.escopoSessao() === escopo;
  }

  private finalizarCarga(): void {
    this.carregando.set(false);
    this.carregandoMais.set(false);
    this.atualizando.set(false);
    if (this.atualizacaoPendente) {
      this.atualizacaoPendente = false;
      if (this.aberto()) this.carregarInbox();
    }
  }

  /** Atualiza o histórico sem apagar a lista ou perder o trecho já percorrido. */
  carregarInbox(): void {
    const escopo = this.escopoSessao();
    if (escopo === null) return;
    if (this.ocupado()) {
      this.atualizacaoPendente = true;
      return;
    }

    const geracao = this.geracao;
    const somenteNaoLidas = this.filtro() === 'nao_lidas';
    const limiteAnterior = this.inbox().at(-1)?.id ?? null;
    this.erro.set(null);
    this.carregando.set(limiteAnterior === null);
    this.atualizando.set(limiteAnterior !== null);
    const coletadas = new Map<number, Notificacao>();

    const buscar = (antesDe: number | null) => {
      this.notificacoesApi.historico(antesDe, somenteNaoLidas).subscribe({
        next: (p) => {
          if (!this.vigente(geracao, escopo)) return;
          p.items.forEach((n) => coletadas.set(n.id, n));
          if (
            p.proximo_cursor !== null &&
            limiteAnterior !== null &&
            p.proximo_cursor > limiteAnterior &&
            (antesDe === null || p.proximo_cursor < antesDe)
          ) {
            buscar(p.proximo_cursor);
            return;
          }
          const todas = [...coletadas.values()].sort((a, b) => b.id - a.id);
          const trecho = limiteAnterior === null ? todas : todas.filter((n) => n.id >= limiteAnterior);
          const preservarTrecho = trecho.length > 0 && trecho.length < todas.length;
          this.inbox.set(preservarTrecho ? trecho : todas);
          this.cursor.set(preservarTrecho ? (trecho.at(-1)?.id ?? null) : p.proximo_cursor);
          this.finalizarCarga();
        },
        error: () => {
          if (!this.vigente(geracao, escopo)) return;
          this.erro.set(limiteAnterior === null ? 'inicio' : 'atualizacao');
          this.finalizarCarga();
        },
      });
    };
    buscar(null);
  }

  carregarMais(): void {
    const escopo = this.escopoSessao();
    const cursor = this.cursor();
    if (escopo === null || cursor === null || this.ocupado()) return;
    const geracao = this.geracao;
    this.carregandoMais.set(true);
    this.erro.set(null);
    this.notificacoesApi.historico(cursor, this.filtro() === 'nao_lidas').subscribe({
      next: (p) => {
        if (!this.vigente(geracao, escopo)) return;
        this.inbox.update((itens) => {
          const unicas = new Map(itens.map((n) => [n.id, n]));
          p.items.forEach((n) => unicas.set(n.id, n));
          return [...unicas.values()].sort((a, b) => b.id - a.id);
        });
        this.cursor.set(p.proximo_cursor);
        this.finalizarCarga();
      },
      error: () => {
        if (!this.vigente(geracao, escopo)) return;
        this.erro.set('mais');
        this.finalizarCarga();
      },
    });
  }

  ler(n: Notificacao): void {
    const escopo = this.escopoSessao();
    if (n.lida || escopo === null) return;
    this.erroAcao.set(false);
    this.notificacoesApi.lerNotificacao(n.id).subscribe({
      next: () => {
        if (this.escopoSessao() !== escopo) return;
        this.inbox.update((l) => l.map((x) => (x.id === n.id ? { ...x, lida: true } : x)));
        this.agendarAtualizacao();
      },
      error: () => {
        if (this.escopoSessao() === escopo) this.erroAcao.set(true);
      },
    });
  }

  lerTodas(): void {
    const escopo = this.escopoSessao();
    if (this.naoLidas() === 0 || this.marcandoTodas() || escopo === null) return;
    this.marcandoTodas.set(true);
    this.erroAcao.set(false);
    this.notificacoesApi.lerTodasNotificacoes().subscribe({
      next: () => {
        if (this.escopoSessao() !== escopo) return;
        this.marcandoTodas.set(false);
        this.agendarAtualizacao();
      },
      error: () => {
        if (this.escopoSessao() !== escopo) return;
        this.marcandoTodas.set(false);
        this.erroAcao.set(true);
      },
    });
  }

  /** Remove do histórico (só admin — a linha é compartilhada). */
  excluir(n: Notificacao): void {
    const escopo = this.escopoSessao();
    if (!this.auth.isAdmin() || escopo === null) return;
    this.erroAcao.set(false);
    this.notificacoesApi.excluirNotificacao(n.id).subscribe({
      next: () => {
        if (this.escopoSessao() !== escopo) return;
        this.inbox.update((l) => l.filter((x) => x.id !== n.id));
        this.agendarAtualizacao();
      },
      error: () => {
        if (this.escopoSessao() === escopo) this.erroAcao.set(true);
      },
    });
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
