// Lógica e estado de shell — separada da camada de UI (shell.component.ts).
// O componente herda os membros; templates e comportamento não mudam.
import { computed, Directive, inject, signal, OnInit, OnDestroy } from '@angular/core';
import { AppUpdateService } from '@core/services/app-update.service';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { BreakpointObserver } from '@angular/cdk/layout';
import { IsActiveMatchOptions, NavigationEnd, Router } from '@angular/router';
import { AuthStore } from '@core/services/auth.store';
import { IdentidadePousadaStore } from '@core/services/identidade-pousada.store';
import { RealtimeService } from '@core/services/realtime.service';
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
const TELA_MOVEL = '(max-width: 768px)';

/** Remove query string e fragment. */
function caminho(url: string): string {
  return url.split(/[?#]/)[0];
}

/** `url` é a própria rota ou está abaixo dela. */
function casaRota(url: string, rota: string): boolean {
  return url === rota || url.startsWith(rota + '/');
}

const ATENDIMENTO: NavItem[] = [
  { rota: '/dashboard', rotulo: 'Home', icone: 'grid_view' },
  { rota: '/recepcao', rotulo: 'Recepção', icone: 'room_service' },
  { rota: '/clientes', rotulo: 'Clientes', icone: 'person' },
  { rota: '/acomodacoes', rotulo: 'Acomodações', icone: 'hotel' },
  { rota: '/estacionamento', rotulo: 'Estacionamento', icone: 'directions_car' },
];
const SERVICOS: NavItem[] = [
  { rota: '/pdv', rotulo: 'PDV do restaurante', icone: 'point_of_sale' },
  { rota: '/frigobares', rotulo: 'Frigobar', icone: 'kitchen' },
  { rota: '/operacao', rotulo: 'Operação', icone: 'engineering', admin: true },
  { rota: '/suprimentos', rotulo: 'Suprimentos', icone: 'inventory_2' },
];
const GESTAO: NavItem[] = [
  { rota: '/operadoras', rotulo: 'Operadoras', icone: 'handshake' },
  { rota: '/contratos', rotulo: 'Contratos', icone: 'corporate_fare' },
  { rota: '/pagamentos', rotulo: 'Pagamentos', icone: 'credit_card', admin: true },
  {
    rota: '/financeiro',
    rotulo: 'Financeiro',
    icone: 'payments',
    admin: true,
    filhos: [
      { rota: '/financeiro', rotulo: 'Visão Geral', icone: 'dashboard' },
      { rota: '/financeiro/contas', rotulo: 'Contas', icone: 'account_balance' },
      { rota: '/financeiro/fluxo-caixa', rotulo: 'Fluxo de Caixa', icone: 'swap_vert' },
      { rota: '/financeiro/dre', rotulo: 'DRE', icone: 'assessment' },
      { rota: '/financeiro/conciliacao', rotulo: 'Conciliação', icone: 'compare_arrows' },
      { rota: '/financeiro/split', rotulo: 'Split', icone: 'call_split' },
      { rota: '/financeiro/infinitepay', rotulo: 'InfinitePay', icone: 'receipt_long' },
      { rota: '/financeiro/caixa', rotulo: 'Caixa', icone: 'point_of_sale' },
    ],
  },
  { rota: '/comunicacao', rotulo: 'Comunicação', icone: 'forum', admin: true },
  { rota: '/inteligencia', rotulo: 'Inteligência', icone: 'psychology', admin: true },
  { rota: '/ia', rotulo: 'Chat IA', icone: 'chat_bubble_outline', admin: true },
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
    ],
  },
];
const SECOES_NAV = [
  { rotulo: 'Atendimento', itens: ATENDIMENTO },
  { rotulo: 'Serviços', itens: SERVICOS },
  { rotulo: 'Gestão', itens: GESTAO },
];
const NAV = SECOES_NAV.flatMap((secao) => secao.itens);

@Directive()
export abstract class ShellStore implements OnInit, OnDestroy {
  protected readonly auth = inject(AuthStore);
  protected readonly versaoDestaAba = inject(AppUpdateService).currentRelease;
  protected readonly pousada = inject(IdentidadePousadaStore);
  protected readonly rt = inject(RealtimeService);
  protected readonly notifs = inject(NotificacoesService);
  private readonly router = inject(Router);
  private readonly breakpoints = inject(BreakpointObserver);
  protected readonly movel = signal(this.breakpoints.isMatched(TELA_MOVEL));
  private readonly desktopExpandido = signal(true);
  private readonly menuMovel = signal(false);
  protected readonly menuMovelAberto = computed(() => this.movel() && this.menuMovel());
  protected readonly aberta = computed(() =>
    this.movel() ? this.menuMovel() : this.desktopExpandido(),
  );

