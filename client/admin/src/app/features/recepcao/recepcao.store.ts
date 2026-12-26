// Lógica e estado de recepcao — separada da camada de UI (recepcao.component.ts).
import { OnInit, computed, effect, inject, signal, Directive, DestroyRef } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { FormControl } from '@angular/forms';
import { ActivatedRoute, Router } from '@angular/router';
import { PageEvent } from '@angular/material/paginator';
import { debounceTime, distinctUntilChanged, fromEvent } from 'rxjs';
import { DOCUMENT } from '@angular/common';
import { CheckoutsConfirmadosService } from '@core/services/checkouts-confirmados.service';
import { AcomodacoesApi } from '@core/api/acomodacoes.api';
import { OperacaoApi } from '@core/api/operacao.api';
import { OperadorasApi } from '@core/api/operadoras.api';
import { ReservasApi } from '@core/api/reservas.api';
import { CmsApi } from '@core/api/cms.api';
import { Acomodacao, Grupo, GrupoUnidadeView } from '@core/models/catalogo.models';
import { Operadora } from '@core/models/comercial.models';
import { Bloqueio, MapaQuarto, ReservaResumo } from '@core/models/reservas.models';
import { StatusReserva } from '@core/models/comum.models';
import { NotifyService } from '@core/services/notify.service';
import { RealtimeService } from '@core/services/realtime.service';
import { TourService } from '@core/services/tour.service';
import { ConfirmService } from '@core/services/confirm.service';
import { AuthStore } from '@core/services/auth.store';
import { num } from '@core/utils/num.utils';
import { linkReserva, msgLinkReserva, whatsappUrl } from '@core/utils/link-pagamento.utils';
import { AcomodacaoCmsView } from '@core/models/cms.models';
import { reservaColunas } from '@shared/data-grid/reserva-colunas';

const DIA_MS = 86_400_000;
type AbaRecepcao = 'turno' | 'reservas' | 'pagamentos' | 'grupos';

/** Recepção — front desk operacional: fluxo do dia + mapa de quartos em tempo real. */
@Directive()
export abstract class RecepcaoStore implements OnInit {
  private readonly reservasApi = inject(ReservasApi);
  private readonly operacaoApi = inject(OperacaoApi);
  private readonly acomodacoesApi = inject(AcomodacoesApi);
  private readonly cmsApi = inject(CmsApi);
  private readonly operadorasApi = inject(OperadorasApi);
  private readonly notify = inject(NotifyService);
  private readonly tour = inject(TourService);
  private readonly router = inject(Router);
  private readonly route = inject(ActivatedRoute);
  private readonly confirm = inject(ConfirmService);
  protected readonly auth = inject(AuthStore);
  // Espelha a visibilidade do menu principal; os atalhos não concedem acesso extra.
  protected readonly atalhosTurno = computed(() =>
    [
      { rota: '/operacao', rotulo: 'Sistema de Operação', icone: 'engineering', admin: true },
      { rota: '/suprimentos', rotulo: 'Suprimentos', icone: 'inventory_2' },
      { rota: '/operadoras', rotulo: 'Operadoras', icone: 'handshake' },
      { rota: '/contratos', rotulo: 'Contratos', icone: 'corporate_fare' },
      { rota: '/comunicacao', rotulo: 'Comunicação', icone: 'forum', admin: true },
    ].filter((atalho) => !atalho.admin || this.auth.isAdmin()),
  );
  protected readonly rt = inject(RealtimeService);
  private readonly destroyRef = inject(DestroyRef);
  private readonly checkoutsConfirmados = inject(CheckoutsConfirmadosService);
  private readonly documento = inject(DOCUMENT);

  // getter (não campo): a recepção fica aberta o turno todo — após a
  // meia-noite, painel/atalhos/saídas precisam seguir o novo dia.
  protected get hoje(): Date {
    return new Date();
  }
  protected readonly chegadas = signal<ReservaResumo[]>([]);
  private readonly naCasaRecebidos = signal<ReservaResumo[]>([]);
  protected readonly naCasa = computed(() => {
    const ids = this.checkoutsConfirmados.ids();
    return this.naCasaRecebidos().filter(r => r.status === 'i' && !ids.has(r.id));
  });
  protected readonly saidas = computed(() => {
    const hoje = this.isoLocal(this.hoje);
    return this.naCasa().filter(r => r.saidaprevista <= hoje)
      .sort((a, b) => a.saidaprevista.localeCompare(b.saidaprevista));
  });
  protected readonly mapa = signal<MapaQuarto[]>([]);
  protected readonly bloqueios = signal<Bloqueio[]>([]);
  protected readonly bloqueiosProntos = signal(false);
  protected readonly erroBloqueios = signal(false);
  protected readonly bloqueioAlvo = signal<MapaQuarto | null>(null);
  protected readonly salvandoBloq = signal(false);
  protected bInicio = '';
  protected bFim = '';
  protected bMot = '';

