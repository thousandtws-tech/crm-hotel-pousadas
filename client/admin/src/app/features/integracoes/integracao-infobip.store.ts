// Lógica e estado de integracao-infobip — separada da camada de UI
// (integracao-infobip.component.ts). O componente herda os membros.
import { HttpErrorResponse } from '@angular/common/http';
import { FormBuilder } from '@angular/forms';
import { computed, effect, inject, input } from '@angular/core';
import { FormControl } from '@angular/forms';
import { IntegracoesApi } from '@core/api/integracoes.api';
import { NotifyService } from '@core/services/notify.service';
import { TourService } from '@core/services/tour.service';
import * as M from '@core/models';
import { colunasEventos } from './colunas-eventos';
import { CAMPOS_POR_PROVEDOR, ROTULO_EVENTO, CampoCredencial, estadoDe } from './integracoes.const';

/** Toggle da matriz pós-reserva — mesmo template do backend. */
export const EVENTOS_SMS = [
  { chave: 'reserva_aguardando', rotulo: 'Reserva aguardando (pendência)' },
  { chave: 'reserva_confirmada', rotulo: 'Reserva confirmada' },
  { chave: 'reserva_cancelada', rotulo: 'Reserva cancelada' },
] as const;

/**
 * Detalhe Infobip (Comunicação, só Produção) — SMS transacional.
 * `api_key` é write-only; `webhook_secret` é gerado pelo servidor na 1ª
 * gravação e compõe o path do DLR (`config.callback_url`). O toggle de
 * eventos decide quais avisos pós-reserva saem por SMS.
 */
import { patchState, signalStore, withComputed, withHooks, withMethods, withProps, withState } from '@ngrx/signals';
import type { Signal } from "@angular/core";

export interface IntegracaoInfobipRefs {
  ambiente: Signal<M.AmbienteIntegracao>;
}

interface IntegracaoInfobipState {
  refs: IntegracaoInfobipRefs | null;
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
  enviandoMsg: boolean;
  msgErro: string | null;
  msgResultado: M.InfobipTesteResultado | null;
}

