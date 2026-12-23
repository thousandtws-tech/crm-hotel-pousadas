// Estado do catálogo e das configurações exibidas por ambiente.
import { OnInit, computed, inject, signal, Directive } from '@angular/core';
import { IntegracoesApi } from '@core/api/integracoes.api';
import { NotifyService } from '@core/services/notify.service';
import { TourService } from '@core/services/tour.service';
import * as M from '@core/models';
import {
  CAMPOS_POR_PROVEDOR,
  CATEGORIA_PROVEDOR,
  ORDEM_CATEGORIA,
  ORDEM_PROVEDOR,
  ROTULO_CATEGORIA,
  estadoDe,
  rotuloAmbiente,
  rotuloProvedor,
  sessaoZapi,
} from './integracoes.const';

import { InfiniteApi } from '../../modules/infinitepay.component';

interface ProvedorGrupo {
  provedor: M.ProvedorIntegracao;
  producao: M.IntegracaoView | null;
  teste: M.IntegracaoView | null;
}

interface CategoriaSecao {
  categoria: M.CategoriaIntegracao;
  rotulo: string;
  grupos: ProvedorGrupo[];
}

/** Produto de checkout/canal implementado pelo adapter — factual, não marketing. */
const DESCRITOR_PROVEDOR: Record<M.ProvedorIntegracao, string> = {
  stripe: 'Pagamentos no site com Stripe Checkout',
  pagbank: 'Pagamentos no site com Checkout PagBank',
  mercadopago: 'Pagamentos no site com Checkout Pro',
  zapi: 'Mensagens de hóspedes pelo WhatsApp Business',
  spedy: 'NFS-e de hospedagem',
  didit: 'Verificação de identidade dos hóspedes',
  channex: 'Distribuição de reservas em canais de venda',
  infobip: 'Envio de notificações por SMS',
  resend: 'Envio de confirmações e avisos por e-mail',
  serpro: 'Ficha Nacional de Registro de Hóspedes',
  google: 'Marketing, mapas e ferramentas de trabalho',
  openai: 'Modelos GPT para a assistente do CRM',
  anthropic: 'Modelos Claude para a assistente do CRM',
  xai: 'Modelos Grok para a assistente do CRM',
  muse: 'Modelos Muse da Meta para a assistente do CRM',
};

const EXTENSAO_MARCA: Partial<Record<M.ProvedorIntegracao, string>> = {
  channex: 'webp',
  google: 'png',
  muse: 'png',
};

function normalizarBusca(texto: string): string {
  return texto
    .normalize('NFD')
    .replace(/\p{Diacritic}/gu, '')
    .toLowerCase()
    .trim();
}

/**
 * Catálogo agrupado por categoria e provedor, com os ambientes retornados pela API.
 * A faixa de cobranças identifica o provedor que atende o checkout do site.
 */
@Directive()
export abstract class IntegracoesStore implements OnInit {
  private readonly api = inject(IntegracoesApi);
  private readonly infinite = inject(InfiniteApi);
  protected readonly checkoutAtivo = signal<boolean | null>(null);
  protected readonly exibirInfinite = computed(() =>
    !this.apenasAtencao() && (!this.categoria() || this.categoria() === 'pagamento') &&
    'infinitepay infinite pay pagamentos checkout pix cartão reservas comandas'.includes(normalizarBusca(this.busca()))
  );
  protected readonly totalVisivel = computed(() => this.gruposFiltrados().length + Number(this.exibirInfinite()));
  private readonly notify = inject(NotifyService);
  private readonly tour = inject(TourService);

  protected readonly integracoes = signal<M.IntegracaoView[]>([]);
  protected readonly carregando = signal(true);
  protected readonly falhou = signal(false);
  protected readonly skel = [0, 1, 2];
  protected readonly busca = signal('');
  protected readonly categoria = signal<M.CategoriaIntegracao | ''>('');
  protected readonly apenasAtencao = signal(false);