  protected readonly aguardando = signal<number | null>(null);
  protected readonly carregando = signal(true);
  protected readonly erroTurno = signal(false);
  protected readonly atualizandoTurno = signal(false);
  protected readonly turnoJaCarregado = signal(false);
  protected readonly abas: { id: AbaRecepcao; rotulo: string; icone: string }[] = [
    { id: 'turno', rotulo: 'Turno', icone: 'room_service' },
    { id: 'reservas', rotulo: 'Reservas', icone: 'event_note' },
    { id: 'pagamentos', rotulo: 'Pagamentos', icone: 'payments' },
    { id: 'grupos', rotulo: 'Grupos', icone: 'groups' },
  ];
  protected readonly aba = signal<AbaRecepcao>('turno');
  protected readonly pagamentosVisitados = signal(false);

  selecionarAba(aba: AbaRecepcao): void {
    this.aba.set(aba);
    if (aba === 'pagamentos') this.pagamentosVisitados.set(true);
    if (aba === 'reservas') this.recarregar();
    if (aba === 'grupos') this.carregarGrupos();
  }

  // ---- detalhe da reserva embutido (rota-filha recepcao/reserva/:id) ----
  /** Painel lateral aberto — o router-outlet do drawer liga/desliga este flag. */
  protected readonly resPainelAberto = signal(false);
  /** aria-label do drawer — cada rota-filha pode expor `painelTitulo`. */
  protected readonly resPainelRotulo = signal('Detalhe da reserva');

  /** Outlet ativou uma rota-filha — abre o drawer e rotula conforme o conteúdo. */
  aoAtivarPainel(instancia: unknown): void {
    if ((instancia as { painelProprio?: boolean } | null)?.painelProprio) {
      this.resPainelAberto.set(false);
      return;
    }
    this.resPainelAberto.set(true);
    this.resPainelRotulo.set(
      (instancia as { painelTitulo?: string } | null)?.painelTitulo ??
        'Detalhe da reserva',
    );
  }

  /** Abre o detalhe embutido (rota-filha) — usado por grid, saídas e na casa. */
  abrirReserva(id: number): void {
    void this.router.navigate(['reserva', id], { relativeTo: this.route });
  }

  /** Abre o orçamento embutido (rota-filha recepcao/orcamento) como bottom sheet. */
  abrirOrcamento(): void {
    void this.router.navigate(['orcamento'], { relativeTo: this.route });
  }

  /** Fecha o painel voltando para a rota-mãe (/recepcao). */
  fecharReserva(): void {
    void this.router.navigate(['/recepcao'], { replaceUrl: true });
  }

  /** O detalhe saiu do outlet — ao fechar, sincroniza quadro e lista. */
  aoSairDetalhe(): void {
    if (!this.resPainelAberto()) return;
    this.resPainelAberto.set(false);
    this.carregar(false);
    if (this.aba() === 'reservas') this.carregarLista();
  }
  // ---- central de reservas (unificada na recepção) ------------------------------
  protected readonly items = signal<ReservaResumo[]>([]);

  // -- AG Grid (mesma linha visual da lista de /reservas) ----------------------
  protected readonly colunas = reservaColunas({
    iniciais: (n) => this.iniciais(n),
    noites: (r) => this.noites(r),
    emCurso: (r) => this.emCurso(r),
    chegaHoje: (r) => this.chegaHoje(r),
    st: (s) => this.st(s),
    abrir: (r) => this.abrirReserva(r.id),
    acoes: (r) => [
      ...(this.chegaHoje(r)
        ? [
            {
              icone: 'key',
              titulo: 'Fazer check-in',
              classe: 'ok',
              onClick: (x: ReservaResumo) => this.checkin(x),
            },
          ]
        : []),
      ...(this.auth.isAdmin() && (r.status === 'p' || r.status === 'c')
        ? [
            {
              icone: 'delete',
              titulo: 'Excluir',
              classe: 'perigo',
              onClick: (x: ReservaResumo) => void this.excluir(x),
            },
          ]
        : []),
    ],
  });
  protected readonly total = signal(0);
  protected readonly pagina = signal(1);
  protected readonly carregandoLista = signal(true);
  protected readonly erroListaReservas = signal(false);
  protected readonly fBusca = new FormControl('', { nonNullable: true });
  protected readonly buscaFoco = signal(false);
  protected readonly fStatus = signal<StatusReserva | ''>('');
  protected readonly statusFiltro: { id: StatusReserva | ''; rotulo: string }[] = [
    { id: '', rotulo: 'Todas' },
    { id: 'p', rotulo: 'Pendente' },
    { id: 'i', rotulo: 'Hospedado' },
    { id: 'f', rotulo: 'Finalizado' },
    { id: 'c', rotulo: 'Cancelada' },
  ];
  protected readonly modalNova = signal(false);
  protected readonly internacionaisAberto = signal(false);
  protected readonly seedNova = signal<{
    idacomodacao: number;
    entrada: string;
    saida: string;
  } | null>(null);
  protected get hojeIso(): string {
    return this.isoLocal(this.hoje);
  }
  /** Filtro de período da lista — inputs `date` nativos (mesmo padrão do modal de bloqueio). */
  protected fInicio = '';
  protected fFim = '';
  /** Saída prevista exata — preenchida pelo atalho "Saídas hoje". */
  protected fSaidaAte = '';

