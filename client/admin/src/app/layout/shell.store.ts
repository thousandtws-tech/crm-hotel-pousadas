// Lógica e estado de shell — separada da camada de UI (shell.component.ts).
// O componente herda os membros; templates e comportamento não mudam.
import { computed, inject } from '@angular/core';
import { RealtimeService } from '@core/services/realtime.service';
import { IsActiveMatchOptions, NavigationEnd, Router } from '@angular/router';
import { AuthStore } from '@core/services/auth.store';
import { NotificacoesService } from '@core/services/notificacoes.service';
import { Notificacao } from '@core/models/notificacoes.models';
import { filter } from 'rxjs';

interface NavItem {
  rota: string;
  rotulo: string;
  icone: string;
  admin?: boolean;
  /** Subitens — o item vira um grupo expansível (o `rota` serve só de chave). */
  filhos?: NavItem[];
}

const ATIVO_EXATO: IsActiveMatchOptions = {
  paths: 'exact',
  queryParams: 'ignored',
  matrixParams: 'ignored',
  fragment: 'ignored',
};
const ATIVO_PREFIXO: IsActiveMatchOptions = {
  paths: 'subset',
  queryParams: 'ignored',
  matrixParams: 'ignored',
  fragment: 'ignored',
};
/** Duração da transição de abrir/fechar grupo (casa com o CSS). */
const ANIMACAO_GRUPO_MS = 260;

