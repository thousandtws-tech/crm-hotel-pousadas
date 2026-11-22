// Lógica e estado de integracao-zapi — separada da camada de UI (integracao-zapi.component.ts).
// O componente herda os membros; templates e comportamento não mudam.
import { HttpErrorResponse } from '@angular/common/http';
import { FormBuilder } from '@angular/forms';
import { computed, effect, inject, input } from '@angular/core';
import { FormControl } from '@angular/forms';
import { IntegracoesApi } from '@core/api/integracoes.api';
import { ConfirmService } from '@core/services/confirm.service';
import { NotifyService } from '@core/services/notify.service';
import { TourService } from '@core/services/tour.service';
import * as M from '@core/models';
import { colunasEventos } from './colunas-eventos';
import { CAMPOS_POR_PROVEDOR, ROTULO_EVENTO, CampoCredencial, callbacksEsperados, estadoDe, instanceIdZapi, rotuloEventoZapi, sessaoZapi, webhooksConfigurados } from './integracoes.const';

/**
 * Detalhe Z-API (categoria Comunicação, só Produção) — WhatsApp Business.
 * Dois estados independentes convivem aqui: a integração credenciada
 * (estado efetivo) e a sessão pareada do WhatsApp (`config.sessao`).
 * Segredos são write-only; `webhook_segredo` é gerado pelo servidor.
 */
import { patchState, signalStore, withComputed, withHooks, withMethods, withProps, withState } from '@ngrx/signals';
import type { Signal } from "@angular/core";

export interface IntegracaoZapiRefs {
  ambiente: Signal<M.AmbienteIntegracao>;
}

function mensagemErro (e: unknown): string {
    if (e instanceof HttpErrorResponse) {
      const body = e.error as { erro?: { mensagem?: string } } | undefined;
      return body?.erro?.mensagem ?? `Falha na requisição (HTTP ${e.status}).`;
    }
    return 'Erro inesperado. Tente novamente.';
  }

interface IntegracaoZapiState {
  refs: IntegracaoZapiRefs | null;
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
  qrAberto: boolean;
  qrCarregando: boolean;
  qr: M.ZapiQrCode | null;
  qrErro: string | null;
  configurandoWh: boolean;
  whResultado: number | null;
  enviandoMsg: boolean;
  msgErro: string | null;
  msgResultado: M.ZapiTesteResultado | null;
  desconectando: boolean;
}