  // ---- grupos / eventos ---------------------------------------------------------
  protected readonly grupos = signal<Grupo[]>([]);
  protected readonly novoGrupoAberto = signal(false);
  protected readonly rooming = signal<GrupoUnidadeView[]>([]);
  protected readonly roomingAberto = signal<number | null>(null);
  protected readonly salvandoGrupo = signal(false);
  protected readonly gSel = signal<Set<number>>(new Set());
  protected readonly acomodacoes = signal<Acomodacao[]>([]);
  protected gNome = '';
  protected gContato = '';
  protected gInicio = '';
  protected gFim = '';
  protected gBloquear = true;
  protected readonly operadoras = signal<Operadora[]>([]);
  protected readonly gOperadoraId = signal<number | null>(null);
  protected readonly novaEmpresa = signal(false);
  protected readonly salvandoEmpresa = signal(false);
  protected novaEmpresaNome = '';
  private readonly STATUS: Record<StatusReserva, { rotulo: string; bg: string; fg: string }> = {
    p: { rotulo: 'Pendente', bg: '#fff1dd', fg: '#784916' },
    i: { rotulo: 'Hospedado', bg: '#e7f3ed', fg: '#215747' },
    f: { rotulo: 'Finalizado', bg: '#eef2f5', fg: '#40525d' },
    c: { rotulo: 'Cancelada', bg: '#faeded', fg: '#773838' },
  };

  protected readonly quartosTurno = computed(() => {
    const quartos = [...this.mapa()].sort((a, b) => a.numero - b.numero);
    const disponiveis = quartos.filter(q =>
      (q.status_hoje === null || q.status_hoje === 'l') && q.idreserva_hoje === null &&
      !q.bloqueado && !q.limpeza_pendente && !q.manut_aberta
    );
    const ocupados = quartos.filter(q => q.status_hoje === 'i');
    return { disponiveis, ocupados };
  });
  protected readonly ocupados = computed(() => this.quartosTurno().ocupados.length);

  reservarQuartoHoje(idacomodacao: number): void {
    const saida = new Date(this.hoje);
    saida.setDate(saida.getDate() + 1);
    this.abrirNovaReserva({ idacomodacao, entrada: this.hojeIso, saida: this.isoLocal(saida) });
  }
  protected readonly ocupacao = computed(() => {
    const total = this.mapa().length;
    return total ? Math.round((this.ocupados() / total) * 100) : 0;
  });
  protected readonly limpezaPend = computed(
    () => this.mapa().filter((q) => q.limpeza_pendente > 0).length,
  );
  protected readonly manutAberta = computed(
    () => this.mapa().filter((q) => q.manut_aberta > 0).length,
  );
  protected readonly emAtencao = computed(
    () => this.mapa().filter((q) => q.limpeza_pendente > 0 || q.manut_aberta > 0).length,
  );
  protected readonly totalHospedes = computed(
    () => this.naCasa().reduce((total, r) => total + r.quantidade_hospedes, 0),
  );

  /** Contexto publicado na presença: modal de nova reserva/bloqueio + quarto.
   *  Colegas veem "Fulano criando reserva no Quarto 05" antes de operar o mesmo quarto. */
  protected readonly contextoTela = computed(() => {
    const b = this.bloqueioAlvo();
    if (b) return `bloqueio/${b.id}`;
    if (this.modalNova()) {
      const seed = this.seedNova();
      return seed?.idacomodacao ? `nova/${seed.idacomodacao}` : 'nova';
    }
    return '';
  });

  /** Colegas com a recepção aberta — presença contextual (exclui o próprio). */
  protected readonly colegasRecepcao = computed(() => {
    const meu = String(this.auth.user()?.id ?? '');
    return this.rt
      .presentes()
      .filter((p) => p.id !== meu && (p.tela ?? '').startsWith('/recepcao'))
      .map((p) => {
        const partes = (p.tela ?? '').split('/');
        const acao = partes[2];
        const quarto = this.mapa().find((q) => q.id === Number(partes[3] ?? 0))?.nome;
        let rotulo = 'na recepção';
        if (acao === 'nova')
          rotulo = quarto ? `criando reserva no ${quarto}` : 'criando uma reserva';
        else if (acao === 'bloqueio')
          rotulo = quarto ? `bloqueando o ${quarto}` : 'bloqueando um quarto';
        return { nome: p.nome, rotulo };
      });
  });

