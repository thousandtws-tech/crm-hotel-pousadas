// Lógica e estado de integracao-detalhe — separada da camada de UI (integracao-detalhe.component.ts).
// O componente herda os membros; templates e comportamento não mudam.
import { HttpErrorResponse } from '@angular/common/http';
import { FormBuilder } from '@angular/forms';
import { computed, effect, inject, input } from '@angular/core';
import { FormControl } from '@angular/forms';
import { IntegracoesApi } from '@core/api/integracoes.api';
import { NotifyService } from '@core/services/notify.service';
import { TourService } from '@core/services/tour.service';
import * as M from '@core/models';
import { colunasEventos } from './colunas-eventos';
import { CAMPOS_POR_PROVEDOR, ROTULO_EVENTO, CampoCredencial, estadoDe, rotuloAmbiente, rotuloProvedor } from './integracoes.const';

const PROVEDORES: M.ProvedorPagamento[] = ['stripe', 'pagbank', 'mercadopago'];
const AMBIENTES: M.AmbienteIntegracao[] = ['producao', 'teste'];

/**
 * Detalhe de um par (provedor × ambiente): credenciais write-only, webhook
 * para copiar, habilitação, teste ao vivo, padrão do site e eventos recebidos.
 * Segredos nunca são exibidos — só o estado configurado/não-configurado.
 */
import { patchState, signalStore, withComputed, withHooks, withMethods, withProps, withState } from '@ngrx/signals';
import type { Signal } from "@angular/core";

export interface IntegracaoDetalheRefs {
  provedor: Signal<M.ProvedorPagamento>;
  ambiente: Signal<M.AmbienteIntegracao>;
}

interface IntegracaoDetalheState {
  refs: IntegracaoDetalheRefs | null;
  i: M.IntegracaoView | null;
  eventos: M.EventoIntegracaoView[];
  carregando: boolean;
  falhou: boolean;
  carregandoEventos: boolean;
  salvando: boolean;
  alternando: boolean;
  testando: boolean;
  teste: M.TesteIntegracao | null;
  definindo: boolean;
  conflito: boolean;
  limpar: Record<string, boolean>;
}

