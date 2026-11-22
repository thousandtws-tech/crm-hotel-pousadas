// Integrações — NgRx SignalStore (padrão do projeto).
// Catálogo agrupado por categoria: Pagamentos (um card por provedor com
// Produção/Teste) e Comunicação. Credenciais são cifradas e write-only;
// aqui só aparecem estado, conta, sessão e cobertura.
import { computed, inject } from '@angular/core';
import {
  patchState,
  signalStore,
  withComputed,
  withHooks,
  withMethods,
  withProps,
  withState,
} from '@ngrx/signals';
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
  stripe: 'Stripe Checkout',
  pagbank: 'Checkout PagBank',
  mercadopago: 'Checkout Pro',
  zapi: 'WhatsApp Business',
  spedy: 'NFS-e de hospedagem',
  didit: 'Verificação de identidade (KYC)',
  channex: 'Channel manager (OTAs)',
  infobip: 'SMS transacional',
  serpro: 'FNRH — registro de hóspedes',
};

interface IntegracoesState {
  integracoes: M.IntegracaoView[];
  carregando: boolean;
  falhou: boolean;
}

export const IntegracoesStore = signalStore(
  withState<IntegracoesState>({ integracoes: [], carregando: true, falhou: false }),

  withProps(() => ({
    skel: [0, 1, 2],
    rotuloProvedor,
    rotuloAmbiente,
    estadoDe,
  })),

  withComputed(({ integracoes }) => {
    /** Um card por provedor, ambientes na ordem Produção → Teste. */
    const grupos = computed<ProvedorGrupo[]>(() => {
      const porPar = new Map<string, M.IntegracaoView>(
        integracoes().map((i) => [`${i.provedor}/${i.ambiente}`, i]),
      );
      return ORDEM_PROVEDOR.map((provedor) => ({
        provedor,
        producao: porPar.get(`${provedor}/producao`) ?? null,
        teste: porPar.get(`${provedor}/teste`) ?? null,
      })).filter((g) => g.producao !== null || g.teste !== null);
    });

    /** Faixa do topo é só cobrança — o padrão WhatsApp aparece no card Z-API. */
    const padraoSite = computed(
      () => integracoes().find((i) => i.categoria === 'pagamento' && i.padrao_site) ?? null,
    );

    return {
      grupos,

      /** Seções na ordem Pagamentos → Comunicação, sem categorias vazias. */
      secoes: computed<CategoriaSecao[]>(() =>
        ORDEM_CATEGORIA.map((categoria) => ({
          categoria,
          rotulo: ROTULO_CATEGORIA[categoria],
          grupos: grupos().filter((g) => CATEGORIA_PROVEDOR[g.provedor] === categoria),
        })).filter((s) => s.grupos.length > 0),
      ),

      padraoSite,

      /** Frase da faixa: quem cobra o site — padrão, env legado ou nada. */
      descricaoPadrao: computed(() => {
        const p = padraoSite();
        if (p) {
          return `${rotuloProvedor(p.provedor)} · ${rotuloAmbiente(p.ambiente)} é o provedor padrão.`;
        }
        const legado = integracoes().find(
          (i) =>
            i.provedor === 'stripe' &&
            i.ambiente === 'producao' &&
            i.estado === 'gerenciado_pelo_ambiente',
        );
        if (legado) {
          return 'Stripe · Produção via variáveis de ambiente — defina um padrão para gerenciar por aqui.';
        }
        return 'Nenhum provedor padrão — configure uma integração e defina como padrão.';
      }),
    };
  }),

  withMethods(
    (
      store,
      api = inject(IntegracoesApi),
      notify = inject(NotifyService),
      tour = inject(TourService),
    ) => {
      const dataBr = (iso: string): string =>
        new Date(iso).toLocaleDateString('pt-BR', {
          day: '2-digit',
          month: '2-digit',
          year: 'numeric',
        });

      /** Z-API: o que interessa na listagem é a sessão — número ou pareamento. */
      const resumoZapi = (i: M.IntegracaoView): string => {
        const s = sessaoZapi(i);
        if (s?.conectado) {
          return s.telefone ? `Número ${s.telefone}` : 'Sessão ativa';
        }
        if (i.estado === 'nao_configurada') {
          return 'Toque para configurar';
        }
        if (s?.desconectado_em) {
          return `Desconectado em ${dataBr(s.desconectado_em)} — leia um novo QR Code`;
        }
        return 'Aguardando pareamento do WhatsApp';
      };

      return {
        carregar(): void {
          patchState(store, { carregando: true, falhou: false });
          api.listar().subscribe({
            next: (l) => patchState(store, { integracoes: l, carregando: false }),
            error: () => {
              patchState(store, { carregando: false, falhou: true });
              notify.erroMsg('Falha ao carregar as integrações.');
            },
          });
        },

        descriptorDe(p: M.ProvedorIntegracao): string {
          return DESCRITOR_PROVEDOR[p] ?? '';
        },

        /** Sessão WhatsApp ativa — credencial válida não implica pareamento. */
        sessaoConectada(i: M.IntegracaoView): boolean {
          return sessaoZapi(i)?.conectado === true;
        },

        /** Linha secundária: conta verificada, cobertura de credenciais ou dica. */
        resumoDe(i: M.IntegracaoView): string {
          if (i.provedor === 'zapi') {
            return resumoZapi(i);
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
          return i.habilitado ? 'Habilitada' : 'Toque para configurar';
        },

        dataBr,

        iniciarTour(): void {
          tour.iniciar([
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
              popover: {
                title: 'Um card por provedor',
                description:
                  'Cada card mostra estado, webhooks recebidos e o botão de ' +
                  'configuração do ambiente (<b>teste</b> e <b>produção</b> são ' +
                  'escopos separados).',
              },
            },
          ]);
        },
      };
    },
  ),

  withHooks({
    onInit: (store) => store.carregar(),
  }),
);