  constructor() {
    this.destroyRef.onDestroy(() => {
      if (this.rtTimer) clearTimeout(this.rtTimer);
    });
    let ultimo = -1;
    let ultimosBloqueios = -1;
    effect(() => {
      // limpeza/manutenção alimentam os chips do mapa — sem elas o quadro
      // só refresca no F5 (mesmo conjunto do dashboard).
      const v = this.rt.mudanca(
        'reserva',
        'consumo',
        'acomodacao',
        'bloqueio',
        'governanca_tarefa',
        'manutencao_ordem',
      );
      const bloqueios = this.rt.mudanca('bloqueio', 'acomodacao');
      const bloqueiosMudaram = ultimosBloqueios >= 0 && bloqueios !== ultimosBloqueios;
      ultimosBloqueios = bloqueios;
      if (ultimo < 0) {
        ultimo = v;
        return;
      }
      if (v !== ultimo) {
        ultimo = v;
        // debounce — rajada de deltas (check-in + consumo + tarefa do mesmo
        // hóspede) vira 1 ciclo de reload em vez de um por tabela.
        this.agendarRecarga(bloqueiosMudaram);
      }
    });
    // Presença contextual — publica modal aberto + quarto; a rota volta a
    // ser só "/recepcao" quando tudo fecha (o push de navegação cobre saídas).
    let ctxAnterior: string | null = null;
    effect(() => {
      const ctx = this.contextoTela();
      const tela = ctx ? `/recepcao/${ctx}` : '/recepcao';
      if (tela !== ctxAnterior) {
        ctxAnterior = tela;
        this.rt.tela(tela);
      }
    });
    this.checkoutsConfirmados.confirmado$.pipe(takeUntilDestroyed(this.destroyRef)).subscribe(() => {
      this.carregar(false);
      if (this.aba() === 'reservas') this.carregarLista();
    });
    fromEvent(this.documento, 'visibilitychange').pipe(takeUntilDestroyed(this.destroyRef)).subscribe(() => {
      if (this.documento.visibilityState === 'visible') this.carregar(false);
    });
    this.fBusca.valueChanges
      .pipe(debounceTime(300), distinctUntilChanged(), takeUntilDestroyed(this.destroyRef))
      .subscribe(() => this.recarregar());
  }

  ngOnInit(): void {
    this.carregar();
  }

  // sequenciais — resposta de um carregar() mais antigo não sobrescreve
  // a leitura mais nova (rajada de deltas realtime dispara várias).
  private seqPainel = 0;
  private seqLista = 0;

  /** Debounce do realtime — deltas em rajada viram 1 ciclo de recarga. */
  private rtTimer: ReturnType<typeof setTimeout> | null = null;

  private atualizarBloqueiosNoRealtime = false;
  private agendarRecarga(bloqueiosMudaram: boolean): void {
    this.atualizarBloqueiosNoRealtime ||= bloqueiosMudaram;
    if (this.rtTimer) clearTimeout(this.rtTimer);
    this.rtTimer = setTimeout(() => {
      this.rtTimer = null;
      const bloqueios = this.atualizarBloqueiosNoRealtime;
      this.atualizarBloqueiosNoRealtime = false;
      this.carregar(bloqueios);
      if (this.aba() === 'reservas') this.carregarLista();
    }, 400);
  }

  carregar(atualizarBloqueios = true): void {
    this.carregando.set(!this.turnoJaCarregado());
    this.atualizandoTurno.set(this.turnoJaCarregado());
    this.erroTurno.set(false);
    const seq = ++this.seqPainel;
    // Data local (não UTC): toISOString vira o dia às 21h no horário de
    // Brasília — a recepção via chegadas do dia errado no turno da noite.
    const d = this.hoje;
    const hoje = this.isoLocal(d);
    // 1 request consolidada — backend resolve as 3 leituras em paralelo.
    this.reservasApi.painelRecepcao(hoje).pipe(takeUntilDestroyed(this.destroyRef)).subscribe({
      next: (p) => {
        if (seq !== this.seqPainel) return;
        this.chegadas.set([...p.chegadas].sort((a, b) => a.entradaprevista.localeCompare(b.entradaprevista)));
        this.naCasaRecebidos.set(p.na_casa);
        this.mapa.set(p.mapa);
        this.turnoJaCarregado.set(true);
        this.atualizandoTurno.set(false);
        this.carregando.set(false);
      },
      error: (e) => {
        if (seq !== this.seqPainel) return;
        this.erroTurno.set(true);
        this.atualizandoTurno.set(false);
        this.carregando.set(false);
        if (!this.turnoJaCarregado()) this.notify.erro(e);
      },
    });
    if (atualizarBloqueios) this.carregarBloqueios();
  }

