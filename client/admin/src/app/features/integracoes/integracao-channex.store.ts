// Lógica e estado de integracao-channex — separada da camada de UI (integracao-channex.component.ts).
// O componente herda os membros; templates e comportamento não mudam.
import { effect, inject } from '@angular/core';
import { FormBuilder } from '@angular/forms';
import { IntegracoesApi } from '@core/api/integracoes.api';
import { NotifyService } from '@core/services/notify.service';
import { TourService } from '@core/services/tour.service';
import * as M from '@core/models';
import { estadoDe, rotuloAmbiente } from './integracoes.const';

/**
 * Channex — channel manager (PMS → OTAs). Credenciais + vínculo da
 * propriedade remota, mapeamento acomodação→room type+rate plan,
 * publicação ARI (sincronizar/pausar/reconciliar) e a trilha inbound
 * (revisões + pendências operacionais).
 */
import { patchState, signalStore, withHooks, withMethods, withProps, withState } from '@ngrx/signals';
import type { Signal } from "@angular/core";

export interface IntegracaoChannexRefs {
  ambiente: Signal<M.AmbienteIntegracao>;
}

interface IntegracaoChannexState {
  refs: IntegracaoChannexRefs | null;
  i: M.IntegracaoView | null;
  opcoes: M.DistOpcoes | null;
  propriedades: M.ChannexPropriedade[];
  revisoes: M.DistRevisao[];
  pendencias: M.DistPendencia[];
  resumo: M.DistResumo | null;
  selRt: Record<number, string>;
  selRp: Record<number, string>;
  ocupado: boolean;
}

