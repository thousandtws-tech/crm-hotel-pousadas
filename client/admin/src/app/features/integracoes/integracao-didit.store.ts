// Integração Didit (KYC) — NgRx SignalStore (padrão do projeto).
// O input de rota `ambiente` fica no componente e é ligado via `vincular`.
import { computed, effect, inject, signal } from '@angular/core';
import { FormBuilder } from '@angular/forms';
import type { Signal } from '@angular/core';
import { FormControl } from '@angular/forms';
import {
  patchState,
  signalStore,
  withMethods,
  withProps,
  withState,
} from '@ngrx/signals';
import { IntegracoesApi } from '@core/api/integracoes.api';
import { VerificacaoApi } from '@core/api/verificacao.api';
import { NotifyService } from '@core/services/notify.service';
import { TourService } from '@core/services/tour.service';
import * as M from '@core/models';
import {
  CAMPOS_POR_PROVEDOR,
  CampoCredencial,
  ROTULO_AMBIENTE,
  estadoDe,
} from './integracoes.const';

export interface DiditRefs {
  ambiente: Signal<M.AmbienteIntegracao>;
}

interface DiditState {
  i: M.IntegracaoView | null;
  carregando: boolean;
  salvando: boolean;
  salvandoCfg: boolean;
  alternando: boolean;
  testando: boolean;
  registrandoHook: boolean;
  teste: M.TesteIntegracao | null;
  limpar: Record<string, boolean>;
}

export const IntegracaoDiditStore = signalStore(
  withState<DiditState>({
    i: null,
    carregando: true,
    salvando: false,
    salvandoCfg: false,
    alternando: false,
    testando: false,
    registrandoHook: false,
    teste: null,
    limpar: {},
  }),

  withProps(() => {
      const fb = inject(FormBuilder);
    return {
      campos: CAMPOS_POR_PROVEDOR['didit'] as CampoCredencial[],
      estadoDe,
      controles: new Map<string, FormControl<string>>(),
      fWorkflow: fb.nonNullable.control(''),
      fCallback: fb.nonNullable.control(''),
      fExigir: fb.nonNullable.control(false),
      rotuloAmb: computed(() => ROTULO_AMBIENTE['producao']),
    };
  }),

  withMethods(
    (
      store,
      api = inject(IntegracoesApi),
      verificacao = inject(VerificacaoApi),
      notify = inject(NotifyService),
      tour = inject(TourService),
      fb = inject(FormBuilder),
    ) => {
      let refs: DiditRefs | null = null;

      return {
        /** Liga o input de rota e arma o efeito de recarga — construtor. */
        vincular(r: DiditRefs): void {
          refs = r;
          store.rotuloAmb = computed(() => ROTULO_AMBIENTE[r.ambiente()]);
          effect(() => {
            r.ambiente();
            this.carregar();
          });
        },

        controle(nome: string): FormControl<string> {
          let c = store.controles.get(nome);
          if (!c) {
            c = fb.nonNullable.control('');
            store.controles.set(nome, c);
          }
          return c;
        },

        configurado(c: CampoCredencial): boolean {
          return store.i()?.segredos.campos[c.nome] === true;
        },

        toggleLimpar(nome: string): void {
          patchState(store, { limpar: { ...store.limpar(), [nome]: !store.limpar()[nome] } });
        },

        carregar(): void {
          if (!refs) return;
          patchState(store, { carregando: true });
          api.buscar('didit', refs.ambiente()).subscribe({
            next: (i) => {
              store.fWorkflow.setValue((i?.config?.['workflow_id'] as string) ?? '');
              store.fCallback.setValue((i?.config?.['callback_url'] as string) ?? '');
              store.fExigir.setValue(i?.config?.['exigir_verificacao'] === true);
              patchState(store, { i, carregando: false });
            },
            error: () => patchState(store, { i: null, carregando: false }),
          });
        },

        salvar(): void {
          if (!refs) return;
          const segredos: Record<string, string> = {};
          for (const c of store.campos) {
            const v = this.controle(c.nome).value.trim();
            if (store.limpar()[c.nome]) segredos[c.nome] = '';
            else if (v) segredos[c.nome] = v;
          }
          if (!Object.keys(segredos).length) {
            notify.aviso('Nada para salvar — preencha um campo ou marque Limpar.');
            return;
          }
          patchState(store, { salvando: true });
          api
            .salvar('didit', refs.ambiente(), {
              versao: store.i()?.versao ?? 0,
              segredos,
            })
            .subscribe({
              next: () => {
                patchState(store, { salvando: false, limpar: {} });
                for (const c of store.campos) this.controle(c.nome).setValue('');
                notify.ok('Credenciais salvas.');
                this.carregar();
              },
              error: (e) => {
                patchState(store, { salvando: false });
                notify.erro(e?.error?.message ?? 'Falha ao salvar.');
              },
            });
        },

        salvarConfig(): void {
          if (!refs) return;
          patchState(store, { salvandoCfg: true });
          verificacao
            .configurar(refs.ambiente(), {
              workflowId: store.fWorkflow.value.trim(),
              callbackUrl: store.fCallback.value.trim(),
              exigirVerificacao: store.fExigir.value,
            })
            .subscribe({
              next: () => {
                patchState(store, { salvandoCfg: false });
                notify.ok('Configuração salva.');
                this.carregar();
              },
              error: (e) => {
                patchState(store, { salvandoCfg: false });
                notify.erro(e?.error?.message ?? 'Falha ao salvar.');
              },
            });
        },

        alternar(int: M.IntegracaoView): void {
          patchState(store, { alternando: true });
          api.habilitacao(int.provedor, int.ambiente, !int.habilitado).subscribe({
            next: () => {
              patchState(store, { alternando: false });
              this.carregar();
            },
            error: (e) => {
              patchState(store, { alternando: false });
              notify.erro(e?.error?.message ?? 'Falha ao alterar.');
            },
          });
        },

        testar(): void {
          if (!refs) return;
          patchState(store, { testando: true, teste: null });
          api.testar('didit', refs.ambiente()).subscribe({
            next: (t) => patchState(store, { teste: t, testando: false }),
            error: (e) => {
              patchState(store, {
                testando: false,
                teste: {
                  verificacao_status: 'falha',
                  nome_conta: null,
                  mensagem: e?.error?.message ?? 'Falha.',
                },
              });
            },
          });
        },

        registrarWebhook(): void {
          if (!refs) return;
          patchState(store, { registrandoHook: true });
          verificacao.registrarWebhook(refs.ambiente()).subscribe({
            next: () => {
              patchState(store, { registrandoHook: false });
              notify.ok('Webhook registrado — segredo capturado e guardado.');
              this.carregar();
            },
            error: (e) => {
              patchState(store, { registrandoHook: false });
              notify.erro(e?.error?.message ?? 'Falha ao registrar webhook.');
            },
          });
        },

        copiar(texto: string): void {
          navigator.clipboard.writeText(texto).then(() => notify.ok('URL copiada.'));
        },

        iniciarTour(): void {
          tour.iniciar([
            {
              popover: {
                title: 'Didit — verificação de identidade',
                description:
                  'KYC dos funcionários em sessão hospedada: documento, ' +
                  '<b>biometria facial</b> e análise de IP. O resultado volta por ' +
                  'webhook.',
              },
            },
            {
              element: '#tour-cab',
              popover: {
                title: 'Estado da integração',
                description:
                  'O selo mostra se o provedor está ativo neste ambiente. ' +
                  'Credenciais e URL de retorno se configuram mais abaixo.',
                side: 'bottom',
              },
            },
          ]);
        },
      };
    },
  ),
);