  private seqBloqueios = 0;
  protected carregarBloqueios(): void {
    const seq = ++this.seqBloqueios;
    this.erroBloqueios.set(false);
    this.reservasApi.bloqueios().pipe(takeUntilDestroyed(this.destroyRef)).subscribe({
      next: (b) => {
        if (seq !== this.seqBloqueios) return;
        this.bloqueios.set(b);
        this.bloqueiosProntos.set(true);
      },
      error: () => {
        if (seq === this.seqBloqueios) this.erroBloqueios.set(true);
      },
    });
  }

  // ---- central de reservas ------------------------------------------------------

  carregarLista(): void {
    this.carregandoLista.set(true);
    this.erroListaReservas.set(false);
    const seq = ++this.seqLista;
    this.reservasApi
      .listarReservas({
        busca: this.fBusca.value?.trim() || null,
        status: this.fStatus() || null,
        inicio: this.fInicio || null,
        fim: this.fFim || null,
        saidaAte: this.fSaidaAte || null,
        page: this.pagina(),
        porPagina: 10,
        agruparEstadia: true,
      })
      .subscribe({
        next: (p) => {
          if (seq !== this.seqLista) return;
          this.items.set(p.items);
          this.total.set(p.total);
          this.carregandoLista.set(false);
        },
        error: (e) => {
          if (seq !== this.seqLista) return;
          this.erroListaReservas.set(true);
          this.carregandoLista.set(false);
          this.notify.erro(e);
        },
      });
  }

  recarregar(): void {
    this.pagina.set(1);
    this.carregarLista();
  }

  mudouPagina(e: PageEvent): void {
    this.pagina.set(e.pageIndex + 1);
    this.carregarLista();
  }

  filtrarStatus(s: StatusReserva | ''): void {
    this.fStatus.set(s);
    this.fSaidaAte = '';
    this.recarregar();
  }

  /** Range manual de datas — substitui o filtro exato de saída do atalho. */
  mudouRange(): void {
    this.fSaidaAte = '';
    this.recarregar();
  }

  limparRange(): void {
    this.fInicio = '';
    this.fFim = '';
    this.fSaidaAte = '';
    this.recarregar();
  }

  rangeAtiva(): boolean {
    return !!(this.fInicio || this.fFim || this.fSaidaAte);
  }

  temFiltro(): boolean {
    return !!this.fBusca.value?.trim() || !!this.fStatus() || this.rangeAtiva();
  }

  /** Atalhos dos cartões de KPI — aplicam o filtro correspondente na lista. */
  atalho(k: 'chegadas' | 'saidas' | 'hospedados' | 'pendentes'): void {
    this.fBusca.setValue('', { emitEvent: false });
    this.fSaidaAte = '';
    if (k === 'chegadas') {
      // mesmo conjunto do painel: pendentes cuja estadia cobre hoje
      this.fStatus.set('p');
      this.fInicio = this.hojeIso;
      this.fFim = this.hojeIso;
    } else if (k === 'saidas') {
      // mesmo conjunto do card: saída prevista hoje ou vencida — check-out
      // não processado continua pendente até ser resolvido na recepção.
      this.fStatus.set('i');
      this.fInicio = '';
      this.fFim = '';
      this.fSaidaAte = this.hojeIso;
    } else {
      this.fStatus.set(k === 'hospedados' ? 'i' : 'p');
      this.fInicio = '';
      this.fFim = '';
    }
    this.selecionarAba('reservas');
    document.getElementById('fd-aba-reservas')?.focus();
  }

  // ---- grupos / eventos ---------------------------------------------------------

  carregarGrupos(): void {
    this.reservasApi.grupos().subscribe({
      next: (g) => this.grupos.set(g),
      error: (e) => this.notify.erro(e),
    });
    this.operadorasApi.listarOperadoras().subscribe({
      next: (l) =>
        this.operadoras.set(
          l.filter((o) => o.ativa).sort((a, b) => a.nome.localeCompare(b.nome, 'pt-BR')),
        ),
      error: (e) => this.notify.erro(e),
    });
    if (!this.acomodacoes().length) {
      this.acomodacoesApi.listarAcomodacoes(1, 200, true).subscribe({
        next: (p) => this.acomodacoes.set(p.items),
        error: (e) => this.notify.erro(e),
      });
    }
  }

