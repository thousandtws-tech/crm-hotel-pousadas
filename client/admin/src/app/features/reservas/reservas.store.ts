// Lógica e estado de reservas — separada da camada de UI (reservas.component.ts).
// O componente herda os membros; templates e comportamento não mudam.
import { computed, inject, effect } from '@angular/core';
import { FormBuilder } from '@angular/forms';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { FormControl } from '@angular/forms';
import { debounceTime, distinctUntilChanged } from 'rxjs';
import { PageEvent } from '@angular/material/paginator';
import { ActivatedRoute, Router } from '@angular/router';
import { AcomodacoesApi } from '@core/api/acomodacoes.api';
import { OperacaoApi } from '@core/api/operacao.api';
import { ReservasApi } from '@core/api/reservas.api';
import { num } from '@core/utils/num.utils';
import { Acomodacao, Grupo, GrupoUnidadeView } from '@core/models/catalogo.models';
import { StatusReserva } from '@core/models/comum.models';
import { Bloqueio, MapaQuarto, ReservaResumo } from '@core/models/reservas.models';
import { ConfirmService } from '@core/services/confirm.service';
import { NotifyService } from '@core/services/notify.service';
import { RealtimeService } from '@core/services/realtime.service';
import { AuthStore } from '@core/services/auth.store';
import { TourService } from '@core/services/tour.service';
import { reservaColunas } from '@shared/data-grid/reserva-colunas';

const DIA_MS = 86_400_000;

type Visao = 'lista' | 'cal' | 'mapa' | 'grupos';

/** Reservas — central de reservas com 4 visões: lista, calendário, mapa e grupos. */
import { patchState, signalStore, withComputed, withHooks, withMethods, withProps, withState } from '@ngrx/signals';

interface ReservasState {
  modalNova: boolean;
  items: ReservaResumo[];
  total: number;
  pagina: number;
  carregando: boolean;
  aguardando: number | null;
  buscaFoco: boolean;
  fStatus: StatusReserva | '';
  visao: Visao;
  mapa: MapaQuarto[];
  carregandoMapa: boolean;
  bloqueios: Bloqueio[];
  grupos: Grupo[];
  rooming: GrupoUnidadeView[];
  roomingAberto: number | null;
  salvandoGrupo: boolean;
  gSel: Set<number>;
  bloqueioAlvo: MapaQuarto | null;
  salvandoBloq: boolean;
  eventosHoje: ReservaResumo[];
  acomodacoes: Acomodacao[];
  pendentesTotal: number;
  seedNova: {
    idacomodacao: number;
    entrada: string;
    saida: string;
  } | null;
}

