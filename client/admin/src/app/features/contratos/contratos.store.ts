// Contratos corporativos — NgRx SignalStore (padrão do projeto).
// Empresa com código público e desconto negociado, aplicado quando o
// hóspede digita o código no motor.
import { computed, inject } from '@angular/core';
import { FormBuilder } from '@angular/forms';
import { Validators } from '@angular/forms';
import {
  patchState,
  signalStore,
  withComputed,
  withHooks,
  withMethods,
  withProps,
  withState,
} from '@ngrx/signals';
import { ContratosApi } from '@core/api/contratos.api';
import { NotifyService } from '@core/services/notify.service';
import { TourService } from '@core/services/tour.service';
import * as M from '@core/models';
import type { ColDef } from 'ag-grid-community';
import {
  AcaoDef,
  AcoesCell,
  StatusChipCell,
  TextoSubCell,
} from '@shared/data-grid/grid-cells';

const dataBr = (iso: string): string => {
  const [a, m, d] = iso.split('-');
  return `${d}/${m}/${a}`;
};

const expirado = (c: M.ContratoCorporativo): boolean =>
  c.vigente_ate < new Date().toISOString().slice(0, 10);

interface ContratosState {
  contratos: M.ContratoCorporativo[];
  carregando: boolean;
  salvando: boolean;
  modalForm: boolean;
  editando: M.ContratoCorporativo | null;
}