  /** Itens visíveis — filtra por permissão. */
  protected readonly nav = computed(() =>
    SECOES_NAV.map((secao) => ({
      ...secao,
      itens: secao.itens.filter((i) => !i.admin || this.auth.isAdmin()),
    })),
  );

  /** Rótulo do grupo aberto no dropdown — null = todos fechados. */
  protected readonly grupoAberto = signal<string | null>(null);

  /** Caminho atual (sem query/fragment) — fonte do título e do grupo ativo. */
  private readonly url = signal(caminho(this.router.url));

  /** Título do header: item do menu com a rota mais específica que casa. */
  protected readonly pagina = computed<{ titulo: string; grupo: string | null }>(() => {
    const url = this.url();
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
  });

  protected readonly menuUser = signal(false);
  protected readonly onlineVisiveis = computed(() => this.rt.presentes().slice(0, 4));
  protected readonly onlineNomes = computed(() =>
    this.rt.presentes().map((p) => p.nome).join(', '),
  );
  protected iniciais(nome: string): string {
    const partes = nome.trim().split(/\s+/).filter(Boolean);
    const i = (
      (partes[0]?.[0] ?? '') + (partes.length > 1 ? partes[partes.length - 1][0] : '')
    ).toUpperCase();
    return i || '?';
  }
  protected readonly usuario = computed(() => {
    const u = this.auth.user();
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
  });

  protected readonly hoje = new Intl.DateTimeFormat('pt-BR', {
    weekday: 'short',
    day: '2-digit',
    month: 'short',
  }).format(new Date());

  constructor() {
    this.breakpoints.observe(TELA_MOVEL).pipe(takeUntilDestroyed()).subscribe(({ matches }) => {
      this.movel.set(matches);
      if (!matches) this.menuMovel.set(false);
    });
    // abre o grupo da rota atual ao carregar e a cada navegação
    this.sincronizarGrupoComRota();
    this.router.events
      .pipe(filter((e): e is NavigationEnd => e instanceof NavigationEnd), takeUntilDestroyed())
      .subscribe((e) => {
        this.url.set(caminho(e.urlAfterRedirects));
        this.menuUser.set(false);
        this.menuMovel.set(false);
        this.sincronizarGrupoComRota();
      });
  }

  /** Rota atual dentro de um grupo → mantém ele aberto. */
  private sincronizarGrupoComRota(): void {
    const grupo = NAV.find((i) => this.grupoAtivo(i));
    if (grupo) this.grupoAberto.set(grupo.rotulo);
  }

  protected grupoAtivo(item: NavItem): boolean {
    const url = this.url();
    return !!item.filhos?.some((f) => casaRota(url, f.rota));
  }

  /**
   * Filho cuja rota é prefixo de um irmão (ex.: /financeiro × /financeiro/dre)
   * só acende com match exato — senão dois subitens ficam ativos juntos.
   */
  protected opcoesAtivo(pai: NavItem, filho: NavItem): IsActiveMatchOptions {
    const prefixoDeIrmao = !!pai.filhos?.some(
      (f) => f !== filho && f.rota.startsWith(filho.rota + '/'),
    );
    return prefixoDeIrmao ? ATIVO_EXATO : ATIVO_PREFIXO;
  }

  /** Hamburger: desktop alterna rail↔full; mobile abre/fecha overlay. */
  protected alternar(): void {
    const estado = this.movel() ? this.menuMovel : this.desktopExpandido;
    estado.update((v) => !v);
  }

  protected alternarGrupo(item: NavItem): void {
    const abrindo = !this.aberta() || this.grupoAberto() !== item.rotulo;
    if (!this.movel()) this.desktopExpandido.set(true);
    this.grupoAberto.set(abrindo ? item.rotulo : null);
  }

  protected fecharMenuMovel(foco: HTMLButtonElement): void {
    if (!this.menuMovelAberto()) return;
    this.menuMovel.set(false);
    requestAnimationFrame(() => foco.focus());
  }

  ngOnInit(): void {
    this.rt.iniciar();
    this.notifs.iniciar();
  }

  ngOnDestroy(): void {
    this.rt.parar();
  }

  /** Clica numa notificação: marca como lida e navega ao contexto. */
  abrirNotificacao(n: Notificacao): void {
    this.notifs.ler(n);
    const idreserva = n.dados?.idreserva;
    if (idreserva) {
      this.notifs.fecharPainel();
      void this.router.navigate(['/reservas', idreserva]);
    }
  }
}