/** Remove query string e fragment. */
function caminho(url: string): string {
  return url.split(/[?#]/)[0];
}

/** `url` é a própria rota ou está abaixo dela. */
function casaRota(url: string, rota: string): boolean {
  return url === rota || url.startsWith(rota + '/');
}

const NAV: NavItem[] = [
  { rota: '/dashboard', rotulo: 'Home', icone: 'grid_view' },
  { rota: '/recepcao', rotulo: 'Recepção', icone: 'room_service' },
  { rota: '/operadoras', rotulo: 'Operadoras', icone: 'handshake' },
  { rota: '/contratos', rotulo: 'Contratos', icone: 'corporate_fare' },
  { rota: '/clientes', rotulo: 'Clientes', icone: 'person' },
  { rota: '/acomodacoes', rotulo: 'Acomodações', icone: 'hotel' },
  { rota: '/estacionamento', rotulo: 'Estacionamento', icone: 'directions_car' },
  {
    rota: '/pdv',
    rotulo: 'Restaurante',
    icone: 'restaurant',
    filhos: [
      { rota: '/pdv', rotulo: 'PDV & Comandas', icone: 'point_of_sale' },
      { rota: '/cozinha', rotulo: 'Cozinha (KDS)', icone: 'soup_kitchen' },
      { rota: '/cafe', rotulo: 'Café da Manhã', icone: 'free_breakfast' },
    ],
  },
  { rota: '/frigobares', rotulo: 'Frigobar', icone: 'kitchen' },
  {
    rota: '/operacao',
    rotulo: 'Operação',
    icone: 'engineering',
    admin: true,
    filhos: [
      { rota: '/operacao/governanca', rotulo: 'Governança', icone: 'cleaning_services' },
      { rota: '/operacao/manutencao', rotulo: 'Manutenção & PMOC', icone: 'build' },
      { rota: '/operacao/escalas', rotulo: 'Escalas & CLT', icone: 'schedule' },
    ],
  },
  {
    rota: '/suprimentos',
    rotulo: 'Suprimentos',
    icone: 'inventory_2',
    filhos: [
      { rota: '/estoque', rotulo: 'Estoque', icone: 'inventory_2' },
      { rota: '/insumos', rotulo: 'Insumos', icone: 'science' },
      { rota: '/compras', rotulo: 'Compras', icone: 'shopping_cart' },
    ],
  },
  { rota: '/pagamentos', rotulo: 'Pagamentos', icone: 'credit_card', admin: true },
  {
    rota: '/financeiro',
    rotulo: 'Financeiro',
    icone: 'payments',
    admin: true,
    filhos: [
      { rota: '/financeiro', rotulo: 'Visão Geral', icone: 'dashboard' },
      { rota: '/financeiro/pagamentos-online', rotulo: 'Pagamentos Online', icone: 'credit_card' },
      { rota: '/financeiro/contas', rotulo: 'Contas', icone: 'account_balance' },
      { rota: '/financeiro/fluxo-caixa', rotulo: 'Fluxo de Caixa', icone: 'swap_vert' },
      { rota: '/financeiro/dre', rotulo: 'DRE', icone: 'assessment' },
      { rota: '/financeiro/conciliacao', rotulo: 'Conciliação', icone: 'compare_arrows' },
      { rota: '/financeiro/split', rotulo: 'Split', icone: 'call_split' },
      { rota: '/financeiro/caixa', rotulo: 'Caixa', icone: 'point_of_sale' },
    ],
  },
  { rota: '/comunicacao', rotulo: 'Comunicação', icone: 'forum', admin: true },
  { rota: '/inteligencia', rotulo: 'Inteligência', icone: 'psychology', admin: true },
  {
    rota: '/configuracoes',
    rotulo: 'Configurações',
    icone: 'settings',
    admin: true,
    filhos: [
      { rota: '/cms', rotulo: 'Site / Quartos', icone: 'web' },
      { rota: '/estabelecimento', rotulo: 'Pousada / Hotel', icone: 'home' },
      { rota: '/funcionarios', rotulo: 'Administrador', icone: 'lock_open' },
      { rota: '/integracoes', rotulo: 'Integrações', icone: 'cable' },
      { rota: '/auditoria', rotulo: 'Auditoria', icone: 'fact_check' },
    ],
  },
];
import { patchState, signalStore, withComputed, withHooks, withMethods, withProps, withState } from '@ngrx/signals';

interface ShellState {
  aberta: boolean;
  grupoAberto: string | null;
  url: string;
  menuUser: boolean;
}

export const ShellStore = signalStore(
  withState<ShellState>({
    aberta: window.innerWidth > 768,
    grupoAberto: null,
    url: '',
    menuUser: false,
  }),
  withProps(() => {
    return {
      hoje: new Intl.DateTimeFormat('pt-BR', {
    weekday: 'short',
    day: '2-digit',
    month: 'short',
  }).format(new Date()),
    };
  }),
  withComputed((store, auth = inject(AuthStore)) => ({
    nav: computed(() => NAV.filter((i) => !i.admin || auth.isAdmin())),
  })),
  withComputed((store) => ({
    pagina: computed<{ titulo: string; grupo: string | null }>(() => {
    const url = store.url();
    let melhor: { titulo: string; grupo: string | null; peso: number } | null = null;
    for (const item of NAV) {
      for (const folha of item.filhos ?? [item]) {
        if (!casaRota(url, folha.rota)) continue;
        if (!melhor || folha.rota.length > melhor.peso) {
          melhor = {
            titulo: folha.rotulo,
            grupo: item.filhos ? item.rotulo : null,
            peso: folha.rota.length,
          };
        }
      }
    }
    return melhor ?? { titulo: 'Painel', grupo: null };
  }),
  })),
  withComputed((store, rt = inject(RealtimeService)) => ({
    onlineVisiveis: computed(() => rt.presentes().slice(0, 4)),
    onlineNomes: computed(() =>
      rt.presentes().map((p) => p.nome).join(', '),
    ),
  })),
  withComputed((store) => ({
    usuario: computed(() => {
      const auth = inject(AuthStore);
    const u = auth.user();
    const partes = (u?.nome ?? '').trim().split(/\s+/).filter(Boolean);
    const iniciais = (
      (partes[0]?.[0] ?? '') + (partes.length > 1 ? partes[partes.length - 1][0] : '')
    ).toUpperCase();
    return {
      nome: u?.nome ?? '',
      login: u?.login ?? '',
      papel: u?.nivel_nome ?? '',
      iniciais: iniciais || '?',
    };
  }),
  })),
  withMethods(
    (store,
      auth = inject(AuthStore),
      rt = inject(RealtimeService),
      notifs = inject(NotificacoesService),
      router = inject(Router),
    ) => {
      return {
        alternarMenuUser(): void {
                patchState(store, { menuUser: !store.menuUser() });
              },
        definirMenuUser(v: boolean): void {
                patchState(store, { menuUser: v });
              },
        definirAberta(v: boolean): void {
                patchState(store, { aberta: v });
              },

        iniciais(nome: string): string {
            const partes = nome.trim().split(/\s+/).filter(Boolean);
            const i = (
              (partes[0]?.[0] ?? '') + (partes.length > 1 ? partes[partes.length - 1][0] : '')
            ).toUpperCase();
            return i || '?';
          },
        /** Rota atual dentro de um grupo → mantém ele aberto. */
        sincronizarGrupoComRota(): void {
            const grupo = NAV.find((i) => this.grupoAtivo(i));
            if (grupo) patchState(store, { grupoAberto: grupo.rotulo });
          },
        grupoAtivo(item: NavItem): boolean {
            const url = store.url();
            return !!item.filhos?.some((f) => casaRota(url, f.rota));
          },
        /**
           * Filho cuja rota é prefixo de um irmão (ex.: /financeiro × /financeiro/dre)
           * só acende com match exato — senão dois subitens ficam ativos juntos.
           */
        opcoesAtivo(pai: NavItem, filho: NavItem): IsActiveMatchOptions {
            const prefixoDeIrmao = !!pai.filhos?.some(
              (f) => f !== filho && f.rota.startsWith(filho.rota + '/'),
            );
            return prefixoDeIrmao ? ATIVO_EXATO : ATIVO_PREFIXO;
          },
        /** Hamburger: desktop alterna rail↔full; mobile abre/fecha overlay. */
        alternar(): void {
            patchState(store, { aberta: ((v) => !v)(store.aberta()) });
          },
        alternarGrupo(item: NavItem, ev: Event): void {
            // sidebar recolhida (desktop): expande e já abre o grupo
            if (window.innerWidth > 768 && !store.aberta()) patchState(store, { aberta: true });
            const abrindo = store.grupoAberto() !== item.rotulo;
            patchState(store, { grupoAberto: abrindo ? item.rotulo : null });
            // após a animação, garante o grupo inteiro visível dentro da lista
            const grupo = (ev.currentTarget as HTMLElement).parentElement;
            if (abrindo && grupo) {
              setTimeout(
                () => grupo.scrollIntoView({ block: 'nearest', behavior: 'smooth' }),
                ANIMACAO_GRUPO_MS,
              );
            }
          },
        /** Fecha a overlay após navegar — só em viewport mobile. */
        clicouNav(): void {
            if (window.innerWidth <= 768) patchState(store, { aberta: false });
          },
        /** Clica numa notificação: marca como lida e navega ao contexto. */
        abrirNotificacao(n: Notificacao): void {
            notifs.ler(n);
            const idreserva = n.dados?.idreserva;
            if (idreserva) {
              notifs.fecharPainel();
              void router.navigate(['/reservas', idreserva]);
            }
          },
      };
    },
  ),
  withHooks({
    onInit(store,
        router = inject(Router),
        rt = inject(RealtimeService),
        notifs = inject(NotificacoesService)) {
      
      // abre o grupo da rota atual ao carregar e a cada navegação
          store.sincronizarGrupoComRota();
          router.events
            .pipe(filter((e): e is NavigationEnd => e instanceof NavigationEnd))
            .subscribe((e) => {
              patchState(store, { url: caminho(e.urlAfterRedirects) });
              patchState(store, { menuUser: false });
              store.sincronizarGrupoComRota();
            });
      rt.iniciar();
          notifs.iniciar();    },
    onDestroy(store,
        rt = inject(RealtimeService)) {
      
      rt.parar();    },
  }),
);
export type ShellStore = InstanceType<typeof ShellStore>;