  toggleUnidade(id: number): void {
    this.gSel.update((s) => {
      const n = new Set(s);
      if (n.has(id)) n.delete(id);
      else n.add(id);
      return n;
    });
  }

  selecionarOperadora(v: string): void {
    this.gOperadoraId.set(v === '' ? null : +v);
  }

  /** Cadastro rápido de agência/empresa de turismo sem sair da recepção — sem extranet. */
  criarEmpresaRapida(): void {
    const nome = this.novaEmpresaNome.trim();
    if (nome.length < 2) {
      this.notify.aviso('Informe o nome da empresa.');
      return;
    }
    this.salvandoEmpresa.set(true);
    this.operadorasApi.criarOperadora({ nome }).subscribe({
      next: (r) => {
        this.salvandoEmpresa.set(false);
        this.operadoras.update((l) =>
          [...l, r.operadora].sort((a, b) => a.nome.localeCompare(b.nome, 'pt-BR')),
        );
        this.gOperadoraId.set(r.operadora.id);
        this.novaEmpresaNome = '';
        this.novaEmpresa.set(false);
        this.notify.ok(`Empresa "${r.operadora.nome}" cadastrada e selecionada.`);
      },
      error: (e) => {
        this.salvandoEmpresa.set(false);
        this.notify.erro(e);
      },
    });
  }

  criarGrupo(): void {
    if (!this.gNome.trim() || !this.gInicio || !this.gFim || this.gSel().size === 0) {
      this.notify.aviso('Nome, período e ao menos uma unidade são obrigatórios.');
      return;
    }
    // daterange(inicio,fim) vazio quando iguais — mesma regra do bloqueio.
    if (this.gFim <= this.gInicio) {
      this.notify.aviso('O fim do período do grupo deve ser após o início.');
      return;
    }
    this.salvandoGrupo.set(true);
    this.reservasApi
      .criarGrupo({
        nome: this.gNome.trim(),
        contato: this.gContato.trim() || null,
        idoperadora: this.gOperadoraId(),
        inicio: this.gInicio,
        fim: this.gFim,
        unidades: [...this.gSel()],
        bloquear: this.gBloquear,
      })
      .subscribe({
        next: () => {
          this.salvandoGrupo.set(false);
          this.gNome = '';
          this.gContato = '';
          this.gOperadoraId.set(null);
          this.gInicio = '';
          this.gFim = '';
          this.gSel.set(new Set());
          this.novoGrupoAberto.set(false);
          this.notify.ok('Grupo criado.');
          this.carregarGrupos();
          this.carregar();
        },
        error: (e) => {
          this.salvandoGrupo.set(false);
          this.notify.erro(e);
        },
      });
  }

  toggleRooming(id: number): void {
    if (this.roomingAberto() === id) {
      this.roomingAberto.set(null);
      return;
    }
    this.roomingAberto.set(id);
    this.reservasApi.grupoUnidades(id).subscribe({
      next: (u) => this.rooming.set(u),
      error: (e) => {
        this.rooming.set([]);
        this.notify.erro(e);
      },
    });
  }

  async removerGrupo(g: Grupo): Promise<void> {
    const ok = await this.confirm.perguntar(
      `Remover o grupo '${g.nome}'? Os bloqueios vinculados são liberados; reservas permanecem.`,
      { titulo: 'Remover grupo', confirmar: 'Remover' },
    );
    if (!ok) return;
    this.reservasApi.removerGrupo(g.id).subscribe({
      next: () => {
        this.notify.ok('Grupo removido.');
        this.carregarGrupos();
        this.carregar();
      },
      error: (e) => this.notify.erro(e),
    });
  }

  novaReserva(): void {
    this.seedNova.set(null);
    this.modalNova.set(true);
  }

  reservaCriada(): void {
    this.modalNova.set(false);
    this.seedNova.set(null);
    this.notify.ok('Reserva criada.');
    this.carregar();
    this.carregarLista();
  }

  fecharNova(): void {
    this.modalNova.set(false);
    this.seedNova.set(null);
  }

  async excluir(r: ReservaResumo): Promise<void> {
    const ok = await this.confirm.perguntar(
      `Excluir a reserva Nº${r.id} de ${r.cliente_nome}? A conta de consumo vinculada também será removida.`,
      { titulo: 'Excluir reserva', confirmar: 'Excluir' },
    );
    if (!ok) return;
    this.reservasApi.excluirReserva(r.id).subscribe({
      next: () => {
        this.notify.ok('Reserva excluída.');
        this.carregar();
        this.carregarLista();
      },
      error: (e) => this.notify.erro(e),
    });
  }

