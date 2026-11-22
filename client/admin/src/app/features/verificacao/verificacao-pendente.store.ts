// Verificação pendente — NgRx SignalStore (padrão do projeto).
import { computed, inject } from '@angular/core';
import { Router } from '@angular/router';
import {
  patchState,
  signalStore,
  withComputed,
  withHooks,
  withMethods,
  withState,
} from '@ngrx/signals';
import { VerificacaoApi } from '@core/api/verificacao.api';
import { AuthStore } from '@core/services/auth.store';
import { NotifyService } from '@core/services/notify.service';
import { invalidarCacheVerificacao, marcarBypassAdmin } from '@core/guards/verificacao.guard';
import type { MinhaVerificacao, StatusVerificacao } from '@core/models';

const POLL_MS = 10_000;

interface VerificacaoState {
  v: MinhaVerificacao | null;
  criando: boolean;
  criarDisponivel: boolean;
  ultimoCheck: string | null;
}

export const VerificacaoPendenteStore = signalStore(
  withState<VerificacaoState>({
    v: null,
    criando: false,
    criarDisponivel: true,
    ultimoCheck: null,
  }),

  withComputed(({ v }) => {
    const aprovada = computed(() => v()?.aprovada === true);
    const recusada = computed(() => {
      const s = v()?.status;
      return s === 'recusada' || s === 'kyc_expirada';
    });
    const pendente = computed(() => {
      const s = v()?.status;
      return s !== undefined && !aprovada() && !recusada();
    });
    const icone = computed(() => {
      if (aprovada()) return 'verified_user';
      const s: StatusVerificacao | undefined = v()?.status;
      if (s === 'em_andamento' || s === 'em_revisao' || s === 'reenviada') return 'hourglass_top';
      if (recusada()) return 'gpp_bad';
      return 'shield';
    });
    const titulo = computed(() => {
      if (aprovada()) return 'Identidade verificada';
      if (recusada()) return 'Verificação não concluída';
      return 'Verifique sua identidade';
    });
    const subtitulo = computed(() => {
      if (aprovada()) return 'Tudo certo — você já pode usar o sistema.';
      if (recusada()) return 'Não foi possível confirmar sua identidade desta vez.';
      return 'Para proteger o acesso ao painel, todos os funcionários precisam validar a identidade uma única vez. O processo abre em uma página segura e leva menos de um minuto.';
    });
    return { aprovada, recusada, pendente, icone, titulo, subtitulo };
  }),

  withMethods(
    (
      store,
      api = inject(VerificacaoApi),
      auth = inject(AuthStore),
      router = inject(Router),
      notify = inject(NotifyService),
    ) => {
      let timer: ReturnType<typeof setInterval> | null = null;

      const parar = (): void => {
        if (timer) clearInterval(timer);
      };

      const atualizar = (): void => {
        api.minha().subscribe({
          next: (v) => {
            patchState(store, {
              v,
              ultimoCheck: new Date().toLocaleTimeString('pt-BR'),
            });
            if (v.aprovada || !v.bloqueado) {
              parar();
              invalidarCacheVerificacao();
              setTimeout(() => void router.navigateByUrl('/'), 900);
            }
          },
          error: () => undefined,
        });
      };

      return {
        iniciar(): void {
          atualizar();
          timer = setInterval(atualizar, POLL_MS);
        },

        parar,

        criarSessao(): void {
          patchState(store, { criando: true });
          api.minhaSessao().subscribe({
            next: (s) => {
              const v = store.v();
              patchState(store, {
                criando: false,
                ...(v ? { v: { ...v, url: s.url, status: s.status } } : {}),
              });
              window.open(s.url, '_blank', 'noopener');
            },
            error: (e) => {
              patchState(store, {
                criando: false,
                ...(e?.status === 400 || e?.status === 409
                  ? { criarDisponivel: false }
                  : {}),
              });
              notify.erro(e?.error?.message ?? 'Não foi possível gerar o link de verificação.');
            },
          });
        },

        abrir(): void {
          const url = store.v()?.url;
          if (url) window.open(url, '_blank', 'noopener');
        },

        bypass(): void {
          marcarBypassAdmin();
          notify.ok('Acesso de administrador liberado nesta aba.');
          void router.navigateByUrl('/');
        },

        sair(): void {
          auth.logout();
          void router.navigateByUrl('/login');
        },
      };
    },
  ),

  withHooks({
    onInit: (store) => store.iniciar(),
    onDestroy: (store) => store.parar(),
  }),
);