  protected readonly rotuloProvedor = rotuloProvedor;
  protected readonly estadoDe = estadoDe;

  /** Um card por provedor, ambientes na ordem Produção → Teste. */
  protected readonly grupos = computed<ProvedorGrupo[]>(() => {
    const porPar = new Map<string, M.IntegracaoView>(
      this.integracoes().map((i) => [`${i.provedor}/${i.ambiente}`, i]),
    );
    return ORDEM_PROVEDOR.map((provedor) => ({
      provedor,
      producao: porPar.get(`${provedor}/producao`) ?? null,
      teste: porPar.get(`${provedor}/teste`) ?? null,
    })).filter((g) => g.producao !== null || g.teste !== null);
  });

  protected readonly categorias = computed(() =>
    ORDEM_CATEGORIA.filter((c) => c === 'pagamento' || this.grupos().some((g) => CATEGORIA_PROVEDOR[g.provedor] === c)),
  );
  protected readonly rotuloCategoria = ROTULO_CATEGORIA;

  protected readonly gruposFiltrados = computed(() => {
    const busca = normalizarBusca(this.busca());
    const categoria = this.categoria();
    const apenasAtencao = this.apenasAtencao();
    return this.grupos().filter(({ provedor, producao }) => {
      const cat = CATEGORIA_PROVEDOR[provedor];
      const texto = normalizarBusca(
        `${rotuloProvedor(provedor)} ${DESCRITOR_PROVEDOR[provedor]} ${ROTULO_CATEGORIA[cat]}`,
      );
      return (
        (!categoria || cat === categoria) &&
        (!apenasAtencao || this.requerAtencao(producao)) &&
        texto.includes(busca)
      );
    });
  });

  protected readonly secoes = computed<CategoriaSecao[]>(() =>
    this.categorias()
      .map((categoria) => ({
        categoria,
        rotulo: ROTULO_CATEGORIA[categoria],
        grupos: this.gruposFiltrados().filter((g) => CATEGORIA_PROVEDOR[g.provedor] === categoria),
      }))
      .filter((s) => s.grupos.length > 0 || (s.categoria === 'pagamento' && this.exibirInfinite())),
  );

  protected readonly resumoProducao = computed(() => {
    const producao = this.grupos().map((g) => g.producao);
    return {
      ativas: Number(this.checkoutAtivo() === true) + producao.filter((i) => i?.estado === 'ativa' && !this.requerAtencao(i)).length,
      atencao: producao.filter((i) => this.requerAtencao(i)).length,
    };
  });

  protected readonly padraoSite = computed(
    () => this.integracoes().find((i) => i.categoria === 'pagamento' && i.padrao_site) ?? null,
  );

  protected readonly provedorCheckout = computed(
    () =>
      this.padraoSite() ??
      this.integracoes().find(
        (i) =>
          i.provedor === 'stripe' &&
          i.ambiente === 'producao' &&
          i.estado === 'gerenciado_pelo_ambiente',
      ) ??
      null,
  );

  protected readonly descricaoPadrao = computed(() => {
    const p = this.padraoSite();
    if (p) {
      return `${rotuloProvedor(p.provedor)} · ${rotuloAmbiente(p.ambiente)} é o provedor padrão.`;
    }
    if (this.provedorCheckout()) {
      return 'Stripe · Produção via variáveis de ambiente — defina um padrão para gerenciar por aqui.';
    }
    return 'Nenhum provedor padrão — configure uma integração e defina como padrão.';
  });

  ngOnInit(): void {
    this.carregar();
  }

  protected carregar(): void {
    this.infinite.options().subscribe({
      next: r => this.checkoutAtivo.set(r.ativo === true),
      error: () => this.checkoutAtivo.set(null),
    });
    this.carregando.set(true);
    this.falhou.set(false);
    this.api.listar().subscribe({
      next: (l) => {
        this.integracoes.set(l);
        this.carregando.set(false);
      },
      error: () => {
        this.carregando.set(false);
        this.falhou.set(true);
        this.notify.erroMsg('Falha ao carregar as integrações.');
      },
    });
  }