export const IntegracaoInfobipStore = signalStore(
  withState<IntegracaoInfobipState>({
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
    enviandoMsg: false,
    msgErro: null,
    msgResultado: null,
  }),
  withProps(() => {
      const fb = inject(FormBuilder);
    return {
      controles: {} as Record<string, FormControl<string>>,
      colsEventos: colunasEventos((t: string) => t),
      campos: CAMPOS_POR_PROVEDOR['infobip'],
      eventosSms: EVENTOS_SMS,
      estadoDe: estadoDe,
      fNomeConta: fb.nonNullable.control(''),
      fBaseUrl: fb.nonNullable.control(''),
      fRemetente: fb.nonNullable.control(''),
      fLimiteSegmentos: fb.nonNullable.control('3'),
      fDestinatarios: fb.nonNullable.control(''),
      fEnvioPausado: fb.nonNullable.control(false),
      fEventos: {} as Record<string, FormControl<boolean>>,
      fTelefone: fb.nonNullable.control(''),
      fTextoMsg: fb.nonNullable.control(''),
    };
  }),
  withComputed((store) => ({
    callbackUrl: computed(() => {
    const v = store.i()?.config?.['callback_url'];
    return typeof v === 'string' && v ? v : null;
  }),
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
    vincularRefs(r: IntegracaoInfobipRefs): void {
      patchState(store, { refs: r });
    },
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
            api.buscar('infobip', store.refs()!.ambiente()).subscribe({
              next: (i) => {
                patchState(store, { i: i });
                this.preencheForm(i);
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
        preencheForm(i: M.IntegracaoView): void {
            store.fNomeConta.setValue(i.nome_conta ?? '');
            store.fBaseUrl.setValue((i.config?.['base_url'] as string) ?? '');
            store.fRemetente.setValue((i.config?.['remetente'] as string) ?? '');
            const lim = i.config?.['limite_segmentos'];
            store.fLimiteSegmentos.setValue(String(typeof lim === 'number' ? lim : 3));
            store.fEnvioPausado.setValue(i.config?.['envio_pausado'] === true);
            const ev = i.config?.['eventos'];
            for (const e of EVENTOS_SMS) {
              const ativo = ev !== null && typeof ev === 'object' && (ev as Record<string, unknown>)[e.chave] === true;
              store.fEventos[e.chave].setValue(ativo);
            }
            const lista = i.config?.['destinatarios_teste'];
            store.fDestinatarios.setValue(Array.isArray(lista) ? lista.filter((v): v is string => typeof v === 'string').join(', ') : '');
            for (const k of Object.keys(store.controles)) this.controle(k).setValue('');
            patchState(store, { limpar: {} });
          },
        atualizarView(): void {
            api.buscar('infobip', store.refs()!.ambiente()).subscribe({
              next: (nova) => patchState(store, { i: nova }),
            });
          },
        carregarEventos(): void {
            patchState(store, { carregandoEventos: true });
            api.eventos('infobip', store.refs()!.ambiente()).subscribe({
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
            const limite = parseInt(store.fLimiteSegmentos.value, 10);
            const destinatarios = store.fDestinatarios.value
              .split(',')
              .map((d) => d.trim())
              .filter((d) => d.length > 0);
            const eventos: Record<string, boolean> = {};
            for (const e of EVENTOS_SMS) eventos[e.chave] = store.fEventos[e.chave].value;
            const input: M.IntegracaoInput = {
              versao: i.versao,
              nome_conta: store.fNomeConta.value.trim(),
              config: {
                base_url: store.fBaseUrl.value.trim(),
                remetente: store.fRemetente.value.trim(),
                limite_segmentos: Number.isFinite(limite) ? limite : 3,
                envio_pausado: store.fEnvioPausado.value,
                eventos,
                destinatarios_teste: destinatarios,
              },
            };
            if (Object.keys(segredos).length) input.segredos = segredos;
        
            patchState(store, { salvando: true });
            api.salvar('infobip', i.ambiente, input).subscribe({
              next: (nova) => {
                patchState(store, { salvando: false });
                patchState(store, { i: nova });
                for (const k of Object.keys(store.controles)) this.controle(k).setValue('');
                patchState(store, { limpar: {} });
                notify.ok('Configuração salva.');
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
        testar(): void {
            const i = store.i();
            if (!i) return;
            patchState(store, { testando: true });
            patchState(store, { teste: null });
            api.testar('infobip', i.ambiente).subscribe({
              next: (t) => {
                patchState(store, { testando: false });
                patchState(store, { teste: t });
                this.atualizarView();
              },
              error: (e) => {
                patchState(store, { testando: false });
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
            const input: M.InfobipTesteInput = { telefone: digitos };
            const texto = store.fTextoMsg.value.trim();
            if (texto) input.texto = texto;
            api.infobipTeste(store.refs()!.ambiente(), input).subscribe({
              next: (r) => {
                patchState(store, { enviandoMsg: false });
                patchState(store, { msgResultado: r });
                notify.ok(r.enviado ? 'SMS de teste enviado.' : 'SMS aceito — aguardando confirmação.');
              },
              error: (e) => {
                patchState(store, { enviandoMsg: false });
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
                notify.ok('Conta definida como padrão do canal SMS.');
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
              .then(() => notify.ok('URL copiada.'))
              .catch(() => notify.erroMsg('Não foi possível copiar.'));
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
                  title: 'Infobip — omnichannel',
                  description:
                    'SMS e WhatsApp corporativo como <b>canal de reserva</b>: ' +
                    'alertas críticos chegam mesmo quando o WhatsApp principal ' +
                    'cai.',
                },
              },
              {
                element: '#tour-cab',
                popover: {
                  title: 'Credenciais e estado',
                  description:
                    'API key e sender ficam cifrados no servidor; o selo confirma ' +
                    'se o provedor responde neste ambiente.',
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
      
      for (const e of EVENTOS_SMS) {
            store.fEventos[e.chave] = fb.nonNullable.control(false);
          }
          effect(() => {
            // Infobip só existe em produção — outro ambiente é rota inválida.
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
export type IntegracaoInfobipStore = InstanceType<typeof IntegracaoInfobipStore>;