export const ContratosStore = signalStore(
  withState<ContratosState>({
    contratos: [],
    carregando: true,
    salvando: false,
    modalForm: false,
    editando: null,
  }),

  withProps(() => {
      const fb = inject(FormBuilder);
    return {
      dataBr,
      expirado,
      form: fb.nonNullable.group({
        empresa: ['', [Validators.required, Validators.minLength(3)]],
        codigo: ['', [Validators.required, Validators.minLength(4)]],
        desconto_pct: [10, [Validators.required, Validators.min(0.5), Validators.max(100)]],
        vigente_de: ['', Validators.required],
        vigente_ate: ['', Validators.required],
        contato: [''],
        email: [''],
        notas: [''],
      }),
    };
  }),

  withComputed(({ contratos }) => ({
    ativos: computed(() => contratos().filter((c) => c.ativo).length),
    expirados: computed(() => contratos().filter((c) => expirado(c)).length),
    descontoMedio: computed(() => {
      const ativos = contratos().filter((c) => c.ativo);
      if (!ativos.length) return '—';
      const soma = ativos.reduce((acc, c) => acc + Number(c.desconto_pct || 0), 0);
      return `${(soma / ativos.length).toFixed(1).replace('.', ',')}%`;
    }),
  })),

  withMethods(
    (
      store,
      api = inject(ContratosApi),
      notify = inject(NotifyService),
      tour = inject(TourService),
    ) => {
      // Aplica a entidade retornada direto na lista — evita o refetch de 1 RTT.
      const upsert = (salvo: M.ContratoCorporativo): void => {
        const l = store.contratos();
        const i = l.findIndex((c) => c.id === salvo.id);
        const nl = i >= 0 ? l.map((c) => (c.id === salvo.id ? salvo : c)) : [...l, salvo];
        patchState(store, {
          contratos: [...nl].sort((a, b) => a.empresa.localeCompare(b.empresa)),
        });
      };

      return {
        carregar(): void {
          api.listarContratos().subscribe({
            next: (l) => patchState(store, { contratos: l, carregando: false }),
            error: () => {
              patchState(store, { carregando: false });
              notify.erroMsg('Falha ao carregar contratos.');
            },
          });
        },

        abrirForm(c: M.ContratoCorporativo | null): void {
          store.form.reset({
            empresa: c?.empresa ?? '',
            codigo: c?.codigo ?? '',
            desconto_pct: Number(c?.desconto_pct ?? 10),
            vigente_de: c?.vigente_de ?? new Date().toISOString().slice(0, 10),
            vigente_ate: c?.vigente_ate ?? '',
            contato: c?.contato ?? '',
            email: c?.email ?? '',
            notas: c?.notas ?? '',
          });
          patchState(store, { editando: c, modalForm: true });
        },

        salvar(): void {
          if (store.form.invalid) {
            store.form.markAllAsTouched();
            return;
          }
          const v = store.form.getRawValue();
          const input: M.ContratoInput = {
            empresa: v.empresa.trim(),
            codigo: v.codigo.trim().toUpperCase(),
            desconto_pct: v.desconto_pct,
            vigente_de: v.vigente_de,
            vigente_ate: v.vigente_ate,
            contato: v.contato.trim() || null,
            email: v.email.trim() || null,
            notas: v.notas.trim() || null,
          };
          patchState(store, { salvando: true });
          const c = store.editando();
          const req = c
            ? api.atualizarContrato(c.id, input)
            : api.criarContrato(input);
          req.subscribe({
            next: (salvo) => {
              patchState(store, { salvando: false, modalForm: false });
              upsert(salvo);
              notify.ok('Contrato salvo.');
            },
            error: (e) => {
              patchState(store, { salvando: false });
              notify.erroMsg(e?.error?.erro ?? 'Falha ao salvar.');
            },
          });
        },

        fecharForm(): void {
          patchState(store, { modalForm: false });
        },

        alternar(c: M.ContratoCorporativo): void {
          api.definirContratoAtivo(c.id, !c.ativo).subscribe({
            next: (salvo) => upsert(salvo),
            error: () => notify.erroMsg('Falha ao alterar o status.'),
          });
        },

        iniciarTour(): void {
          tour.iniciar([
            {
              popover: {
                title: 'Contratos corporativos',
                description:
                  'Desconto negociado por <b>código</b> — o hóspede da empresa ' +
                  'digita no motor de reservas e a diária sai reduzida na hora.',
              },
            },
            {
              element: '#tour-kpis',
              popover: {
                title: 'Carteira de contratos',
                description:
                  'Quantos códigos estão <b>ativos</b>, expirados e o desconto ' +
                  'médio praticado — saúde do canal corporativo num relance.',
                side: 'bottom',
              },
            },
            {
              element: '#tour-novo',
              popover: {
                title: 'Novo contrato',
                description:
                  'Defina empresa, código, percentual de desconto e vigência. ' +
                  'Fora da validade o código <b>para de funcionar sozinho</b>.',
                side: 'bottom',
              },
            },
          ]);
        },
      };
    },
  ),

  // Colunas AG Grid — por último: usam métodos e helpers já definidos.
  withProps((store) => ({
    colunas: [
      {
        headerName: 'Empresa',
        field: 'empresa',
        flex: 1.6,
        minWidth: 190,
        cellRenderer: TextoSubCell,
        cellRendererParams: {
          titulo: (c: M.ContratoCorporativo) => c.empresa,
          sub: (c: M.ContratoCorporativo) => c.notas ?? '',
        },
      },
      { headerName: 'Código', field: 'codigo', width: 130 },
      {
        headerName: 'Desconto',
        field: 'desconto_pct',
        width: 105,
        type: 'rightAligned',
        valueFormatter: (p: { data?: M.ContratoCorporativo }) =>
          `${p.data?.desconto_pct ?? 0}%`,
      },
      {
        headerName: 'Vigência',
        flex: 1.2,
        minWidth: 190,
        cellRenderer: TextoSubCell,
        cellRendererParams: {
          titulo: (c: M.ContratoCorporativo) =>
            `${dataBr(c.vigente_de)} → ${dataBr(c.vigente_ate)}`,
          sub: (c: M.ContratoCorporativo) => (expirado(c) ? 'expirado' : ''),
        },
      },
      {
        headerName: 'Contato',
        flex: 1.2,
        minWidth: 170,
        valueGetter: (p: { data?: M.ContratoCorporativo }) =>
          `${p.data?.contato ?? '—'} · ${p.data?.email ?? '—'}`,
      },
      {
        headerName: 'Status',
        field: 'ativo',
        width: 105,
        cellRenderer: StatusChipCell,
        cellRendererParams: {
          rotulo: (c: M.ContratoCorporativo) => (c.ativo ? 'Ativo' : 'Inativo'),
          tom: (c: M.ContratoCorporativo) => (c.ativo ? 'ok' : 'neutro'),
        },
      },
      {
        headerName: 'Ações',
        width: 110,
        sortable: false,
        filter: false,
        resizable: false,
        cellRenderer: AcoesCell,
        cellRendererParams: {
          acoes: (c: M.ContratoCorporativo): AcaoDef<M.ContratoCorporativo>[] => [
            { icone: 'edit', titulo: 'Editar', onClick: (x) => store.abrirForm(x) },
            {
              icone: c.ativo ? 'block' : 'check_circle',
              titulo: c.ativo ? 'Desativar' : 'Reativar',
              classe: c.ativo ? 'perigo' : 'ok',
              onClick: (x) => store.alternar(x),
            },
          ],
        },
      },
    ] satisfies ColDef<M.ContratoCorporativo>[],
  })),

  withHooks({
    onInit: (store) => store.carregar(),
  }),
);