  protected descriptorDe(p: M.ProvedorIntegracao): string {
    return DESCRITOR_PROVEDOR[p] ?? '';
  }

  protected marcaDe(provedor: M.ProvedorIntegracao): string {
    return `/marcas-integracoes/${provedor}.${EXTENSAO_MARCA[provedor] ?? 'svg'}`;
  }

  protected selecionarCategoria(valor: string): void {
    this.categoria.set(this.categorias().find((categoria) => categoria === valor) ?? '');
  }

  protected limparFiltros(): void {
    this.busca.set('');
    this.categoria.set('');
    this.apenasAtencao.set(false);
  }

  private requerAtencao(integracao: M.IntegracaoView | null): boolean {
    return (
      integracao !== null &&
      (integracao.estado === 'pendente' ||
        integracao.estado === 'falha' ||
        (integracao.estado === 'ativa' &&
          integracao.provedor === 'zapi' &&
          !this.sessaoConectada(integracao)))
    );
  }

  /** Sessão WhatsApp ativa — credencial válida não implica pareamento. */
  protected sessaoConectada(i: M.IntegracaoView): boolean {
    return sessaoZapi(i)?.conectado === true;
  }

  /** Linha secundária: conta verificada, cobertura de credenciais ou dica. */
  protected resumoDe(i: M.IntegracaoView): string {
    if (i.provedor === 'zapi') {
      return this.resumoZapi(i);
    }
    if (i.nome_conta) {
      return `Conta ${i.nome_conta}`;
    }
    const configuradas = Object.values(i.segredos?.campos ?? {}).filter(Boolean).length;
    const total = CAMPOS_POR_PROVEDOR[i.provedor]?.length ?? 0;
    if (configuradas > 0 && total > 0) {
      return `${configuradas} de ${total} credenciais configuradas`;
    }
    if (i.ultima_verificacao_em && i.verificacao_status === 'ok') {
      return `Verificada em ${this.dataBr(i.ultima_verificacao_em)}`;
    }
    return '';
  }

  /** Z-API: o que interessa na listagem é a sessão — número ou pareamento. */
  private resumoZapi(i: M.IntegracaoView): string {
    const s = sessaoZapi(i);
    if (s?.conectado) {
      return s.telefone ? `Número ${s.telefone}` : 'Sessão ativa';
    }
    if (i.estado === 'nao_configurada') {
      return '';
    }
    if (s?.desconectado_em) {
      return `Desconectado em ${this.dataBr(s.desconectado_em)} — leia um novo QR Code`;
    }
    return 'Aguardando pareamento do WhatsApp';
  }

  protected dataBr(iso: string): string {
    return new Date(iso).toLocaleDateString('pt-BR', {
      day: '2-digit',
      month: '2-digit',
      year: 'numeric',
    });
  }

  iniciarTour(): void {
    this.tour.iniciar([
      {
        popover: {
          title: 'Integrações',
          description:
            'Tudo que fala com o mundo exterior: <b>pagamentos do site</b>, ' +
            'WhatsApp, e-mail, channel manager e verificação de identidade. ' +
            'Credenciais ficam cifradas no servidor.',
        },
      },
      {
        element: '#tour-padrao',
        popover: {
          title: 'Provedor padrão do site',
          description:
            'Esta faixa mostra quem recebe as <b>novas cobranças do motor de ' +
            'reservas</b>. Sem padrão ativo, o site não cobra — configure ' +
            'antes de abrir vendas.',
          side: 'bottom',
        },
      },
      {
        element: '#tour-catalogo',
        popover: {
          title: 'Encontre um provedor',
          description:
            'Busque pelo nome ou filtre por categoria. Em cada card, abra a configuração ' +
            'de <b>produção</b> ou <b>teste</b> pelo link do ambiente correspondente.',
        },
      },
    ]);
  }
}
