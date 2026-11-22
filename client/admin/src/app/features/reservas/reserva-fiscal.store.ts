// Seção "Notas fiscais" do detalhe da reserva — NgRx SignalStore.
// Emissão NFS-e via Spedy: preparar (prévia) → revisar → confirmar (fila)
// → acompanhar → cancelar. A emissão é assíncrona; o status final vem do
// webhook ou de "Atualizar". O input `idreserva` é ligado via `vincular`.
import { computed, inject } from '@angular/core';
import type { InputSignal } from '@angular/core';
import {
  patchState,
  signalStore,
  withComputed,
  withMethods,
  withState,
} from '@ngrx/signals';
import { FiscalApi } from '@core/api/fiscal.api';
import { ConfirmService } from '@core/services/confirm.service';
import { NotifyService } from '@core/services/notify.service';
import * as M from '@core/models';

const ROTULO_STATUS: Record<M.StatusFiscal, { rotulo: string; pill: string }> = {
  rascunho: { rotulo: 'Rascunho', pill: 'pill-off' },
  enfileirada: { rotulo: 'Na fila', pill: 'pill-info' },
  processando: { rotulo: 'Processando', pill: 'pill-info' },
  autorizada: { rotulo: 'Autorizada', pill: 'pill-ok' },
  rejeitada: { rotulo: 'Rejeitada', pill: 'pill-erro' },
  cancelamento_solicitado: { rotulo: 'Cancelamento solicitado', pill: 'pill-warn' },
  cancelada: { rotulo: 'Cancelada', pill: 'pill-off' },
  falha: { rotulo: 'Falha', pill: 'pill-erro' },
};

export interface FiscalRefs {
  idreserva: InputSignal<number>;
}

interface FiscalState {
  docs: M.FiscalDocumento[];
  previa: M.PreparaNfse | null;
  carregando: boolean;
  preparando: boolean;
  confirmando: boolean;
  ocupado: boolean;
  /** Integração configurada/habilitada — inferida quando a API responde. */
  integracaoOk: boolean;
}

export const ReservaFiscalStore = signalStore(
  withState<FiscalState>({
    docs: [],
    previa: null,
    carregando: true,
    preparando: false,
    confirmando: false,
    ocupado: false,
    integracaoOk: true,
  }),

  withComputed(({ docs, previa }) => ({
    /** Emitir só faz sentido com a reserva existente e sem nota em andamento. */
    podeEmitir: computed(() => {
      const ativos = docs().filter((d) => !['cancelada', 'rejeitada'].includes(d.status));
      return !previa() && ativos.length === 0;
    }),
  })),

  withMethods(
    (
      store,
      api = inject(FiscalApi),
      notify = inject(NotifyService),
      confirm = inject(ConfirmService),
    ) => {
      let refs: FiscalRefs | null = null;

      /** Ambiente de emissão — sandbox em homologação, produção em operação. */
      const ambiente = (): M.AmbienteIntegracao => 'producao';

      return {
        vincular(r: FiscalRefs): void {
          refs = r;
        },

        carregar(): void {
          if (!refs) return;
          patchState(store, { carregando: true });
          api.porReserva(refs.idreserva()).subscribe({
            next: (l) => patchState(store, { docs: l, carregando: false }),
            error: () => patchState(store, { carregando: false, integracaoOk: false }),
          });
        },

        preparar(): void {
          if (!refs) return;
          patchState(store, { preparando: true });
          api.preparar(ambiente(), refs.idreserva(), {}).subscribe({
            next: (p) => patchState(store, { preparando: false, previa: p }),
            error: (e) => {
              patchState(store, { preparando: false });
              notify.erro(e);
            },
          });
        },

        confirmar(): void {
          const p = store.previa();
          if (!p) return;
          patchState(store, { confirmando: true });
          api.confirmar(p.iddocumento).subscribe({
            next: () => {
              patchState(store, { confirmando: false, previa: null });
              notify.ok('NFS-e enfileirada — o status chega em instantes.');
              this.carregar();
            },
            error: (e) => {
              patchState(store, { confirmando: false });
              notify.erro(e);
            },
          });
        },

        descartar(): void {
          patchState(store, { previa: null });
        },

        sincronizar(d: M.FiscalDocumento): void {
          patchState(store, { ocupado: true });
          api.sincronizar(d.id).subscribe({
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

        reprocessar(d: M.FiscalDocumento): void {
          patchState(store, { ocupado: true });
          api.reprocessar(d.id).subscribe({
            next: () => {
              patchState(store, { ocupado: false });
              notify.ok('Documento reenviado à fila.');
              this.carregar();
            },
            error: (e) => {
              patchState(store, { ocupado: false });
              notify.erro(e);
            },
          });
        },

        async cancelar(d: M.FiscalDocumento): Promise<void> {
          const ok = await confirm.perguntar(
            'O cancelamento é solicitado à prefeitura e pode ser recusado. ' +
              'A reserva e os pagamentos não são alterados.',
            {
              titulo: `Cancelar NFS-e${d.numero_nota ? ' nº ' + d.numero_nota : ''}?`,
              confirmar: 'Solicitar cancelamento',
            },
          );
          if (!ok) return;
          patchState(store, { ocupado: true });
          api.cancelar(d.id, 'Cancelamento solicitado pelo operador').subscribe({
            next: () => {
              patchState(store, { ocupado: false });
              notify.ok('Cancelamento solicitado — acompanhe o status.');
              this.carregar();
            },
            error: (e) => {
              patchState(store, { ocupado: false });
              notify.erro(e);
            },
          });
        },

        arquivoUrl(id: number, tipo: 'pdf' | 'xml'): string {
          return api.arquivoUrl(id, tipo);
        },

        rotuloStatus(s: M.StatusFiscal): string {
          return ROTULO_STATUS[s]?.rotulo ?? s;
        },

        pillStatus(s: M.StatusFiscal): string {
          return ROTULO_STATUS[s]?.pill ?? 'pill-off';
        },

        tomadorNome(p: M.PreparaNfse): string {
          return (p.tomador['name'] ?? p.tomador['nome'] ?? '—') as string;
        },

        tomadorDoc(p: M.PreparaNfse): string {
          const doc = (p.tomador['federalTaxNumber'] ?? p.tomador['documento'] ?? '') as string;
          const email = (p.tomador['email'] ?? '') as string;
          return [doc, email].filter(Boolean).join(' · ');
        },
      };
    },
  ),
);