export const ReservasStore = signalStore(
  withState<ReservasState>({
    modalNova: false,
    items: [],
    total: 0,
    pagina: 1,
    carregando: false,
    aguardando: null,
    buscaFoco: false,
    fStatus: '',
    visao: 'lista',
    mapa: [],
    carregandoMapa: false,
    bloqueios: [],
    grupos: [],
    rooming: [],
    roomingAberto: null,
    salvandoGrupo: false,
    gSel: new Set<number>(),
    bloqueioAlvo: null,
    salvandoBloq: false,
    eventosHoje: [],
    acomodacoes: [],
    pendentesTotal: 0,
    seedNova: null,
  }),
  withProps(() => {
      const fb = inject(FormBuilder);
    return {
      num: num,
      colunas: undefined as unknown as ReturnType<typeof reservaColunas> /* lateInit */,
      skelMapa: Array.from({ length: 12 }, (_, i) => i),
      fBusca: new FormControl('', { nonNullable: true }),
      range: fb.group({
    inicio: [null as Date | null],
    fim: [null as Date | null],
  }),
      visoes: [
    { id: 'lista', rotulo: 'Lista', icone: 'view_list' },
    { id: 'cal', rotulo: 'Calendário', icone: 'calendar_view_week' },
    { id: 'mapa', rotulo: 'Mapa', icone: 'map' },
    { id: 'grupos', rotulo: 'Grupos', icone: 'groups' },
  ] as const,
      statusFiltro: [
    { id: '', rotulo: 'Todas' },
    { id: 'p', rotulo: 'Pendente' },
    { id: 'i', rotulo: 'Hospedado' },
    { id: 'f', rotulo: 'Finalizado' },
    { id: 'c', rotulo: 'Cancelada' },
  ] as const,
      gNome: '',
      gContato: '',
      gRange: fb.group({
    inicio: [null as Date | null],
    fim: [null as Date | null],
  }),
      gBloquear: true,
      bRange: fb.group({
    inicio: [null as Date | null],
    fim: [null as Date | null],
  }),
      bMot: '',
      hojeIso: undefined as unknown as string /* lateInit */,
      hojeExtenso: new Date().toLocaleDateString('pt-BR', {
    weekday: 'long',
    day: 'numeric',
    month: 'long',
    year: 'numeric',
  }),
    };
  }),
  withComputed((store) => ({
    andares: computed(() => {
    const por = new Map<number, MapaQuarto[]>();
    for (const q of store.mapa()) {
      const arr = por.get(q.andar) ?? [];
      arr.push(q);
      por.set(q.andar, arr);
    }
    return [...por.entries()]
      .sort((a, b) => b[0] - a[0])
      .map(([andar, quartos]) => ({ andar, quartos }));
  }),
  })),
  withComputed((store) => ({
    chegadasHoje: computed(
    () =>
      store.eventosHoje().filter(
        (e) => e.entradaprevista.slice(0, 10) === store.hojeIso && e.status === 'p',
      ).length,
  ),
  })),
  withComputed((store) => ({
    saidasHoje: computed(
    () =>
      store.eventosHoje().filter(
        (e) => e.saidaprevista.slice(0, 10) === store.hojeIso && e.status === 'i',
      ).length,
  ),
  })),
  withComputed((store) => ({
    hospedados: computed(
    () => store.eventosHoje().filter((e) => e.status === 'i').length,
  ),
  })),
  withComputed((store) => ({
    pendentes: computed(() => store.pendentesTotal()),
  })),
  withMethods(
    (store,
      rt = inject(RealtimeService),
      acomodacoesApi = inject(AcomodacoesApi),
      reservasApi = inject(ReservasApi),
      operacaoApi = inject(OperacaoApi),
      notify = inject(NotifyService),
      confirm = inject(ConfirmService),
      tour = inject(TourService),
      fb = inject(FormBuilder),
      router = inject(Router),
      route = inject(ActivatedRoute),
      auth = inject(AuthStore),
    ) => {
      let STATUS: Record<StatusReserva, { rotulo: string; bg: string; fg: string }> = {
    p: { rotulo: 'Pendente', bg: '#eef2f5', fg: '#8a6200' },
    i: { rotulo: 'Hospedado', bg: '#eef2f5', fg: '#1a6f8a' },
    f: { rotulo: 'Finalizado', bg: '#eef2f5', fg: '#40525d' },
    c: { rotulo: 'Cancelada', bg: '#eef2f5', fg: '#7d97a1' },
  };

      return {
        definirBuscaFoco(v: boolean): void {
                patchState(store, { buscaFoco: v });
              },
        definirBloqueioAlvo(v: MapaQuarto | null): void {
                patchState(store, { bloqueioAlvo: v });
              },

        /** Recarrega a visão ativa + KPIs (botão de refresh do cabeçalho). */
        atualizar(): void {
            this.carregar();
            this.carregarKpis();
            if (store.visao() === 'mapa') this.carregarMapa();
            if (store.visao() === 'grupos') this.carregarGrupos();
          },
        // ---- lista -----------------------------------------------------------------
        carregar(): void {
            patchState(store, { carregando: true });
            const { inicio, fim } = store.range.getRawValue();
            reservasApi
              .listarReservas({
                busca: store.fBusca.value?.trim() || null,
                status: store.fStatus() || null,
                inicio: inicio ? this.isoLocal(inicio) : null,
                fim: fim ? this.isoLocal(fim) : null,
                page: store.pagina(),
                porPagina: 24,
              })
              .subscribe({
                next: (p) => {
                  patchState(store, { items: p.items });
                  patchState(store, { total: p.total });
                  patchState(store, { carregando: false });
                },
                error: (e) => {
                  patchState(store, { carregando: false });
                  notify.erro(e);
                },
              });
          },
        recarregar(): void {
            patchState(store, { pagina: 1 });
            this.carregar();
          },
        mudouPagina(e: PageEvent): void {
            patchState(store, { pagina: e.pageIndex + 1 });
            this.carregar();
          },
        filtrarStatus(s: StatusReserva | ''): void {
            patchState(store, { fStatus: s });
            this.recarregar();
          },
        limparRange(): void {
            store.range.reset({ inicio: null, fim: null }, { emitEvent: false });
            this.recarregar();
          },
        rangeAtiva(): boolean {
            const v = store.range.getRawValue();
            return !!(v.inicio || v.fim);
          },
        temFiltro(): boolean {
            return !!store.fBusca.value?.trim() || !!store.fStatus() || this.rangeAtiva();
          },
        /** Atalhos dos cartões de KPI — aplicam o filtro correspondente na lista. */
        atalho(k: 'chegadas' | 'saidas' | 'hospedados' | 'pendentes'): void {
            patchState(store, { visao: 'lista' });
            store.fBusca.setValue('', { emitEvent: false });
            const hoje = this.hoje();
            if (k === 'chegadas') {
              patchState(store, { fStatus: 'p' });
              store.range.setValue({ inicio: hoje, fim: hoje }, { emitEvent: false });
            } else if (k === 'saidas') {
              patchState(store, { fStatus: 'i' });
              store.range.setValue({ inicio: hoje, fim: hoje }, { emitEvent: false });
            } else {
              patchState(store, { fStatus: k === 'hospedados' ? 'i' : 'p' });
              store.range.reset({ inicio: null, fim: null }, { emitEvent: false });
            }
            this.recarregar();
          },
        novaReserva(): void {
            patchState(store, { seedNova: null });
            patchState(store, { modalNova: true });
          },
        reservaCriada(): void {
            patchState(store, { modalNova: false });
            patchState(store, { seedNova: null });
            notify.ok('Reserva criada.');
            this.carregar();
            this.carregarKpis();
          },
        /** Check-in direto da lista — reservas que chegam hoje. */
        checkin(r: ReservaResumo): void {
            patchState(store, { aguardando: r.id });
            reservasApi.checkin(r.id, null, null).subscribe({
              next: () => {
                patchState(store, { aguardando: null });
                notify.ok(`Check-in de ${r.cliente_nome} realizado.`);
                this.carregar();
                this.carregarKpis();
              },
              error: (e) => {
                patchState(store, { aguardando: null });
                notify.erro(e);
              },
            });
          },
        async excluir(r: ReservaResumo): Promise<void> {
            const ok = await confirm.perguntar(
              `Excluir a reserva Nº${r.id} de ${r.cliente_nome}? A conta de consumo vinculada também será removida.`,
              { titulo: 'Excluir reserva', confirmar: 'Excluir' },
            );
            if (!ok) return;
            reservasApi.excluirReserva(r.id).subscribe({
              next: () => {
                notify.ok('Reserva excluída.');
                this.carregar();
                this.carregarKpis();
              },
              error: (e) => notify.erro(e),
            });
          },
        // ---- KPIs / eventos ----------------------------------------------------------
        // ---------- mapa por andar + bloqueio ----------
        /** Conclui a tarefa de limpeza de hoje do quarto, direto no mapa. */
        marcarLimpa(a: MapaQuarto, ev: Event): void {
            ev.stopPropagation();
            if (!a.idtarefa_limpeza) return;
            operacaoApi.govStatus(a.idtarefa_limpeza, 'concluida').subscribe({
              next: () => {
                notify.ok(`Limpeza de ${a.nome} concluída.`);
                this.carregarMapa();
              },
              error: (e) => notify.erro(e),
            });
          },
        carregarMapa(): void {
            patchState(store, { carregandoMapa: true });
            reservasApi.mapaQuartos().subscribe({
              next: (m) => {
                patchState(store, { mapa: m });
                patchState(store, { carregandoMapa: false });
              },
              error: () => patchState(store, { carregandoMapa: false }),
            });
            reservasApi
              .bloqueios()
              .subscribe({ next: (b) => patchState(store, { bloqueios: b }), error: () => undefined });
          },
        statusQuarto(a: MapaQuarto): string {
            if (a.bloqueado) return 'qt-bloq';
            if (a.status_hoje === 'i') return 'qt-ocup';
            if (a.status_hoje === 'p') return 'qt-pend';
            return 'qt-livre';
          },
        bloqueioDe(idacomodacao: number): Bloqueio | undefined {
            const hoje = new Date().toISOString().slice(0, 10);
            return store.bloqueios().find(
              (b) => b.idacomodacao === idacomodacao && b.inicio <= hoje && b.fim >= hoje,
            );
          },
        // ---------- grupos / eventos ----------
        carregarGrupos(): void {
            reservasApi
              .grupos()
              .subscribe({ next: (g) => patchState(store, { grupos: g }), error: () => undefined });
            if (!store.acomodacoes().length) {
              acomodacoesApi.listarAcomodacoes(1, 200, true).subscribe({
                next: (p) => patchState(store, { acomodacoes: p.items }),
                error: () => undefined,
              });
            }
          },
        toggleUnidade(id: number): void {
            patchState(store, { gSel: ((s) => {
              const n = new Set(s);
              if (n.has(id)) n.delete(id);
              else n.add(id);
              return n;
            })(store.gSel()) });
          },
        criarGrupo(): void {
            const { inicio, fim } = store.gRange.getRawValue();
            if (!store.gNome.trim() || !inicio || !fim || store.gSel().size === 0) {
              notify.aviso('Nome, período e ao menos uma unidade são obrigatórios.');
              return;
            }
            patchState(store, { salvandoGrupo: true });
            reservasApi
              .criarGrupo({
                nome: store.gNome.trim(),
                contato: store.gContato.trim() || null,
                inicio: this.isoLocal(inicio),
                fim: this.isoLocal(fim),
                unidades: [...store.gSel()],
                bloquear: store.gBloquear,
              })
              .subscribe({
                next: () => {
                  patchState(store, { salvandoGrupo: false });
                  store.gNome = '';
                  store.gContato = '';
                  patchState(store, { gSel: new Set<number>() });
                  store.gRange.reset({ inicio: null, fim: null }, { emitEvent: false });
                  notify.ok('Grupo criado.');
                  this.carregarGrupos();
                },
                error: (e) => {
                  patchState(store, { salvandoGrupo: false });
                  notify.erro(e);
                },
              });
          },
        toggleRooming(id: number): void {
            if (store.roomingAberto() === id) {
              patchState(store, { roomingAberto: null });
              return;
            }
            patchState(store, { roomingAberto: id });
            reservasApi.grupoUnidades(id).subscribe({
              next: (u) => patchState(store, { rooming: u }),
              error: () => patchState(store, { rooming: [] }),
            });
          },
        async removerGrupo(g: Grupo): Promise<void> {
            const ok = await confirm.perguntar(
              `Remover o grupo '${g.nome}'? Os bloqueios vinculados são liberados; reservas permanecem.`,
              { titulo: 'Remover grupo', confirmar: 'Remover' },
            );
            if (!ok) return;
            reservasApi.removerGrupo(g.id).subscribe({
              next: () => {
                notify.ok('Grupo removido.');
                this.carregarGrupos();
              },
              error: (e) => notify.erro(e),
            });
          },
        abrirBloqueio(a: MapaQuarto): void {
            store.bRange.reset({ inicio: null, fim: null }, { emitEvent: false });
            store.bMot = '';
            patchState(store, { bloqueioAlvo: a });
          },
        confirmarBloqueio(): void {
            const a = store.bloqueioAlvo();
            const { inicio, fim } = store.bRange.getRawValue();
            if (!a || !inicio || !fim || store.bMot.trim().length < 3) return;
            patchState(store, { salvandoBloq: true });
            reservasApi
              .bloquear(a.id, this.isoLocal(inicio), this.isoLocal(fim), store.bMot.trim())
              .subscribe({
                next: () => {
                  patchState(store, { salvandoBloq: false });
                  patchState(store, { bloqueioAlvo: null });
                  this.carregarMapa();
                },
                error: () => patchState(store, { salvandoBloq: false }),
              });
          },
        desbloquear(id: number): void {
            reservasApi
              .desbloquear(id)
              .subscribe({ next: () => this.carregarMapa(), error: () => undefined });
          },
        carregarKpis(): void {
            reservasApi.eventosReserva(store.hojeIso, store.hojeIso).subscribe({
              next: (ev) => patchState(store, { eventosHoje: ev }),
              error: () => undefined,
            });
            reservasApi.listarReservas({ status: 'p', porPagina: 1 }).subscribe({
              next: (p) => patchState(store, { pendentesTotal: p.total }),
              error: () => undefined,
            });
          },
        // ---- mapa de ocupação ---------------------------------------------------------
        mudarVisao(v: Visao): void {
            patchState(store, { visao: v });
            // Cada visão carrega seus dados sob demanda na primeira abertura.
            if (v === 'mapa' && store.mapa().length === 0) this.carregarMapa();
            if (v === 'grupos' && store.grupos().length === 0) this.carregarGrupos();
          },
        /** Clique em célula vazia do tape chart → nova reserva pré-preenchida (walk-in). */
        abrirNova(e: { idacomodacao: number; entrada: string; saida: string }): void {
            patchState(store, { seedNova: e });
            patchState(store, { modalNova: true });
          },
        fecharNova(): void {
            patchState(store, { modalNova: false });
            patchState(store, { seedNova: null });
          },
        // ---- helpers ----------------------------------------------------------------
        st(s: StatusReserva): { rotulo: string; bg: string; fg: string } {
            return STATUS[s];
          },
        /** 'YYYY-MM-DD' → Date local (meia-noite) — evita o dia anterior do fuso. */
        parseDia(s: string): Date {
            const [y, m, d] = s.slice(0, 10).split('-').map(Number);
            return new Date(y, m - 1, d);
          },
        isoLocal(d: Date): string {
            const m = String(d.getMonth() + 1).padStart(2, '0');
            const dd = String(d.getDate()).padStart(2, '0');
            return `${d.getFullYear()}-${m}-${dd}`;
          },
        hoje(): Date {
            const n = new Date();
            return new Date(n.getFullYear(), n.getMonth(), n.getDate());
          },
        noites(r: ReservaResumo): number {
            const ms =
              this.parseDia(r.saidaprevista).getTime() - this.parseDia(r.entradaprevista).getTime();
            return Math.max(1, Math.round(ms / DIA_MS));
          },
        emCurso(r: ReservaResumo): boolean {
            const ini = r.entradaprevista.slice(0, 10);
            const fim = r.saidaprevista.slice(0, 10);
            return r.status === 'i' && ini <= store.hojeIso && fim > store.hojeIso;
          },
        chegaHoje(r: ReservaResumo): boolean {
            return r.status === 'p' && r.entradaprevista.slice(0, 10) === store.hojeIso;
          },
        iniciais(nome: string): string {
            const partes = nome.trim().split(/\s+/);
            const a = partes[0]?.[0] ?? '?';
            const b = partes.length > 1 ? partes[partes.length - 1][0] : '';
            return (a + b).toUpperCase();
          },
        primeiroNome(nome: string): string {
            const p = nome.trim().split(/\s+/)[0] ?? nome;
            return p ? p[0].toUpperCase() + p.slice(1).toLowerCase() : '';
          },
        /** Tour guiado da tela (driver.js). */
        iniciarTour(): void {
            tour.iniciar([
              {
                popover: {
                  title: 'Bem-vindo à Central de Reservas!',
                  description:
                    'A gestão de reservas da pousada em versão profissional — igual aos ' +
                    'sistemas dos grandes hotéis. Avance com <b>Próximo</b> e feche no ✕ ou Esc.',
                },
              },
              {
                element: '#tour-kpis',
                popover: {
                  title: 'Visão do dia',
                  description:
                    '<b>Chegadas</b> e <b>saídas</b> previstas para hoje, quem está ' +
                    'hospedado e quantas reservas pendentes existem. Clicar num cartão ' +
                    'já filtra a lista!',
                  side: 'bottom',
                },
              },
              {
                element: '#tour-visao',
                popover: {
                  title: 'Quatro visões',
                  description:
                    '<b>Lista</b> mostra a tabela detalhada · <b>Calendário</b> abre o ' +
                    'mapa de ocupação · <b>Mapa</b> mostra os quartos por andar · ' +
                    '<b>Grupos</b> gerencia eventos e rooming lists.',
                  side: 'bottom',
                },
              },
              {
                element: '#tour-busca',
                popover: {
                  title: 'Busca instantânea',
                  description:
                    'Digite <b>nome do hóspede</b>, <b>acomodação</b> ou <b>nº da ' +
                    'reserva</b> — a lista filtra sozinha, sem apertar botão.',
                  side: 'bottom',
                },
              },
              {
                element: '#tour-status',
                popover: {
                  title: 'Filtro por status',
                  description:
                    '<b>Pendente</b> = reserva futura · <b>Hospedado</b> = check-in ' +
                    'feito · <b>Finalizado</b> = check-out concluído · ' +
                    '<b>Cancelada</b> = reserva desfeita.',
                  side: 'bottom',
                },
              },
              {
                element: '.rs-range',
                popover: {
                  title: 'Filtro por período',
                  description:
                    'Escolha <b>entrada e saída</b> no calendário para ver só reservas ' +
                    'daquele intervalo — ótimo para fechar o mês.',
                  side: 'bottom',
                },
              },
              {
                element: '#tour-nova',
                popover: {
                  title: 'Nova reserva',
                  description:
                    'Abre o assistente de reserva: escolha o hóspede, as datas e a ' +
                    'acomodação — o sistema já mostra a <b>disponibilidade</b>.',
                  side: 'bottom',
                },
              },
              {
                element: '#tour-tabela',
                popover: {
                  title: 'Lista de reservas',
                  description:
                    'Cada linha mostra hóspede, acomodação, período com <b>noites</b>, ' +
                    'diária e status — com selo "em curso" e "chega hoje". Reservas que ' +
                    'chegam hoje têm <b>check-in em um clique</b> direto na linha.',
                  side: 'top',
                },
              },
              {
                element: 'tr.rs-row .rs-ver',
                skipMissingElement: true,
                popover: {
                  title: 'Abrir a reserva',
                  description:
                    'O <b>olho teal</b> abre a ficha completa: check-in, consumo do ' +
                    'frigobar, adicionais e check-out com forma de pagamento.',
                  side: 'left',
                },
              },
              {
                popover: {
                  title: 'Mapa de ocupação',
                  description:
                    'No botão <b>Calendário</b> cada barra colorida é uma reserva na ' +
                    'cor da acomodação. Clique na barra para abrir a reserva e use ' +
                    '‹ › para navegar pelas semanas.',
                },
              },
              {
                popover: {
                  title: 'Pronto!',
                  description:
                    'Você já conhece a Central de Reservas. Para rever, clique no ' +
                    'ícone de <b>tutorial</b> no topo a qualquer momento.',
                },
              },
            ]);
          },
      };
    },
  ),
  withHooks({
    onInit(store,
        router = inject(Router),
        route = inject(ActivatedRoute),
        auth = inject(AuthStore),
        rt = inject(RealtimeService),
        acomodacoesApi = inject(AcomodacoesApi)) {
      
      // -- AG Grid -----------------------------------------------------------------
      store.colunas = reservaColunas({
    iniciais: (n) => store.iniciais(n),
    noites: (r) => store.noites(r),
    emCurso: (r) => store.emCurso(r),
    chegaHoje: (r) => store.chegaHoje(r),
    st: (s) => store.st(s),
    acoes: (r) => [
      ...(store.chegaHoje(r)
        ? [
            {
              icone: 'key',
              titulo: 'Fazer check-in',
              classe: 'ok',
              onClick: (x: ReservaResumo) => store.checkin(x),
            },
          ]
        : []),
      {
        icone: 'visibility',
        titulo: 'Abrir reserva',
        onClick: (x: ReservaResumo) => void router.navigate(['/reservas', x.id]),
      },
      ...(auth.isAdmin() && (r.status === 'p' || r.status === 'c')
        ? [
            {
              icone: 'delete',
              titulo: 'Excluir',
              classe: 'perigo',
              onClick: (x: ReservaResumo) => store.excluir(x),
            },
          ]
        : []),
    ],
  });
      store.hojeIso = store.isoLocal(new Date());
      let ultimo = -1;
          effect(() => {
            const v = rt.mudanca(
              'reserva',
              'consumo',
              'item_consumido',
              'adicional_consumo',
              'acomodacao',
              'bloqueio',
            );
            if (ultimo < 0) {
              ultimo = v;
              return;
            }
            if (v !== ultimo) {
              ultimo = v;
              store.carregar();
              store.carregarKpis();
              if (store.visao() === 'mapa') store.carregarMapa();
              if (store.visao() === 'grupos') store.carregarGrupos();
            }
          });
          store.fBusca.valueChanges
            .pipe(debounceTime(300), distinctUntilChanged(), takeUntilDestroyed())
            .subscribe(() => store.recarregar());
          store.range.valueChanges.pipe(debounceTime(150), takeUntilDestroyed()).subscribe((v) => {
            if (v.inicio && v.fim) store.recarregar();
          });
      store.carregar();
          store.carregarKpis();
          acomodacoesApi.listarAcomodacoes(1, 200, true).subscribe({
            next: (p) => patchState(store, { acomodacoes: p.items }),
            error: () => undefined,
          });
          const q = route.snapshot.queryParams;
          if (q['nova'] === '1' && q['acomodacao'] && q['entrada'] && q['saida']) {
            patchState(store, { seedNova: {
              idacomodacao: Number(q['acomodacao']),
              entrada: String(q['entrada']),
              saida: String(q['saida']),
            } });
            patchState(store, { modalNova: true });
            void router.navigate([], { replaceUrl: true, queryParams: {} });
          }    },
  }),
);
export type ReservasStore = InstanceType<typeof ReservasStore>;
