// Lógica e estado de estacionamento — NgRx SignalStore (padrão do projeto).
// O componente provê e injeta `EstacionamentoStore`; bindings usam `store.<membro>`.
import { computed, effect, inject } from '@angular/core';
import { AuthStore } from '@core/services/auth.store';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { FormControl, Validators } from '@angular/forms';
import {
  patchState,
  signalStore,
  withComputed,
  withHooks,
  withMethods,
  withProps,
  withState,
} from '@ngrx/signals';
import { EstacionamentoApi } from '@core/api/estacionamento.api';
import { Acomodacao } from '@core/models/catalogo.models';
import { VagaEstacionamento } from '@core/models/estacionamento.models';
import { ConfirmService } from '@core/services/confirm.service';
import { NotifyService } from '@core/services/notify.service';
import { RealtimeService } from '@core/services/realtime.service';
import { TourService } from '@core/services/tour.service';
import type { ColDef } from 'ag-grid-community';
import {
  AcaoDef,
  AcoesCell,
  SelectCell,
  StatusChipCell,
  TextoSubCell,
} from '@shared/data-grid/grid-cells';

interface EstacionamentoState {
  vagas: VagaEstacionamento[];
  acomodacoes: Acomodacao[];
  carregando: boolean;
  /** Termo da busca já normalizado — alimenta o filtro instantâneo. */
  termo: string;
  buscaFoco: boolean;
  apenasAtivas: boolean;
}

const estadoInicial: EstacionamentoState = {
  vagas: [],
  acomodacoes: [],
  carregando: true,
  termo: '',
  buscaFoco: false,
  apenasAtivas: false,
};

