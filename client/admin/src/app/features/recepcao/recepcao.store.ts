// Lógica e estado de recepcao — separada da camada de UI (recepcao.component.ts).
// O componente herda os membros; templates e comportamento não mudam.
import { computed, effect, inject, DestroyRef } from '@angular/core';
import { AuthStore } from '@core/services/auth.store';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { FormControl } from '@angular/forms';
import { Router } from '@angular/router';
import { PageEvent } from '@angular/material/paginator';
import { debounceTime, distinctUntilChanged } from 'rxjs';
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
import { num } from '@core/utils/num.utils';
import { linkReserva, msgLinkReserva, whatsappUrl } from '@core/utils/link-pagamento.utils';
import { AcomodacaoCmsView } from '@core/models/cms.models';
import { reservaColunas } from '@shared/data-grid/reserva-colunas';

const DIA_MS = 86_400_000;

/** Recepção — front desk operacional: fluxo do dia + mapa de quartos em tempo real. */
import { patchState, signalStore, withComputed, withHooks, withMethods, withProps, withState } from '@ngrx/signals';

function isoLocal (d: Date): string {
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
  }

interface RecepcaoState {
  chegadas: ReservaResumo[];
  saidas: ReservaResumo[];
  naCasa: ReservaResumo[];
  mapa: MapaQuarto[];
  bloqueios: Bloqueio[];
  bloqueioAlvo: MapaQuarto | null;
  salvandoBloq: boolean;
  aguardando: number | null;
  carregando: boolean;
  items: ReservaResumo[];
  total: number;
  pagina: number;
  carregandoLista: boolean;
  buscaFoco: boolean;
  fStatus: StatusReserva | '';
  modalNova: boolean;
  seedNova: {
    idacomodacao: number;
    entrada: string;
    saida: string;
  } | null;
  grupos: Grupo[];
  rooming: GrupoUnidadeView[];
  roomingAberto: number | null;
  salvandoGrupo: boolean;
  gSel: Set<number>;
  acomodacoes: Acomodacao[];
  operadoras: Operadora[];
  gOperadoraId: number | null;
  novaEmpresa: boolean;
  salvandoEmpresa: boolean;
  modalLinkRes: boolean;
  cmsQuartos: AcomodacaoCmsView[];
  lkIdacom: number;
}