  /** Bloqueio vigente do quarto (para desbloquear direto do card). */
  bloqueioDe(q: MapaQuarto): Bloqueio | undefined {
    // prefere o vigente: a lista pode trazer bloqueios futuros/encerrados
    // hoje, e sobreposições tornariam o "primeiro por início" arbitrário.
    const doQuarto = this.bloqueios().filter((b) => b.idacomodacao === q.id);
    return (
      doQuarto.find((b) => b.inicio <= this.hojeIso && this.hojeIso < b.fim) ?? doQuarto[0]
    );
  }

  /** Abre o modal de bloqueio com a semana corrente pré-preenchida. */
  abrirBloqueio(q: MapaQuarto, ev?: Event): void {
    ev?.stopPropagation();
    this.bInicio = this.isoLocal(this.hoje);
    const fim = new Date(this.hoje);
    fim.setDate(fim.getDate() + 7);
    this.bFim = this.isoLocal(fim);
    this.bMot = '';
    this.bloqueioAlvo.set(q);
  }

  salvarBloqueio(): void {
    const alvo = this.bloqueioAlvo();
    if (
      !alvo ||
      !this.bInicio ||
      !this.bFim ||
      this.bFim <= this.bInicio ||
      this.bMot.trim().length < 3
    )
      return;
    this.salvandoBloq.set(true);
    this.reservasApi.bloquear(alvo.id, this.bInicio, this.bFim, this.bMot.trim()).subscribe({
      next: () => {
        this.salvandoBloq.set(false);
        this.bloqueioAlvo.set(null);
        this.notify.ok(`${alvo.nome} bloqueado.`);
        this.carregar();
      },
      error: (e) => {
        this.salvandoBloq.set(false);
        this.notify.erro(e);
      },
    });
  }

  async desbloquearQuarto(q: MapaQuarto, ev?: Event): Promise<void> {
    ev?.stopPropagation();
    const b = this.bloqueioDe(q);
    if (!b) return;
    const ok = await this.confirm.perguntar(
      `Desbloquear ${q.nome} (${b.motivo})? O período volta à venda.`,
      { titulo: 'Desbloquear quarto', confirmar: 'Desbloquear' },
    );
    if (!ok) return;
    this.reservasApi.desbloquear(b.id).subscribe({
      next: () => {
        this.notify.ok(`${q.nome} desbloqueado.`);
        this.carregar();
      },
      error: (e) => this.notify.erro(e),
    });
  }

  // ---- link de reserva pré-preenchido (o hóspede reserva sozinho) ----
  protected readonly modalLinkRes = signal(false);
  protected readonly cmsQuartos = signal<AcomodacaoCmsView[]>([]);
  private cmsCarregado = false;
  /** 0 = o hóspede escolhe o quarto no site (padrão — igual /reservar). */
  protected readonly lkIdacom = signal(0);

  /** Modal "Link de reserva" — /reservar com suite opcional; datas e
   *  hóspedes são sempre decisão do hóspede no site. */
  abrirLinkReserva(): void {
    // flag só no sucesso — falha não bloqueia a próxima tentativa.
    if (!this.cmsCarregado) {
      this.cmsApi.listarCms().subscribe({
        next: (l) => {
          this.cmsCarregado = true;
          this.cmsQuartos.set(l.filter((a) => a.cms?.status === 'publicado'));
        },
        error: () => this.notify.aviso('Não foi possível carregar os quartos do site.'),
      });
    }
    this.modalLinkRes.set(true);
  }

  protected readonly linkResSel = computed(
    () => this.cmsQuartos().find((a) => a.id === this.lkIdacom()) ?? null,
  );

  protected readonly linkResUrl = computed(() =>
    linkReserva({ slug: this.linkResSel()?.cms?.slug ?? undefined }),
  );

  async copiarLinkRes(): Promise<void> {
    const url = this.linkResUrl();
    if (!url) return;
    try {
      await navigator.clipboard.writeText(url);
      this.notify.ok('Link de reserva copiado.');
    } catch {
      this.notify.aviso('Não foi possível copiar — selecione e copie manualmente.');
    }
  }

  waLinkRes(): void {
    const sel = this.linkResSel();
    const url = this.linkResUrl();
    if (!url) return;
    const wa = whatsappUrl(
      null,
      msgLinkReserva({
        acomodacao: sel ? `${sel.nome} Nº${sel.numero}` : 'o quarto que preferir',
        url,
      }),
    );
    window.open(wa, '_blank', 'noopener');
  }

  /** Chip de manutenção leva ao módulo com a OS filtrada por lá. */
  irManutencao(ev?: Event): void {
    ev?.stopPropagation();
    void this.router.navigate(['/operacao/manutencao']);
  }

  /** Conclui a tarefa de limpeza de hoje do quarto, direto no mapa. */
  marcarLimpa(q: MapaQuarto, ev?: Event): void {
    ev?.stopPropagation();
    if (!q.idtarefa_limpeza) return;
    this.operacaoApi.govStatus(q.idtarefa_limpeza, 'concluida').subscribe({
      next: () => {
        this.notify.ok(`Limpeza de ${q.nome} concluída.`);
        this.carregar();
      },
      error: (e) => this.notify.erro(e),
    });
  }