export const EstacionamentoStore = signalStore(
  withState(estadoInicial),

  // Membros não-reativos (forms, constantes) — sem sinal de estado.
  withProps(() => ({
    busca: new FormControl('', { nonNullable: true }),
    numero: new FormControl<number | null>(null, [
      Validators.required,
      Validators.min(1),
    ]),
    /** Linhas fantasma exibidas enquanto a lista carrega. */
    skel: [1, 2, 3, 4],
  })),

  withComputed(({ vagas, acomodacoes, termo, apenasAtivas }) => ({
    /** Vagas sem acomodação vinculada — exibidas no selo do cabeçalho. */
    livres: computed(() => vagas().filter((v) => !v.idacomodacao).length),

    /** Filtro instantâneo: número da vaga, nome/número da acomodação ou "livre". */
    vagasFiltradas: computed(() => {
      const q = termo();
      return vagas().filter((v) => {
        if (apenasAtivas() && !v.ativo) return false;
        if (!q) return true;
        const acomod = acomodacoes().find((a) => a.id === v.idacomodacao);
        return (
          v.numero.toLowerCase().includes(q) ||
          (acomod ? `${acomod.nome} ${acomod.numero}`.toLowerCase().includes(q) : false) ||
          (q === 'livre' && !v.idacomodacao)
        );
      });
    }),
  })),

  withMethods(
    (
      store,
      api = inject(EstacionamentoApi),
      notify = inject(NotifyService),
      tour = inject(TourService),
      confirm = inject(ConfirmService),
    ) => ({
      focarBusca(foco: boolean): void {
        patchState(store, { buscaFoco: foco });
      },

      alternarApenasAtivas(): void {
        patchState(store, { apenasAtivas: !store.apenasAtivas() });
      },

      definirTermo(termo: string): void {
        patchState(store, { termo });
      },

      carregar(): void {
        api.listarVagas().subscribe({
          next: (vagas) => patchState(store, { vagas, carregando: false }),
          error: (e) => {
            patchState(store, { carregando: false });
            notify.erro(e);
          },
        });
      },

      criar(): void {
        const n = store.numero.value;
        if (n == null || n < 1) return;
        api.criarVaga(String(n)).subscribe({
          next: () => {
            store.numero.reset();
            notify.ok('Vaga cadastrada.');
            this.carregar();
          },
          error: (e) => notify.erro(e),
        });
      },

      vincular(v: VagaEstacionamento, idacomodacao: number | null): void {
        api.vincularVaga(v.id, idacomodacao).subscribe({
          next: () => {
            notify.ok('Vínculo atualizado.');
            this.carregar();
          },
          error: (e) => notify.erro(e),
        });
      },

      status(v: VagaEstacionamento, ativo: boolean): void {
        api.statusVaga(v.id, ativo).subscribe({
          next: () => this.carregar(),
          error: (e) => notify.erro(e),
        });
      },

      async remover(v: VagaEstacionamento): Promise<void> {
        const ok = await confirm.perguntar(`Remover a vaga ${v.numero}?`, {
          titulo: 'Remover vaga',
          confirmar: 'Remover',
        });
        if (!ok) return;
        api.removerVaga(v.id).subscribe({
          next: () => {
            notify.ok('Vaga removida.');
            this.carregar();
          },
          error: (e) => notify.erro(e),
        });
      },

      /** Tour guiado da tela (driver.js). */
      iniciarTour(): void {
        tour.iniciar([
          {
            popover: {
              title: 'Bem-vindo à tela de Estacionamento!',
              description:
                'Este tour rápido mostra cada parte da tela. Avance com <b>Próximo</b> ' +
                'e feche a qualquer momento no ✕ ou pela tecla Esc.',
            },
          },
          {
            element: '#tour-form',
            popover: {
              title: 'Cadastrar nova vaga',
              description:
                'Digite o <b>número da vaga física</b> e clique em <b>Cadastrar</b>. ' +
                'A vaga entra na lista na hora.',
              side: 'bottom',
            },
          },
          {
            element: '#tour-busca',
            popover: {
              title: 'Busca rápida',
              description:
                'Filtre por <b>número da vaga</b> ou pelo <b>nome da acomodação</b> — ' +
                'a lista filtra sozinha enquanto digita. Dica: digite <b>livre</b> para ' +
                'ver só as vagas sem dono.',
              side: 'bottom',
            },
          },
          {
            element: '#tour-ativas',
            popover: {
              title: 'Somente ativas',
              description:
                'Ligado, a lista mostra apenas vagas ativas. Desligado, aparecem ' +
                'todas — inclusive as inativas.',
              side: 'bottom',
            },
          },
          {
            element: '#tour-tabela',
            popover: {
              title: 'Lista de vagas',
              description:
                'Cada linha é uma vaga: número, acomodação dona da vaga e o status.',
              side: 'top',
            },
          },
          {
            element: 'tr.est-row .est-vinc',
            skipMissingElement: true,
            popover: {
              title: 'Vincular a uma acomodação',
              description:
                'Use o seletor para escolher qual <b>acomodação</b> fica com a vaga. ' +
                'A bolinha fica <b>destacada quando vinculada</b> e cinza quando livre. ' +
                'A troca salva na hora.',
              side: 'top',
            },
          },
          {
            element: 'tr.est-row .st-chip',
            skipMissingElement: true,
            popover: {
              title: 'Ativar / desativar',
              description:
                'Clique no selo para mudar o status — <b>Ativo</b> aparece ' +
                'destacado, <b>Inativo</b> esmaecido. Vagas inativas não aparecem ' +
                'na hora da reserva.',
              side: 'top',
            },
          },
          {
            element: 'tr.est-row .acao-btn',
            skipMissingElement: true,
            popover: {
              title: 'Excluir vaga',
              description:
                'A <b>lixeira</b> exclui a vaga — sempre pedindo confirmação ' +
                'antes. Disponível apenas para administradores.',
              side: 'left',
            },
          },
          {
            popover: {
              title: 'Pronto!',
              description:
                'Você já conhece a tela de Estacionamento. Para rever, clique em ' +
                '<b>Tutorial</b> no topo a qualquer momento.',
            },
          },
        ]);
      },
    }),
  ),

  // Colunas AG Grid — por último: precisam do estado e dos métodos já definidos.
  withProps((store) => {
      const auth = inject(AuthStore);
    return {
      colunas: [
        {
          headerName: 'Vaga',
          field: 'numero',
          flex: 1.1,
          minWidth: 140,
          cellRenderer: TextoSubCell,
          cellRendererParams: {
            titulo: (v: VagaEstacionamento) => `Vaga ${v.numero}`,
            sub: (v: VagaEstacionamento) => `#${v.id}`,
          },
        },
        {
          headerName: 'Acomodação vinculada',
          field: 'idacomodacao',
          flex: 1.4,
          minWidth: 210,
          sortable: false,
          cellRenderer: SelectCell,
          cellRendererParams: {
            rotulo: 'Acomodação vinculada',
            opcoes: () => [
              { valor: '', rotulo: 'Livre' },
              ...store.acomodacoes().map((a) => ({
                valor: String(a.id),
                rotulo: `${a.nome} (${a.numero})`,
              })),
            ],
            valor: (v: VagaEstacionamento) =>
              v.idacomodacao === null ? '' : String(v.idacomodacao),
            onChange: (v: VagaEstacionamento, x: string) =>
              store.vincular(v, x === '' ? null : Number(x)),
          },
        },
        {
          headerName: 'Status',
          field: 'ativo',
          width: 110,
          cellRenderer: StatusChipCell,
          cellRendererParams: {
            rotulo: (v: VagaEstacionamento) => (v.ativo ? 'Ativo' : 'Inativo'),
            tom: (v: VagaEstacionamento) => (v.ativo ? 'ok' : 'neutro'),
            onClick: (v: VagaEstacionamento) => store.status(v, !v.ativo),
          },
        },
        ...(auth.isAdmin()
          ? [
              {
                headerName: 'Ações',
                width: 90,
                sortable: false,
                filter: false,
                resizable: false,
                cellRenderer: AcoesCell,
                cellRendererParams: {
                  acoes: (): AcaoDef<VagaEstacionamento>[] => [
                    {
                      icone: 'delete',
                      titulo: 'Excluir vaga',
                      classe: 'perigo',
                      onClick: (v: VagaEstacionamento) => store.remover(v),
                    },
                  ],
                },
              } satisfies ColDef<VagaEstacionamento>,
            ]
          : []),
      ] satisfies ColDef<VagaEstacionamento>[],
    };
  }),

  withHooks({
    onInit(
      store,
      api = inject(EstacionamentoApi),
      rt = inject(RealtimeService),
      notify = inject(NotifyService),
    ): void {
      // Realtime — recarrega quando vagas/acomodações mudam em outro lugar.
      let ultimo = -1;
      effect(() => {
        const v = rt.mudanca('estacionamento', 'acomodacao');
        if (ultimo < 0) {
          ultimo = v;
          return;
        }
        if (v !== ultimo) {
          ultimo = v;
          store.carregar();
        }
      });

      store.busca.valueChanges
        .pipe(takeUntilDestroyed())
        .subscribe((v) => store.definirTermo(v.trim().toLowerCase()));

      // Boot consolidado — vagas + acomodações em 1 request.
      api.painelEstacionamento().subscribe({
        next: (p) =>
          patchState(store, {
            vagas: p.vagas,
            acomodacoes: p.acomodacoes,
            carregando: false,
          }),
        error: (e) => {
          patchState(store, { carregando: false });
          notify.erro(e);
        },
      });
    },
  }),
);