export const IntegracaoDetalheStore = signalStore(
  withState<IntegracaoDetalheState>({
    refs: null,
    i: null,
    eventos: [],
    carregando: true,
    falhou: false,
    carregandoEventos: false,
    salvando: false,
    alternando: false,
    testando: false,
    teste: null,
    definindo: false,
    conflito: false,
    limpar: {},
  }),
  withProps(() => {
      const fb = inject(FormBuilder);
    return {
      controles: {} as Record<string, FormControl<string>>,
      colsEventos: colunasEventos((t: string) => t),
      fNomeConta: fb.nonNullable.control(''),
      rotuloProvedor: rotuloProvedor,
      rotuloAmbiente: rotuloAmbiente,
      estadoDe: estadoDe,
    };
  }),
  withComputed((store) => ({
    campos: computed<CampoCredencial[]>(
    () => CAMPOS_POR_PROVEDOR[store.refs()!.provedor()] ?? [],
  ),
  })),
  withMethods(
    (store,
      api = inject(IntegracoesApi),
      notify = inject(NotifyService),
      tour = inject(TourService),
      fb = inject(FormBuilder),
    ) => {

      return {
    /** Liga os inputs de rota e recarrega ao mudar. */
    vincularRefs(r: IntegracaoDetalheRefs): void {
      patchState(store, { refs: r });
    },
        /** Controle reativo do campo de credencial — vazio = manter valor atual. */
        controle(nome: string): FormControl<string> {
            return store.controles[nome] ?? (store.controles[nome] = fb.nonNullable.control(''));
          },
        configurado(c: CampoCredencial): boolean {
            return store.i()?.segredos.campos[c.nome] === true;
          },
        alternarLimpar(nome: string): void {
            patchState(store, { limpar: ((m) => ({ ...m, [nome]: !m[nome] }))(store.limpar()) });
          },
        carregar(): void {
            patchState(store, { carregando: true });
            patchState(store, { falhou: false });
            patchState(store, { conflito: false });
            patchState(store, { teste: null });
            api.buscar(store.refs()!.provedor(), store.refs()!.ambiente()).subscribe({
              next: (i) => {
                patchState(store, { i: i });
                store.fNomeConta.setValue(i.nome_conta ?? '');
                for (const k of Object.keys(store.controles)) this.controle(k).setValue('');
                patchState(store, { limpar: {} });
                patchState(store, { carregando: false });
                this.carregarEventos();
              },
              error: () => {
                patchState(store, { carregando: false });
                patchState(store, { falhou: true });
                notify.erroMsg('Falha ao carregar a integração.');
              },
            });
          },
        carregarEventos(): void {
            patchState(store, { carregandoEventos: true });
            api.eventos(store.refs()!.provedor(), store.refs()!.ambiente()).subscribe({
              next: (l) => {
                patchState(store, { eventos: l });
                patchState(store, { carregandoEventos: false });
              },
              error: () => patchState(store, { carregandoEventos: false }),
            });
          },
        salvar(): void {
            const i = store.i();
            if (!i) return;
            const lim = store.limpar();
            const segredos: Record<string, string> = {};
            for (const c of store.campos()) {
              const v = this.controle(c.nome).value.trim();
              if (lim[c.nome]) segredos[c.nome] = '';
              else if (v) segredos[c.nome] = v;
            }
            const input: M.IntegracaoInput = {
              versao: i.versao,
              nome_conta: store.fNomeConta.value.trim(),
            };
            if (Object.keys(segredos).length) input.segredos = segredos;
        
            patchState(store, { salvando: true });
            api.salvar(i.provedor, i.ambiente, input).subscribe({
              next: (nova) => {
                patchState(store, { salvando: false });
                patchState(store, { i: nova });
                for (const k of Object.keys(store.controles)) this.controle(k).setValue('');
                patchState(store, { limpar: {} });
                notify.ok('Credenciais salvas.');
              },
              error: (e) => {
                patchState(store, { salvando: false });
                if (e instanceof HttpErrorResponse && e.status === 409) {
                  patchState(store, { conflito: true });
                  notify.aviso(
                    'Esta integração foi alterada por outro administrador — recarregue antes de salvar.',
                  );
                } else {
                  notify.erro(e);
                }
              },
            });
          },
        alternarHabilitado(i: M.IntegracaoView): void {
            patchState(store, { alternando: true });
            api.habilitacao(i.provedor, i.ambiente, !i.habilitado).subscribe({
              next: (nova) => {
                patchState(store, { alternando: false });
                patchState(store, { i: nova });
                notify.ok(nova.habilitado ? 'Integração habilitada.' : 'Integração desabilitada.');
              },
              error: (e) => {
                patchState(store, { alternando: false });
                notify.erro(e);
              },
            });
          },
        testar(): void {
            const i = store.i();
            if (!i) return;
            patchState(store, { testando: true });
            patchState(store, { teste: null });
            api.testar(i.provedor, i.ambiente).subscribe({
              next: (t) => {
                patchState(store, { testando: false });
                patchState(store, { teste: t });
                // A verificação atualiza o estado no backend — recarrega a visão.
                api.buscar(i.provedor, i.ambiente).subscribe({
                  next: (nova) => patchState(store, { i: nova }),
                });
              },
              error: (e) => {
                patchState(store, { testando: false });
                notify.erro(e);
              },
            });
          },
        definirPadrao(): void {
            const i = store.i();
            if (!i) return;
            patchState(store, { definindo: true });
            api.definirPadrao(i.provedor, i.ambiente).subscribe({
              next: () => {
                patchState(store, { definindo: false });
                patchState(store, { i: ((v) => (v ? { ...v, padrao_site: true } : v))(store.i()) });
                notify.ok('Integração definida como padrão do site.');
              },
              error: (e) => {
                patchState(store, { definindo: false });
                notify.erro(e);
              },
            });
          },
        copiar(texto: string): void {
            navigator.clipboard
              .writeText(texto)
              .then(() => notify.ok('URL do webhook copiada.'))
              .catch(() => notify.erroMsg('Não foi possível copiar.'));
          },
        rotuloEvento(status: string): string {
            return ROTULO_EVENTO[status]?.rotulo ?? status;
          },
        pillEvento(status: string): string {
            return ROTULO_EVENTO[status]?.pill ?? 'pill-off';
          },
        iniciarTour(): void {
            tour.iniciar([
              {
                popover: {
                  title: 'Detalhe da integração',
                  description:
                    'Configuração completa do provedor neste <b>ambiente</b>: ' +
                    'credenciais cifradas, endpoints de webhook e saúde.',
                },
              },
              {
                element: '#tour-cab',
                popover: {
                  title: 'Estado e ações',
                  description:
                    'O selo mostra ativo/erro. Use teste de conexão antes de virar ' +
                    'a chave para <b>produção</b>.',
                  side: 'bottom',
                },
              },
            ]);
          },
      };
    },
  ),
  withHooks({
    onInit(store,
        fb = inject(FormBuilder)) {
      
      effect(() => {
            const r = store.refs();
            if (!r) return;
            const provedor = r.provedor();
            const ambiente = r.ambiente();
            if (!PROVEDORES.includes(provedor) || !AMBIENTES.includes(ambiente)) {
              patchState(store, { carregando: false });
              patchState(store, { falhou: true });
              return;
            }
            for (const c of CAMPOS_POR_PROVEDOR[provedor]) {
              store.controles[c.nome] = fb.nonNullable.control('');
            }
            store.carregar();
          });    },
  }),
);
export type IntegracaoDetalheStore = InstanceType<typeof IntegracaoDetalheStore>;
