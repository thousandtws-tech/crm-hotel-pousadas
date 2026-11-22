// Lógica e estado de integracao-spedy — separada da camada de UI (integracao-spedy.component.ts).
// O componente herda os membros; templates e comportamento não mudam.
import { HttpErrorResponse } from '@angular/common/http';
import { FormBuilder } from '@angular/forms';
import { effect, inject, input } from '@angular/core';
import { FormControl } from '@angular/forms';
import { IntegracoesApi } from '@core/api/integracoes.api';
import { NotifyService } from '@core/services/notify.service';
import { TourService } from '@core/services/tour.service';
import * as M from '@core/models';
import { colunasEventos } from './colunas-eventos';
import { CAMPOS_POR_PROVEDOR, ROTULO_EVENTO, CampoCredencial, estadoDe } from './integracoes.const';

interface SpedyCfg {
  empresa_id?: string;
  empresa_cnpj?: string;
  empresa_razao?: string;
  empresa_cnpj_divergente?: boolean;
  municipio_codigo?: string;
  municipio_nome?: string;
  fiscal_service_code?: string;
  fiscal_city_service_code?: string;
  fiscal_cnae?: string;
  fiscal_nbs?: string;
  fiscal_national_taxation_code?: string;
  fiscal_taxation_type?: string;
  fiscal_iss_rate?: string;
  fiscal_descricao?: string;
  /** Ambiente do MODELO fiscal — independente do host da API (sandbox ≠ teste). */
  fiscal_ambiente?: string;
  fiscal_issue_type?: string;
  webhook_registrado?: boolean;
}

function cfg(i: M.IntegracaoView | null): SpedyCfg {
  return (i?.config ?? {}) as SpedyCfg;
}

/**
 * Detalhe Spedy (categoria Fiscal) — NFS-e de hospedagem e serviços.
 * Dois ambientes de API (producao/sandbox), e o ambiente do modelo fiscal
 * é configurável à parte: sandbox pode emitir nota REAL se o modelo estiver
 * em produção — a tela alerta explicitamente antes de salvar.
 */
import { patchState, signalStore, withHooks, withMethods, withProps, withState } from '@ngrx/signals';
import type { Signal } from "@angular/core";

export interface IntegracaoSpedyRefs {
  ambiente: Signal<M.AmbienteIntegracao>;
}

interface IntegracaoSpedyState {
  refs: IntegracaoSpedyRefs | null;
  i: M.IntegracaoView | null;
  carregando: boolean;
  falhou: boolean;
  eventos: M.EventoIntegracaoView[];
  carregandoEventos: boolean;
  salvando: boolean;
  salvandoCfg: boolean;
  alternando: boolean;
  testando: boolean;
  teste: M.TesteIntegracao | null;
  vinculando: boolean;
  consultandoMun: boolean;
  registrandoHook: boolean;
  conflito: boolean;
  limpar: Record<string, boolean>;
  municipio: M.SpedyMunicipioSettings | null;
}