export const IntegracaoZapiStore = signalStore(
  withState<IntegracaoZapiState>({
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
    qrAberto: false,
    qrCarregando: false,
    qr: null,
    qrErro: null,
    configurandoWh: false,
    whResultado: null,
    enviandoMsg: false,
    msgErro: null,
    msgResultado: null,
    desconectando: false,
  }),
  withProps(() => {
      const fb = inject(FormBuilder);
    return {
      controles: {} as Record<string, FormControl<string>>,
      colsEventos: undefined as unknown as ReturnType<typeof colunasEventos> /* lateInit */,
      campos: CAMPOS_POR_PROVEDOR['zapi'],
      estadoDe: estadoDe,
      fNomeConta: fb.nonNullable.control(''),
      fInstanceId: fb.nonNullable.control(''),
      fTelefone: fb.nonNullable.control(''),
      fTextoMsg: fb.nonNullable.control(''),
    };
  }),
  withComputed((store) => ({
    sessao: computed<M.ZapiSessao | null>(() => {
    const v = store.i();
    return v ? sessaoZapi(v) : null;
  }),
  })),
  withComputed((store) => ({
    sessaoConectada: computed(() => store.sessao()?.conectado === true),
  })),
  withMethods(
    (store,
      api = inject(IntegracoesApi),
      notify = inject(NotifyService),
      tour = inject(TourService),
      confirm = inject(ConfirmService),
      fb = inject(FormBuilder),
    ) => {

      return {
    /** Liga os inputs de rota e recarrega ao mudar. */
    vincularRefs(r: IntegracaoZapiRefs): void {
      patchState(store, { refs: r });
    },
        /** Controle reativo do segredo — vazio = manter valor atual. */
        controle(nome: string): FormControl<string> {
            return store.controles[nome] ?? (store.controles[nome] = fb.nonNullable.control(''));
          },
        configurado(c: CampoCredencial): boolean {
            return store.i()?.segredos.campos[c.nome] === true;
          },
        /** `webhook_segredo` é gerado pelo servidor — nunca digitado aqui. */
        segredoWebhook(): boolean {
            return store.i()?.segredos.campos['webhook_segredo'] === true;
          },
        alternarLimpar(nome: string): void {
            patchState(store, { limpar: ((m) => ({ ...m, [nome]: !m[nome] }))(store.limpar()) });
          },
        carregar(): void {
            patchState(store, { carregando: true });
            patchState(store, { falhou: false });
            patchState(store, { conflito: false });
            patchState(store, { teste: null });
            api.buscar('zapi', store.refs()!.ambiente()).subscribe({
              next: (i) => {
                patchState(store, { i: i });
                store.fNomeConta.setValue(i.nome_conta ?? '');
                store.fInstanceId.setValue(instanceIdZapi(i));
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
        /** Releitura silenciosa — atualiza a view sem mexer no formulário. */
        atualizarView(): void {
            api.buscar('zapi', store.refs()!.ambiente()).subscribe({
              next: (nova) => patchState(store, { i: nova }),
            });
          },
        carregarEventos(): void {
            patchState(store, { carregandoEventos: true });
            api.eventos('zapi', store.refs()!.ambiente()).subscribe({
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
            for (const c of store.campos) {
              const v = this.controle(c.nome).value.trim();
              if (lim[c.nome]) segredos[c.nome] = '';
              else if (v) segredos[c.nome] = v;
            }
            const input: M.IntegracaoInput = {
              versao: i.versao,
              nome_conta: store.fNomeConta.value.trim(),
              // instance_id é config não-secreta — campo visível, envia o valor atual.
              config: { instance_id: store.fInstanceId.value.trim() },
            };
            if (Object.keys(segredos).length) input.segredos = segredos;
        
            patchState(store, { salvando: true });
            api.salvar('zapi', i.ambiente, input).subscribe({
              next: (nova) => {
                patchState(store, { salvando: false });
                patchState(store, { i: nova });
                store.fInstanceId.setValue(instanceIdZapi(nova));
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
        /** "Testar conexão" e "Atualizar status" — o backend grava `config.sessao`. */
        testar(): void {
            const i = store.i();
            if (!i) return;
            patchState(store, { testando: true });
            patchState(store, { teste: null });
            api.testar('zapi', i.ambiente).subscribe({
              next: (t) => {
                patchState(store, { testando: false });
                patchState(store, { teste: t });
                // A verificação atualiza a sessão no backend — recarrega a visão.
                this.atualizarView();
              },
              error: (e) => {
                patchState(store, { testando: false });
                notify.erro(e);
              },
            });
          },
        abrirQr(): void {
            patchState(store, { qrAberto: true });
            this.buscarQr();
          },
        fecharQr(): void {
            patchState(store, { qrAberto: false });
            patchState(store, { qr: null });
            patchState(store, { qrErro: null });
          },
        buscarQr(): void {
            patchState(store, { qrCarregando: true });
            patchState(store, { qrErro: null });
            api.qrCode(store.refs()!.ambiente()).subscribe({
              next: (q) => {
                patchState(store, { qrCarregando: false });
                patchState(store, { qr: q });
              },
              error: (e) => {
                patchState(store, { qrCarregando: false });
                patchState(store, { qr: null });
                patchState(store, { qrErro: mensagemErro(e) });
              },
            });
          },
        configurarWebhooks(): void {
            patchState(store, { configurandoWh: true });
            patchState(store, { whResultado: null });
            api.configurarWebhooks(store.refs()!.ambiente()).subscribe({
              next: (r) => {
                patchState(store, { configurandoWh: false });
                patchState(store, { whResultado: r.callbacks_configurados });
                notify.ok(`${r.callbacks_configurados} callbacks configurados.`);
                this.atualizarView();
              },
              error: (e) => {
                patchState(store, { configurandoWh: false });
                notify.erro(e);
              },
            });
          },
        enviarTeste(): void {
            const digitos = store.fTelefone.value.replace(/\D/g, '');
            if (digitos.length < 10 || digitos.length > 15) {
              patchState(store, { msgErro: 'Informe o telefone com DDI e DDD — 10 a 15 dígitos.' });
              return;
            }
            patchState(store, { msgErro: null });
            patchState(store, { msgResultado: null });
            patchState(store, { enviandoMsg: true });
            const input: M.ZapiTesteInput = { telefone: digitos };
            const texto = store.fTextoMsg.value.trim();
            if (texto) input.texto = texto;
            api.enviarTeste(store.refs()!.ambiente(), input).subscribe({
              next: (r) => {
                patchState(store, { enviandoMsg: false });
                patchState(store, { msgResultado: r });
                notify.ok('Mensagem de teste enviada.');
              },
              error: (e) => {
                patchState(store, { enviandoMsg: false });
                notify.erro(e);
              },
            });
          },
        /** Desconectar é destrutivo — pede confirmação e mantém as credenciais. */
        async desconectar(): Promise<void> {
            const ok = await confirm.perguntar(
              'Desconectar a sessão do WhatsApp? O número será desvinculado da instância e será preciso ' +
                'ler um novo QR Code para reconectar. As credenciais são mantidas.',
              { titulo: 'Desconectar sessão', confirmar: 'Desconectar' },
            );
            if (!ok) return;
            patchState(store, { desconectando: true });
            api.desconectar(store.refs()!.ambiente()).subscribe({
              next: () => {
                patchState(store, { desconectando: false });
                notify.ok('Sessão desconectada.');
                this.atualizarView();
              },
              error: (e) => {
                patchState(store, { desconectando: false });
                notify.erro(e);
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
        definirPadrao(): void {
            const i = store.i();
            if (!i) return;
            patchState(store, { definindo: true });
            api.definirPadrao(i.provedor, i.ambiente).subscribe({
              next: () => {
                patchState(store, { definindo: false });
                patchState(store, { i: ((v) => (v ? { ...v, padrao_site: true } : v))(store.i()) });
                notify.ok('Instância definida como padrão do WhatsApp.');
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
        webhooksDe(i: M.IntegracaoView): number {
            return webhooksConfigurados(i);
          },
        esperadosDe(i: M.IntegracaoView): number {
            return callbacksEsperados(i);
          },
        /** `event_type` dos callbacks Z-API → rótulo; desconhecidos passam crus. */
        rotuloEvento(tipo: string): string {
            return rotuloEventoZapi(tipo);
          },
        rotuloStatusEvento(status: string): string {
            return ROTULO_EVENTO[status]?.rotulo ?? status;
          },
        pillEvento(status: string): string {
            return ROTULO_EVENTO[status]?.pill ?? 'pill-off';
          },
        iniciarTour(): void {
            tour.iniciar([
              {
                popover: {
                  title: 'Z-API — WhatsApp',
                  description:
                    'O canal oficial de mensagens com o hóspede: confirmações, ' +
                    'pré-check-in e avisos saem por aqui.',
                },
              },
              {
                element: '#tour-cab',
                popover: {
                  title: 'Instância e estado',
                  description:
                    'O selo mostra se a instância está conectada. QR code, webhooks ' +
                    'e log de envios ficam nas seções abaixo.',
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
      
      store.colsEventos = colunasEventos((t: string) => store.rotuloEvento(t));
      effect(() => {
            // Z-API só existe em produção — qualquer outro ambiente é rota inválida.
            const r = store.refs();
            if (!r) return;
            if (r.ambiente() !== 'producao') {
              patchState(store, { carregando: false });
              patchState(store, { falhou: true });
              return;
            }
            store.carregar();
          });
      for (const c of store.campos) {
            store.controles[c.nome] = fb.nonNullable.control('');
          }    },
  }),
);
export type IntegracaoZapiStore = InstanceType<typeof IntegracaoZapiStore>;