export const IntegracaoChannexStore = signalStore(
  withState<IntegracaoChannexState>({
    refs: null,
    i: null,
    opcoes: null,
    propriedades: [],
    revisoes: [],
    pendencias: [],
    resumo: null,
    selRt: {},
    selRp: {},
    ocupado: false,
  }),
  withProps(() => {
      const fb = inject(FormBuilder);
    return {
      fApiKey: fb.nonNullable.control(''),
      fSecret: fb.nonNullable.control(''),
      rotuloAmbiente: rotuloAmbiente,
      estadoDe: estadoDe,
    };
  }),
  withMethods(
    (store,
      api = inject(IntegracoesApi),
      notify = inject(NotifyService),
      tour = inject(TourService),
      fb = inject(FormBuilder),
    ) => {
      return {
    /** Liga os inputs de rota e recarrega ao mudar. */
    vincularRefs(r: IntegracaoChannexRefs): void {
      patchState(store, { refs: r });
    },
        carregar(): void {
            const amb = store.refs()!.ambiente();
            api.buscar('channex', amb).subscribe({ next: (i) => patchState(store, { i: i }) });
            patchState(store, { opcoes: null });
            api.distOpcoes(amb).subscribe({ next: (r) => patchState(store, { opcoes: r.data }) });
            api.distRevisoes(amb).subscribe({ next: (r) => patchState(store, { revisoes: r.data }) });
            api.distPendencias(amb).subscribe({ next: (r) => patchState(store, { pendencias: r.data }) });
            api.distResumo(amb).subscribe({ next: (r) => patchState(store, { resumo: r.data }) });
          },
        salvar(): void {
            const i = store.i();
            if (!i) return;
            const segredos: Record<string, string> = {};
            if (store.fApiKey.value.trim()) segredos['api_key'] = store.fApiKey.value.trim();
            if (store.fSecret.value.trim()) segredos['webhook_secret'] = store.fSecret.value.trim();
            if (!Object.keys(segredos).length) {
              notify.aviso('Nada para salvar.');
              return;
            }
            patchState(store, { ocupado: true });
            api.salvar('channex', i.ambiente, { versao: i.versao, segredos }).subscribe({
              next: () => {
                patchState(store, { ocupado: false });
                store.fApiKey.setValue('');
                store.fSecret.setValue('');
                notify.ok('Credenciais salvas.');
                this.carregar();
              },
              error: (e) => {
                patchState(store, { ocupado: false });
                notify.erro(e);
              },
            });
          },
        habilitar(i: M.IntegracaoView): void {
            patchState(store, { ocupado: true });
            api.habilitacao('channex', i.ambiente, !i.habilitado).subscribe({
              next: (nova) => {
                patchState(store, { ocupado: false });
                patchState(store, { i: nova });
                notify.ok(nova.habilitado ? 'Integração habilitada.' : 'Integração desabilitada.');
              },
              error: (e) => {
                patchState(store, { ocupado: false });
                notify.erro(e);
              },
            });
          },
        testar(): void {
            patchState(store, { ocupado: true });
            api.testar('channex', store.refs()!.ambiente()).subscribe({
              next: () => {
                patchState(store, { ocupado: false });
                notify.ok('Conexão verificada — conta Channex autenticada.');
              },
              error: (e) => {
                patchState(store, { ocupado: false });
                notify.erro(e);
              },
            });
          },
        carregarPropriedades(): void {
            patchState(store, { ocupado: true });
            api.distPropriedades(store.refs()!.ambiente()).subscribe({
              next: (r) => {
                patchState(store, { ocupado: false });
                patchState(store, { propriedades: r.data });
                if (!r.data.length) notify.aviso('Nenhuma propriedade na conta Channex.');
              },
              error: (e) => {
                patchState(store, { ocupado: false });
                notify.erro(e);
              },
            });
          },
        vincular(property_id: string): void {
            patchState(store, { ocupado: true });
            api.distVincular(store.refs()!.ambiente(), property_id).subscribe({
              next: () => {
                patchState(store, { ocupado: false });
                notify.ok('Propriedade vinculada.');
                this.carregar();
              },
              error: (e) => {
                patchState(store, { ocupado: false });
                notify.erro(e);
              },
            });
          },
        registrarWebhook(): void {
            patchState(store, { ocupado: true });
            api.distRegistrarWebhook(store.refs()!.ambiente()).subscribe({
              next: () => {
                patchState(store, { ocupado: false });
                notify.ok('Webhook assinado registrado — segredo capturado no vault.');
                this.carregar();
              },
              error: (e) => {
                patchState(store, { ocupado: false });
                notify.erro(e);
              },
            });
          },
        mapaDe(idacomodacao: number): M.DistMapa | undefined {
            return store.opcoes()?.mapeamentos.find((m) => m.idacomodacao === idacomodacao && m.ativo);
          },
        ratePlansDe(roomTypeId: string): M.ChannexRatePlan[] {
            return store.opcoes()?.rate_plans.filter((r) => r.room_type_id === roomTypeId) ?? [];
          },
        tituloRt(id: string): string {
            return store.opcoes()?.room_types.find((r) => r.id === id)?.title ?? id;
          },
        tituloRp(id: string): string {
            return store.opcoes()?.rate_plans.find((r) => r.id === id)?.title ?? id;
          },
        selRtMuda(idacomodacao: number, v: string): void {
            patchState(store, { selRt: ((m) => ({ ...m, [idacomodacao]: v }))(store.selRt()) });
            patchState(store, { selRp: ((m) => ({ ...m, [idacomodacao]: '' }))(store.selRp()) });
          },
        selRpMuda(idacomodacao: number, v: string): void {
            patchState(store, { selRp: ((m) => ({ ...m, [idacomodacao]: v }))(store.selRp()) });
          },
        mapear(idacomodacao: number): void {
            const rt = store.selRt()[idacomodacao];
            const rp = store.selRp()[idacomodacao];
            if (!rt || !rp) return;
            patchState(store, { ocupado: true });
            api.distMapear(store.refs()!.ambiente(), idacomodacao, rt, rp).subscribe({
              next: () => {
                patchState(store, { ocupado: false });
                notify.ok('Acomodação mapeada — ARI enfileirada.');
                this.carregar();
              },
              error: (e) => {
                patchState(store, { ocupado: false });
                notify.erro(e);
              },
            });
          },
        desmapear(id: number): void {
            patchState(store, { ocupado: true });
            api.distDesmapear(store.refs()!.ambiente(), id).subscribe({
              next: () => {
                patchState(store, { ocupado: false });
                notify.ok('Mapeamento removido.');
                this.carregar();
              },
              error: (e) => {
                patchState(store, { ocupado: false });
                notify.erro(e);
              },
            });
          },
        sincronizar(): void {
            const hoje = new Date();
            const fim = new Date(hoje.getTime() + 90 * 86400000);
            const iso = (d: Date) => d.toISOString().slice(0, 10);
            patchState(store, { ocupado: true });
            api.distSincronizar(store.refs()!.ambiente(), iso(hoje), iso(fim)).subscribe({
              next: (r) => {
                patchState(store, { ocupado: false });
                notify.ok(
                  `${r.enfileirados} acomodações enfileiradas — o worker publica em segundos.`,
                );
              },
              error: (e) => {
                patchState(store, { ocupado: false });
                notify.erro(e);
              },
            });
          },
        reconciliar(): void {
            patchState(store, { ocupado: true });
            api.distReconciliar(store.refs()!.ambiente()).subscribe({
              next: (r) => {
                patchState(store, { ocupado: false });
                notify.ok(`Reconciliação enfileirada (${r.enfileirados} unidades) + feed consultado.`);
                this.carregar();
              },
              error: (e) => {
                patchState(store, { ocupado: false });
                notify.erro(e);
              },
            });
          },
        pausar(): void {
            const pausada = !store.opcoes()?.publicacao_pausada;
            patchState(store, { ocupado: true });
            api.distPausar(store.refs()!.ambiente(), pausada).subscribe({
              next: () => {
                patchState(store, { ocupado: false });
                notify.ok(
                  pausada ? 'Publicação pausada.' : 'Publicação retomada — reconcilie a janela.',
                );
                this.carregar();
              },
              error: (e) => {
                patchState(store, { ocupado: false });
                notify.erro(e);
              },
            });
          },
        reprocessar(revision_id: string): void {
            patchState(store, { ocupado: true });
            api.distReprocessar(store.refs()!.ambiente(), revision_id).subscribe({
              next: () => {
                patchState(store, { ocupado: false });
                notify.ok('Revisão reprocessada.');
                this.carregar();
              },
              error: (e) => {
                patchState(store, { ocupado: false });
                notify.erro(e);
              },
            });
          },
        resolverPendencia(id: number): void {
            patchState(store, { ocupado: true });
            api.distResolverPendencia(store.refs()!.ambiente(), id).subscribe({
              next: () => {
                patchState(store, { ocupado: false });
                this.carregar();
              },
              error: (e) => {
                patchState(store, { ocupado: false });
                notify.erro(e);
              },
            });
          },
        rotuloPendencia(tipo: string): string {
            const r: Record<string, string> = {
              mapeamento_ausente: 'Reserva sem mapeamento',
              conflito_inventario: 'Conflito de inventário',
              importacao_incompleta: 'Importação incompleta',
              cancelamento_em_estadia: 'Cancelamento em estadia',
              envio_falhou: 'Falha de publicação',
              envio_parcial: 'Aceite parcial da Channex',
              propriedade_desconhecida: 'Propriedade divergente',
              webhook_sem_assinatura: 'Webhook sem assinatura',
              revisao_orfa: 'Revisão órfã',
            };
            return r[tipo] ?? tipo;
          },
        copiar(texto: string): void {
            navigator.clipboard
              .writeText(texto)
              .then(() => notify.ok('URL copiada.'))
              .catch(() => notify.erroMsg('Não foi possível copiar.'));
          },
        iniciarTour(): void {
            tour.iniciar([
              {
                popover: {
                  title: 'Channex — channel manager',
                  description:
                    'Distribui inventário e tarifas para <b>Booking, Expedia e ' +
                    'demais OTAs</b>. Reservas entram por feed + webhook.',
                },
              },
              {
                element: '#tour-cab',
                popover: {
                  title: 'Publicação',
                  description:
                    'Aqui você vê se o canal está ativo e pode <b>pausar a ' +
                    'publicação</b> sem perder o mapeamento de quartos e tarifas.',
                  side: 'bottom',
                },
              },
            ]);
          },
      };
    },
  ),
  withHooks({
    onInit(store) {
      effect(() => {
        const r = store.refs();
        if (!r) return;
        r.ambiente();
        store.carregar();
      });
      
      effect(() => {
            store.refs()!.ambiente();
            store.carregar();
          });    },
  }),
);
export type IntegracaoChannexStore = InstanceType<typeof IntegracaoChannexStore>;