export const IntegracaoSpedyStore = signalStore(
  withState<IntegracaoSpedyState>({
    refs: null,
    i: null,
    carregando: true,
    falhou: false,
    eventos: [],
    carregandoEventos: false,
    salvando: false,
    salvandoCfg: false,
    alternando: false,
    testando: false,
    teste: null,
    vinculando: false,
    consultandoMun: false,
    registrandoHook: false,
    conflito: false,
    limpar: {},
    municipio: null,
  }),
  withProps(() => {
      const fb = inject(FormBuilder);
    return {
      colsEventos: colunasEventos((t: string) => t),
      campos: CAMPOS_POR_PROVEDOR['spedy'],
      estadoDe: estadoDe,
      cfgDe: cfg,
      fNomeConta: fb.nonNullable.control(''),
      fIbge: fb.nonNullable.control(''),
      fServiceCode: fb.nonNullable.control(''),
      fCityServiceCode: fb.nonNullable.control(''),
      fCnae: fb.nonNullable.control(''),
      fNbs: fb.nonNullable.control(''),
      fNatTax: fb.nonNullable.control(''),
      fTaxType: fb.nonNullable.control(''),
      fIssRate: fb.nonNullable.control(''),
      fFiscalAmbiente: fb.nonNullable.control(''),
      fDescricao: fb.nonNullable.control(''),
    };
  }),
  withMethods(
    (store,
      api = inject(IntegracoesApi),
      notify = inject(NotifyService),
      tour = inject(TourService),
      fb = inject(FormBuilder),
    ) => {
      let controles: Record<string, FormControl<string>> = {};

      return {
    /** Liga os inputs de rota e recarrega ao mudar. */
    vincularRefs(r: IntegracaoSpedyRefs): void {
      patchState(store, { refs: r });
    },
        controle(nome: string): FormControl<string> {
            return controles[nome] ?? (controles[nome] = fb.nonNullable.control(''));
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
            api.buscar('spedy', store.refs()!.ambiente()).subscribe({
              next: (i) => {
                patchState(store, { i: i });
                this.preencherForm(i);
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
        preencherForm(i: M.IntegracaoView): void {
            const c = cfg(i);
            store.fNomeConta.setValue(i.nome_conta ?? '');
            store.fIbge.setValue(c.municipio_codigo ?? '');
            store.fServiceCode.setValue(c.fiscal_service_code ?? '');
            store.fCityServiceCode.setValue(c.fiscal_city_service_code ?? '');
            store.fCnae.setValue(c.fiscal_cnae ?? '');
            store.fNbs.setValue(c.fiscal_nbs ?? '');
            store.fNatTax.setValue(c.fiscal_national_taxation_code ?? '');
            store.fTaxType.setValue(c.fiscal_taxation_type ?? '');
            store.fIssRate.setValue(c.fiscal_iss_rate ?? '');
            store.fFiscalAmbiente.setValue(c.fiscal_ambiente ?? '');
            store.fDescricao.setValue(c.fiscal_descricao ?? '');
            for (const k of Object.keys(controles)) this.controle(k).setValue('');
            patchState(store, { limpar: {} });
            patchState(store, { municipio: null });
          },
        carregarEventos(): void {
            patchState(store, { carregandoEventos: true });
            api.eventos('spedy', store.refs()!.ambiente()).subscribe({
              next: (l) => {
                patchState(store, { eventos: l });
                patchState(store, { carregandoEventos: false });
              },
              error: () => patchState(store, { carregandoEventos: false }),
            });
          },
        salvarInput(input: M.IntegracaoInput, okMsg: string): void {
            const i = store.i();
            if (!i) return;
            patchState(store, { salvandoCfg: true });
            api.salvar('spedy', store.refs()!.ambiente(), input).subscribe({
              next: (nova) => {
                patchState(store, { salvandoCfg: false });
                patchState(store, { salvando: false });
                patchState(store, { i: nova });
                notify.ok(okMsg);
              },
              error: (e) => {
                patchState(store, { salvandoCfg: false });
                patchState(store, { salvando: false });
                this.tratarErroSalvar(e);
              },
            });
          },
        tratarErroSalvar(e: unknown): void {
            if (e instanceof HttpErrorResponse && e.status === 409) {
              patchState(store, { conflito: true });
              notify.aviso(
                'Integração alterada por outro administrador — recarregue antes de salvar.',
              );
            } else {
              notify.erro(e);
            }
          },
        /** Credenciais + nome — segredos write-only, `""` remove, ausente mantém. */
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
            };
            if (Object.keys(segredos).length) input.segredos = segredos;
            patchState(store, { salvando: true });
            this.salvarInput(input, 'Credenciais salvas.');
          },
        /** Parametrização fiscal + município — merge por chave em `config`. */
        salvarConfig(): void {
            const i = store.i();
            if (!i) return;
            const trim = (v: string) => {
              const t = v.trim();
              return t === '' ? null : t;
            };
            this.salvarInput(
              {
                versao: i.versao,
                config: {
                  fiscal_service_code: trim(store.fServiceCode.value),
                  fiscal_city_service_code: trim(store.fCityServiceCode.value),
                  fiscal_cnae: trim(store.fCnae.value),
                  fiscal_nbs: trim(store.fNbs.value),
                  fiscal_national_taxation_code: trim(store.fNatTax.value),
                  fiscal_taxation_type: trim(store.fTaxType.value),
                  fiscal_iss_rate: trim(store.fIssRate.value),
                  fiscal_ambiente: trim(store.fFiscalAmbiente.value),
                  fiscal_descricao: trim(store.fDescricao.value),
                },
              },
              'Parametrização fiscal salva.',
            );
          },
        usarMunicipio(): void {
            const i = store.i();
            const m = store.municipio();
            if (!i || !m) return;
            const nome = (m['cityName'] ?? m['name'] ?? '') as string;
            this.salvarInput(
              {
                versao: i.versao,
                config: {
                  municipio_codigo: store.fIbge.value.trim(),
                  municipio_nome: nome || null,
                  municipio_provedores: m['providers'] ?? null,
                },
              },
              'Município de emissão definido.',
            );
          },
        vincularEmpresa(): void {
            patchState(store, { vinculando: true });
            api.spedyEmpresa(store.refs()!.ambiente()).subscribe({
              next: (emp) => {
                patchState(store, { vinculando: false });
                const i = store.i();
                if (i) {
                  this.salvarInput(
                    {
                      versao: i.versao,
                      config: {
                        empresa_id: emp.id,
                        empresa_cnpj: emp.cnpj,
                        empresa_razao: emp.razao_social,
                      },
                    },
                    `Empresa vinculada: ${emp.razao_social ?? emp.id}`,
                  );
                }
              },
              error: (e) => {
                patchState(store, { vinculando: false });
                notify.erro(e);
              },
            });
          },
        consultarMunicipio(): void {
            const ibge = store.fIbge.value.trim();
            if (!ibge) return;
            patchState(store, { consultandoMun: true });
            patchState(store, { municipio: null });
            api.spedyMunicipio(store.refs()!.ambiente(), ibge).subscribe({
              next: (m) => {
                patchState(store, { consultandoMun: false });
                patchState(store, { municipio: m });
              },
              error: (e) => {
                patchState(store, { consultandoMun: false });
                notify.erro(e);
              },
            });
          },
        registrarWebhook(): void {
            patchState(store, { registrandoHook: true });
            api.spedyConfigurarWebhook(store.refs()!.ambiente()).subscribe({
              next: (r) => {
                patchState(store, { registrandoHook: false });
                patchState(store, { i: ((v) => (v ? { ...v, config: { ...v.config, webhook_registrado: true } } : v))(store.i()) });
                notify.ok(`Webhook registrado: ${r.webhook_url}`);
              },
              error: (e) => {
                patchState(store, { registrandoHook: false });
                notify.erro(e);
              },
            });
          },
        alternarHabilitado(i: M.IntegracaoView): void {
            patchState(store, { alternando: true });
            api.habilitacao('spedy', i.ambiente, !i.habilitado).subscribe({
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
            patchState(store, { testando: true });
            patchState(store, { teste: null });
            api.testar('spedy', store.refs()!.ambiente()).subscribe({
              next: (t) => {
                patchState(store, { testando: false });
                patchState(store, { teste: t });
                api.buscar('spedy', store.refs()!.ambiente()).subscribe({
                  next: (nova) => patchState(store, { i: nova }),
                });
              },
              error: (e) => {
                patchState(store, { testando: false });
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
                  title: 'Spedy — emissão fiscal',
                  description:
                    'Emissão de <b>NF-e/NFC-e</b> integrada ao checkout: configure ' +
                    'certificado, série e ambiente (homologação × produção).',
                },
              },
              {
                element: '#tour-cab',
                popover: {
                  title: 'Estado e credenciais',
                  description:
                    'O selo indica se a emissão está operando. Webhooks e eventos ' +
                    'fiscais recentes aparecem no painel abaixo.',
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
            for (const c of store.campos) store.controle(c.nome);
            store.carregar();
          });    },
  }),
);
export type IntegracaoSpedyStore = InstanceType<typeof IntegracaoSpedyStore>;