  checkin(r: ReservaResumo): void {
    this.aguardando.set(r.id);
    this.reservasApi.checkin(r.id, null, null).subscribe({
      next: () => {
        this.aguardando.set(null);
        this.notify.ok(`Check-in de ${r.cliente_nome} realizado.`);
        this.chegadas.update(xs => xs.filter(x => x.id !== r.id));
        this.naCasaRecebidos.update(xs => [...xs.filter(x => x.id !== r.id), { ...r, status: 'i' }]);
        this.carregar();
        this.carregarLista();
      },
      error: (e) => {
        this.aguardando.set(null);
        this.notify.erro(e);
      },
    });
  }

  /** Ação operacional emitida pelo calendário unificado (rótulo da linha do quarto). */
  acaoQuarto(e: {
    q: MapaQuarto;
    acao: 'bloquear' | 'desbloquear' | 'limpar' | 'manut';
  }): void {
    switch (e.acao) {
      case 'bloquear':
        this.abrirBloqueio(e.q);
        break;
      case 'desbloquear':
        void this.desbloquearQuarto(e.q);
        break;
      case 'limpar':
        this.marcarLimpa(e.q);
        break;
      case 'manut':
        this.irManutencao();
        break;
    }
  }

  /** KPI "Em atenção" leva ao calendário unificado (status por quarto/dia). */
  rolarParaTape(): void {
    const mapa = document.getElementById('tape');
    mapa?.focus({ preventScroll: true });
    mapa?.scrollIntoView({
      behavior: window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 'instant' : 'smooth',
      block: 'start',
    });
  }

  /** Célula vazia do tape chart ou quarto livre → walk-in, sem sair da tela. */
  abrirNovaReserva(seed: { idacomodacao: number; entrada: string; saida: string }): void {
    this.seedNova.set(seed);
    this.modalNova.set(true);
  }

  private isoLocal(d: Date): string {
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
  }

  st(s: StatusReserva): { rotulo: string; bg: string; fg: string } {
    return this.STATUS[s];
  }

  parseDia(s: string): Date {
    const [y, m, d] = s.slice(0, 10).split('-').map(Number);
    return new Date(y, m - 1, d);
  }

  noites(r: ReservaResumo): number {
    return this.diarias(r);
  }

  emCurso(r: ReservaResumo): boolean {
    const ini = r.entradaprevista.slice(0, 10);
    const fim = r.saidaprevista.slice(0, 10);
    // fim >= hoje: quem sai hoje ainda está na casa durante o dia.
    return r.status === 'i' && ini <= this.hojeIso && fim >= this.hojeIso;
  }

  chegaHoje(r: ReservaResumo): boolean {
    // mesmo critério da coluna Chegadas e do tape chart: chega hoje ou está
    // atrasado — pendente que chegou ontem continua precisando de check-in.
    return (
      r.status === 'p' &&
      r.entradaprevista.slice(0, 10) <= this.hojeIso &&
      this.hojeIso < r.saidaprevista.slice(0, 10)
    );
  }

  protected readonly num = num;

  iniciais(nome: string): string {
    const p = nome.trim().split(/\s+/).filter(Boolean);
    return ((p[0]?.[0] ?? '') + (p.length > 1 ? p[p.length - 1][0] : '')).toUpperCase() || '?';
  }

  diarias(r: ReservaResumo): number {
    const ini = new Date(r.entradaprevista + 'T12:00:00');
    const fim = new Date(r.saidaprevista + 'T12:00:00');
    return Math.max(1, Math.round((fim.getTime() - ini.getTime()) / DIA_MS));
  }

  iniciarTour(): void {
    this.selecionarAba('turno');
    this.tour.iniciar([
      {
        element: '#tour-abas',
        popover: {
          title: 'Áreas da recepção',
          description: 'Use Turno para atender os hóspedes e consultar o mapa. As outras abas dão acesso à consulta de reservas, pagamentos online e grupos.',
        },
      },
      {
        element: '#tour-turno',
        popover: {
          title: 'Fila do turno',
          description: 'As entradas e saídas em atraso aparecem primeiro. Clique no nome para abrir a reserva ou em Check-out para conferir a conta.',
          side: 'top',
        },
      },
      {
        element: '#tape',
        popover: {
          title: 'Mapa de acomodações',
          description:
            'Veja a ocupação por quarto e dia. Arraste uma reserva pendente para mover a estadia ou arraste as pontas para ajustar as datas.',
          side: 'top',
        },
      },
    ]);
  }
}