export const RecepcaoStore = signalStore(
  withState<RecepcaoState>({
    chegadas: [],
    saidas: [],
    naCasa: [],
    mapa: [],
    bloqueios: [],
    bloqueioAlvo: null,
    salvandoBloq: false,
    aguardando: null,
    carregando: true,
    items: [],
    total: 0,
    pagina: 1,
    carregandoLista: true,
    buscaFoco: false,
    fStatus: '',
    modalNova: false,
    seedNova: null,
    grupos: [],
    rooming: [],
    roomingAberto: null,
    salvandoGrupo: false,
    gSel: new Set<number>(),
    acomodacoes: [],
    operadoras: [],
    gOperadoraId: null,
    novaEmpresa: false,
    salvandoEmpresa: false,
    modalLinkRes: false,
    cmsQuartos: [],
    lkIdacom: 0,
  }),
  withProps(() => {
    return {
      hoje: new Date(),
      bInicio: '',
      bFim: '',
      bMot: '',
      skel: [1, 2, 3],
      colunas: undefined as unknown as ReturnType<typeof reservaColunas> /* lateInit */,
      fBusca: new FormControl('', { nonNullable: true }),
      statusFiltro: [
    { id: '', rotulo: 'Todas' },
    { id: 'p', rotulo: 'Pendente' },
    { id: 'i', rotulo: 'Hospedado' },
    { id: 'f', rotulo: 'Finalizado' },
    { id: 'c', rotulo: 'Cancelada' },
  ] as const,
      hojeIso: undefined as unknown as string /* lateInit */,
      fInicio: '',
      fFim: '',
      gNome: '',
      gContato: '',
      gInicio: '',
      gFim: '',
      gBloquear: true,
      novaEmpresaNome: '',
      num: num,
    };
  }),
  withComputed((store) => ({
    ocupados: computed(
    () => store.mapa().filter((q) => q.status_hoje === 'i').length,
  ),
  })),
  withComputed((store) => ({
    ocupacao: computed(() => {
    const total = store.mapa().length;
    return total ? Math.round((store.ocupados() / total) * 100) : 0;
  }),
  })),
  withComputed((store) => ({
    limpezaPend: computed(
    () => store.mapa().filter((q) => q.limpeza_pendente > 0).length,
  ),
  })),
  withComputed((store) => ({
    manutAberta: computed(
    () => store.mapa().filter((q) => q.manut_aberta > 0).length,
  ),
  })),
  withComputed((store) => ({
    emAtencao: computed(() => store.limpezaPend() + store.manutAberta()),
  })),
  withComputed((store) => ({
    contextoTela: computed(() => {
    const b = store.bloqueioAlvo();
    if (b) return `bloqueio/${b.id}`;
    if (store.modalNova()) {
      const seed = store.seedNova();
      return seed?.idacomodacao ? `nova/${seed.idacomodacao}` : 'nova';
    }
    return '';
  }),
  })),
  withComputed((store) => ({
    colegasRecepcao: computed(() => {
      const auth = inject(AuthStore);
      const rt = inject(RealtimeService);
    const meu = String(auth.user()?.id ?? '');
    return rt
      .presentes()
      .filter((p) => p.id !== meu && (p.tela ?? '').startsWith('/recepcao'))
      .map((p) => {
        const partes = (p.tela ?? '').split('/');
        const acao = partes[2];
        const quarto = store.mapa().find((q) => q.id === Number(partes[3] ?? 0))?.nome;
        let rotulo = 'na recepção';
        if (acao === 'nova')
          rotulo = quarto ? `criando reserva no ${quarto}` : 'criando uma reserva';
        else if (acao === 'bloqueio')
          rotulo = quarto ? `bloqueando o ${quarto}` : 'bloqueando um quarto';
        return { nome: p.nome, rotulo };
      });
  })})),
  withComputed((store) => ({
    linkResSel: computed(
    () => store.cmsQuartos().find((a) => a.id === store.lkIdacom()) ?? null,
  ),
  })),
  withComputed((store) => ({
    linkResUrl: computed(() =>
    linkReserva({ slug: store.linkResSel()?.cms?.slug ?? undefined }),
  ),
  })),
  withMethods(
    (store,
      reservasApi = inject(ReservasApi),
      operacaoApi = inject(OperacaoApi),
      acomodacoesApi = inject(AcomodacoesApi),
      cmsApi = inject(CmsApi),
      operadorasApi = inject(OperadorasApi),
      notify = inject(NotifyService),
      tour = inject(TourService),
      router = inject(Router),
      confirm = inject(ConfirmService),
      auth = inject(AuthStore),
      rt = inject(RealtimeService),
      destroyRef = inject(DestroyRef),
    ) => {
      let STATUS: Record<StatusReserva, { rotulo: string; bg: string; fg: string }> = {
    p: { rotulo: 'Pendente', bg: '#eef2f5', fg: '#8a6200' },
    i: { rotulo: 'Hospedado', bg: '#eef2f5', fg: '#1a6f8a' },
    f: { rotulo: 'Finalizado', bg: '#eef2f5', fg: '#40525d' },
    c: { rotulo: 'Cancelada', bg: '#eef2f5', fg: '#7d97a1' },
  };
      let cmsCarregado = false;

      return {
        definirBuscaFoco(v: boolean): void {
                patchState(store, { buscaFoco: v });
              },
        alternarNovaEmpresa(): void {
                patchState(store, { novaEmpresa: !store.novaEmpresa() });
              },
        definirBloqueioAlvo(v: MapaQuarto | null): void {
                patchState(store, { bloqueioAlvo: v });
              },
        definirModalLinkRes(v: boolean): void {
                patchState(store, { modalLinkRes: v });
              },
        definirLkIdacom(v: number): void {
                patchState(store, { lkIdacom: v });
              },
        carregar(): void {
            patchState(store, { carregando: true });
            // Data local (não UTC): toISOString vira o dia às 21h no horário de
            // Brasília — a recepção via chegadas do dia errado no turno da noite.
            const d = store.hoje;
            const hoje = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
            // 1 request consolidada — backend resolve as 3 leituras em paralelo.
            reservasApi.bloqueios().subscribe({
              next: (b) => patchState(store, { bloqueios: b }),
              error: () => undefined,
            });
            reservasApi.painelRecepcao(hoje).subscribe({
              next: (p) => {
                patchState(store, { chegadas: p.chegadas });
                patchState(store, { naCasa: p.na_casa });
                patchState(store, { saidas: p.na_casa.filter((r) => r.saidaprevista === hoje) });
                patchState(store, { mapa: p.mapa });
                patchState(store, { carregando: false });
              },
              error: (e) => {
                patchState(store, { carregando: false });
                notify.erro(e);
              },
            });
          },
        // ---- central de reservas ------------------------------------------------------
        carregarLista(): void {
            patchState(store, { carregandoLista: true });
            reservasApi
              .listarReservas({
                busca: store.fBusca.value?.trim() || null,
                status: store.fStatus() || null,
                inicio: store.fInicio || null,
                fim: store.fFim || null,
                page: store.pagina(),
                porPagina: 10,
              })
              .subscribe({
                next: (p) => {
                  patchState(store, { items: p.items });
                  patchState(store, { total: p.total });
                  patchState(store, { carregandoLista: false });
                },
                error: (e) => {
                  patchState(store, { carregandoLista: false });
                  notify.erro(e);
                },
              });
          },
        recarregar(): void {
            patchState(store, { pagina: 1 });
            this.carregarLista();
          },
        mudouPagina(e: PageEvent): void {
            patchState(store, { pagina: e.pageIndex + 1 });
            this.carregarLista();
          },
        filtrarStatus(s: StatusReserva | ''): void {
            patchState(store, { fStatus: s });
            this.recarregar();
          },
        limparRange(): void {
            store.fInicio = '';
            store.fFim = '';
            this.recarregar();
          },
        rangeAtiva(): boolean {
            return !!(store.fInicio || store.fFim);
          },
        temFiltro(): boolean {
            return !!store.fBusca.value?.trim() || !!store.fStatus() || this.rangeAtiva();
          },
        /** Atalhos dos cartões de KPI — aplicam o filtro correspondente na lista. */
        atalho(k: 'chegadas' | 'saidas' | 'hospedados' | 'pendentes'): void {
            store.fBusca.setValue('', { emitEvent: false });
            if (k === 'chegadas' || k === 'saidas') {
              patchState(store, { fStatus: k === 'chegadas' ? 'p' : 'i' });
              store.fInicio = store.hojeIso;
              store.fFim = store.hojeIso;
            } else {
              patchState(store, { fStatus: k === 'hospedados' ? 'i' : 'p' });
              store.fInicio = '';
              store.fFim = '';
            }
            this.recarregar();
          },
        // ---- grupos / eventos ---------------------------------------------------------
        carregarGrupos(): void {
            reservasApi
              .grupos()
              .subscribe({ next: (g) => patchState(store, { grupos: g }), error: () => undefined });
            operadorasApi.listarOperadoras().subscribe({
              next: (l) =>
                patchState(store, { operadoras: l.filter((o) => o.ativa).sort((a, b) => a.nome.localeCompare(b.nome, 'pt-BR')) }),
              error: () => undefined,
            });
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
        selecionarOperadora(v: string): void {
            patchState(store, { gOperadoraId: v === '' ? null : +v });
          },
        /** Cadastro rápido de agência/empresa de turismo sem sair da recepção — sem extranet. */
        criarEmpresaRapida(): void {
            const nome = store.novaEmpresaNome.trim();
            if (nome.length < 2) {
              notify.aviso('Informe o nome da empresa.');
              return;
            }
            patchState(store, { salvandoEmpresa: true });
            operadorasApi.criarOperadora({ nome }).subscribe({
              next: (r) => {
                patchState(store, { salvandoEmpresa: false });
                patchState(store, { operadoras: ((l) =>
                  [...l, r.operadora].sort((a, b) => a.nome.localeCompare(b.nome, 'pt-BR')))(store.operadoras()) });
                patchState(store, { gOperadoraId: r.operadora.id });
                store.novaEmpresaNome = '';
                patchState(store, { novaEmpresa: false });
                notify.ok(`Empresa "${r.operadora.nome}" cadastrada e selecionada.`);
              },
              error: (e) => {
                patchState(store, { salvandoEmpresa: false });
                notify.erro(e);
              },
            });
          },
        criarGrupo(): void {
            if (!store.gNome.trim() || !store.gInicio || !store.gFim || store.gSel().size === 0) {
              notify.aviso('Nome, período e ao menos uma unidade são obrigatórios.');
              return;
            }
            patchState(store, { salvandoGrupo: true });
            reservasApi
              .criarGrupo({
                nome: store.gNome.trim(),
                contato: store.gContato.trim() || null,
                idoperadora: store.gOperadoraId(),
                inicio: store.gInicio,
                fim: store.gFim,
                unidades: [...store.gSel()],
                bloquear: store.gBloquear,
              })
              .subscribe({
                next: () => {
                  patchState(store, { salvandoGrupo: false });
                  store.gNome = '';
                  store.gContato = '';
                  patchState(store, { gOperadoraId: null });
                  store.gInicio = '';
                  store.gFim = '';
                  patchState(store, { gSel: new Set<number>() });
                  notify.ok('Grupo criado.');
                  this.carregarGrupos();
                  this.carregar();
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
                this.carregar();
              },
              error: (e) => notify.erro(e),
            });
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
            this.carregarLista();
          },
        fecharNova(): void {
            patchState(store, { modalNova: false });
            patchState(store, { seedNova: null });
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
                this.carregarLista();
              },
              error: (e) => notify.erro(e),
            });
          },
        /** Bloqueio vigente do quarto (para desbloquear direto do card). */
        bloqueioDe(q: MapaQuarto): Bloqueio | undefined {
            return store.bloqueios().find((b) => b.idacomodacao === q.id);
          },
        /** Abre o modal de bloqueio com a semana corrente pré-preenchida. */
        abrirBloqueio(q: MapaQuarto, ev?: Event): void {
            ev?.stopPropagation();
            store.bInicio = isoLocal(store.hoje);
            const fim = new Date(store.hoje);
            fim.setDate(fim.getDate() + 7);
            store.bFim = isoLocal(fim);
            store.bMot = '';
            patchState(store, { bloqueioAlvo: q });
          },
        salvarBloqueio(): void {
            const alvo = store.bloqueioAlvo();
            if (!alvo || !store.bInicio || !store.bFim || store.bFim <= store.bInicio) return;
            patchState(store, { salvandoBloq: true });
            reservasApi.bloquear(alvo.id, store.bInicio, store.bFim, store.bMot.trim()).subscribe({
              next: () => {
                patchState(store, { salvandoBloq: false });
                patchState(store, { bloqueioAlvo: null });
                notify.ok(`${alvo.nome} bloqueado.`);
                this.carregar();
              },
              error: (e) => {
                patchState(store, { salvandoBloq: false });
                notify.erro(e);
              },
            });
          },
        desbloquearQuarto(q: MapaQuarto, ev?: Event): void {
            ev?.stopPropagation();
            const b = this.bloqueioDe(q);
            if (!b) return;
            reservasApi.desbloquear(b.id).subscribe({
              next: () => {
                notify.ok(`${q.nome} desbloqueado.`);
                this.carregar();
              },
              error: (e) => notify.erro(e),
            });
          },
        /** Modal "Link de reserva" — /reservar com suite opcional; datas e
           *  hóspedes são sempre decisão do hóspede no site. */
        abrirLinkReserva(): void {
            if (!cmsCarregado) {
              cmsCarregado = true;
              cmsApi.listarCms().subscribe({
                next: (l) => patchState(store, { cmsQuartos: l.filter((a) => a.cms?.status === 'publicado') }),
                error: () => notify.aviso('Não foi possível carregar os quartos do site.'),
              });
            }
            patchState(store, { modalLinkRes: true });
          },
        async copiarLinkRes(): Promise<void> {
            const url = store.linkResUrl();
            if (!url) return;
            try {
              await navigator.clipboard.writeText(url);
              notify.ok('Link de reserva copiado.');
            } catch {
              notify.aviso('Não foi possível copiar — selecione e copie manualmente.');
            }
          },
        waLinkRes(): void {
            const sel = store.linkResSel();
            const url = store.linkResUrl();
            if (!url) return;
            const wa = whatsappUrl(
              null,
              msgLinkReserva({
                acomodacao: sel ? `${sel.nome} Nº${sel.numero}` : 'o quarto que preferir',
                url,
              }),
            );
            window.open(wa, '_blank', 'noopener');
          },
        /** Chip de manutenção leva ao módulo com a OS filtrada por lá. */
        irManutencao(ev?: Event): void {
            ev?.stopPropagation();
            void router.navigate(['/operacao/manutencao']);
          },
        /** Conclui a tarefa de limpeza de hoje do quarto, direto no mapa. */
        marcarLimpa(q: MapaQuarto, ev?: Event): void {
            ev?.stopPropagation();
            if (!q.idtarefa_limpeza) return;
            operacaoApi.govStatus(q.idtarefa_limpeza, 'concluida').subscribe({
              next: () => {
                notify.ok(`Limpeza de ${q.nome} concluída.`);
                this.carregar();
              },
              error: (e) => notify.erro(e),
            });
          },
        checkin(r: ReservaResumo): void {
            patchState(store, { aguardando: r.id });
            reservasApi.checkin(r.id, null, null).subscribe({
              next: () => {
                patchState(store, { aguardando: null });
                notify.ok(`Check-in de ${r.cliente_nome} realizado.`);
                this.carregar();
                this.carregarLista();
              },
              error: (e) => {
                patchState(store, { aguardando: null });
                notify.erro(e);
              },
            });
          },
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
                this.desbloquearQuarto(e.q);
                break;
              case 'limpar':
                this.marcarLimpa(e.q);
                break;
              case 'manut':
                this.irManutencao();
                break;
            }
          },
        /** KPI "Em atenção" leva ao calendário unificado (status por quarto/dia). */
        rolarParaTape(): void {
            document.getElementById('tape')?.scrollIntoView({ behavior: 'smooth', block: 'start' });
          },
        /** Célula vazia do tape chart ou quarto livre → walk-in, sem sair da tela. */
        abrirNovaReserva(seed: { idacomodacao: number; entrada: string; saida: string }): void {
            patchState(store, { seedNova: seed });
            patchState(store, { modalNova: true });
          },
        st(s: StatusReserva): { rotulo: string; bg: string; fg: string } {
            return STATUS[s];
          },
        parseDia(s: string): Date {
            const [y, m, d] = s.slice(0, 10).split('-').map(Number);
            return new Date(y, m - 1, d);
          },
        noites(r: ReservaResumo): number {
            return this.diarias(r);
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
            const p = nome.trim().split(/\s+/).filter(Boolean);
            return ((p[0]?.[0] ?? '') + (p.length > 1 ? p[p.length - 1][0] : '')).toUpperCase() || '?';
          },
        diarias(r: ReservaResumo): number {
            const ini = new Date(r.entradaprevista + 'T12:00:00');
            const fim = new Date(r.saidaprevista + 'T12:00:00');
            return Math.max(1, Math.round((fim.getTime() - ini.getTime()) / DIA_MS));
          },
        iniciarTour(): void {
            tour.iniciar([
              {
                popover: {
                  title: 'Bem-vindo à Recepção!',
                  description:
                    'O <b>Front Desk</b> concentra tudo o que acontece no turno — ' +
                    'chegadas, saídas, ocupação e o mapa de quartos em tempo real. ' +
                    'Avance com <b>Próximo</b> e feche no ✕ ou Esc.',
                },
              },
              {
                element: '#tour-stats',
                popover: {
                  title: 'Visão do turno',
                  description:
                    'Cartões com <b>chegadas</b>, <b>saídas</b>, hóspedes na casa, ' +
                    'ocupação e receita do dia. Tudo atualiza sozinho quando outro ' +
                    'colega trabalha no sistema.',
                  side: 'bottom',
                },
              },
              {
                element: '#tour-turno',
                popover: {
                  title: 'Fila do turno',
                  description:
                    'Três colunas: quem <b>chega hoje</b> (check-in em 1 clique), ' +
                    'quem <b>sai hoje</b> (check-out com conta) e quem já está ' +
                    '<b>hospedado</b>.',
                  side: 'top',
                },
              },
              {
                element: '#tape',
                popover: {
                  title: 'Tape chart — o mapa do hotel',
                  description:
                    'Quartos nas linhas, dias nas colunas. <b>Arraste</b> uma reserva ' +
                    'pendente para trocar de quarto ou data — fica vermelha se houver ' +
                    'conflito. Clique num dia vazio para walk-in. Use o zoom ' +
                    '<b>7d/14d/30d</b> e veja a ocupação % no rodapé.',
                  side: 'top',
                },
              },
              {
                element: '#tour-reservas',
                popover: {
                  title: 'Central de reservas',
                  description:
                    'A mesma grade da tela de Reservas: busque por hóspede, filtre ' +
                    'por status ou período e clique na linha para abrir a ficha ' +
                    'completa com check-in, conta e FNRH.',
                  side: 'top',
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
        auth = inject(AuthStore),
        rt = inject(RealtimeService)) {
      const destroyRef = inject(DestroyRef);

      // -- AG Grid (mesma linha visual da lista de /reservas) ----------------------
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
              onClick: (x: ReservaResumo) => void store.excluir(x),
            },
          ]
        : []),
    ],
  });
      store.hojeIso = isoLocal(new Date());
      let ultimo = -1;
          effect(() => {
            const v = rt.mudanca('reserva', 'consumo', 'acomodacao', 'bloqueio');
            if (ultimo < 0) {
              ultimo = v;
              return;
            }
            if (v !== ultimo) {
              ultimo = v;
              store.carregar();
              store.carregarLista();
            }
          });
          // Presença contextual — publica modal aberto + quarto; a rota volta a
          // ser só "/recepcao" quando tudo fecha (o push de navegação cobre saídas).
          let ctxAnterior: string | null = null;
          effect(() => {
            const ctx = store.contextoTela();
            const tela = ctx ? `/recepcao/${ctx}` : '/recepcao';
            if (tela !== ctxAnterior) {
              ctxAnterior = tela;
              rt.tela(tela);
            }
          });
          store.fBusca.valueChanges
            .pipe(debounceTime(300), distinctUntilChanged(), takeUntilDestroyed(destroyRef))
            .subscribe(() => store.recarregar());
      store.carregar();
          store.carregarLista();
          store.carregarGrupos();    },
  }),
);
export type RecepcaoStore = InstanceType<typeof RecepcaoStore>;
