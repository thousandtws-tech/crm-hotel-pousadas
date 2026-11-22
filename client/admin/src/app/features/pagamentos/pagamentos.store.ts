// Lógica e estado de pagamentos — separada da camada de UI (pagamentos.component.ts).
// O componente herda os membros; templates e comportamento não mudam.
import { computed, inject, effect } from '@angular/core';
import { ImpressorasApi } from '@core/api/impressoras.api';
import { PagamentosApi } from '@core/api/pagamentos.api';
import { ComprovanteResumo, FormaPagamento } from '@core/models/pagamentos.models';
import { ConfirmService } from '@core/services/confirm.service';
import { NotifyService } from '@core/services/notify.service';
import { RealtimeService } from '@core/services/realtime.service';
import { TourService } from '@core/services/tour.service';
import { AuthStore } from '@core/services/auth.store';

// Central de pagamentos: comprovantes emitidos + formas de pagamento aceitas.
import { patchState, signalStore, withComputed, withHooks, withMethods, withProps, withState } from '@ngrx/signals';

interface PagamentosState {
  comprovantes: ComprovanteResumo[];
  formas: FormaPagamento[];
  modalFormas: boolean;
  nova: string;
  editando: number | null;
  imprimindo: number | null;
  carregando: boolean;
  termo: string;
  buscaFoco: boolean;
}

function codigoM(c: ComprovanteResumo): string { return c.comprovante.replace(/.[^.]+$/, ""); }

export const PagamentosStore = signalStore(
  withState<PagamentosState>({
    comprovantes: [],
    formas: [],
    modalFormas: false,
    nova: '',
    editando: null,
    imprimindo: null,
    carregando: true,
    termo: '',
    buscaFoco: false,
  }),
  withProps(() => ({
    skel: [0, 1, 2, 3, 4],
  })),
  withComputed((store) => ({
    ativas: computed(() => store.formas().filter((f) => f.ativo).length),
  })),
  withComputed((store) => ({
    filtrados: computed(() => {
    const t = store.termo().trim().toLowerCase();
    if (!t) return store.comprovantes();
    return store.comprovantes().filter(
      (c) =>
        c.cliente.toLowerCase().includes(t) ||
        c.acomodacao.toLowerCase().includes(t) ||
        String(c.idreserva).includes(t) ||
        codigoM(c).toLowerCase().includes(t),
    );
  }),
  })),
  withMethods(
    (store,
      impressorasApi = inject(ImpressorasApi),
      pagamentosApi = inject(PagamentosApi),
      notify = inject(NotifyService),
      confirm = inject(ConfirmService),
      rt = inject(RealtimeService),
      tour = inject(TourService),
      auth = inject(AuthStore),
    ) => {
      return {
        definirTermo(v: string): void {
                patchState(store, { termo: v });
              },
        definirBuscaFoco(v: boolean): void {
                patchState(store, { buscaFoco: v });
              },
        definirModalFormas(v: boolean): void {
                patchState(store, { modalFormas: v });
              },
        definirNova(v: string): void {
                patchState(store, { nova: v });
              },
        definirEditando(v: number | null): void {
                patchState(store, { editando: v });
              },

        onEsc(): void {
            if (store.modalFormas()) patchState(store, { modalFormas: false });
          },
        carregar(): void {
            pagamentosApi.comprovantes().subscribe({
              next: (c) => {
                patchState(store, { comprovantes: c });
                patchState(store, { carregando: false });
              },
              error: (e) => {
                patchState(store, { carregando: false });
                notify.erro(e);
              },
            });
          },
        carregarFormas(): void {
            pagamentosApi.listarPagamentos(false).subscribe({
              next: (p) => patchState(store, { formas: p }),
              error: (e) => notify.erro(e),
            });
          },
        abrirFormas(): void {
            this.carregarFormas();
            patchState(store, { modalFormas: true });
          },
        codigo(c: ComprovanteResumo): string {
            return c.comprovante.replace(/\.[^.]+$/, '');
          },
        iniciais(nome: string | null | undefined): string {
            if (!nome) return '?';
            const p = nome.trim().split(/\s+/);
            return ((p[0]?.[0] ?? '') + (p.length > 1 ? p[p.length - 1][0] : '')).toUpperCase();
          },
        visualizar(c: ComprovanteResumo): void {
            pagamentosApi.comprovanteTexto(c.idreserva).subscribe({
              next: (txt) => {
                const url = URL.createObjectURL(new Blob([txt], { type: 'text/plain;charset=utf-8' }));
                window.open(url, '_blank');
              },
              error: (e) => notify.erro(e),
            });
          },
        baixar(c: ComprovanteResumo): void {
            pagamentosApi.comprovanteTexto(c.idreserva).subscribe({
              next: (txt) => {
                const url = URL.createObjectURL(new Blob([txt], { type: 'text/plain;charset=utf-8' }));
                const a = document.createElement('a');
                a.href = url;
                a.download = c.comprovante;
                a.click();
                URL.revokeObjectURL(url);
              },
              error: (e) => notify.erro(e),
            });
          },
        imprimir(c: ComprovanteResumo): void {
            patchState(store, { imprimindo: c.idreserva });
            impressorasApi.imprimirComprovante(c.idreserva).subscribe({
              next: (r) => {
                patchState(store, { imprimindo: null });
                notify.ok(r.mensagem);
              },
              error: (e) => {
                patchState(store, { imprimindo: null });
                notify.erro(e);
              },
            });
          },
        criar(): void {
            const nome = store.nova().trim();
            if (!nome) return;
            pagamentosApi.criarPagamento(nome).subscribe({
              next: () => {
                patchState(store, { nova: '' });
                this.carregarFormas();
              },
              error: (e) => notify.erro(e),
            });
          },
        salvarNome(p: FormaPagamento, e: Event): void {
            const nome = (e.target as HTMLInputElement).value.trim();
            patchState(store, { editando: null });
            if (!nome || nome === p.nome) return;
            pagamentosApi.atualizarPagamento(p.id, nome, p.version).subscribe({
              next: () => this.carregarFormas(),
              error: (err) => notify.erro(err),
            });
          },
        alternar(p: FormaPagamento): void {
            pagamentosApi.statusPagamento(p.id, !p.ativo).subscribe({
              next: () => this.carregarFormas(),
              error: (e) => notify.erro(e),
            });
          },
        async excluir(p: FormaPagamento): Promise<void> {
            const ok = await confirm.perguntar(`Excluir a forma de pagamento "${p.nome}"?`, {
              titulo: 'Excluir forma de pagamento',
              confirmar: 'Excluir',
            });
            if (!ok) return;
            pagamentosApi.excluirPagamento(p.id).subscribe({
              next: () => {
                notify.ok('Forma de pagamento excluída.');
                this.carregarFormas();
              },
              error: (e) => notify.erro(e),
            });
          },
        valorDe(e: Event): string {
            return (e.target as HTMLInputElement).value;
          },
        /** Tour guiado da tela (driver.js). */
        iniciarTour(): void {
            tour.iniciar([
              {
                popover: {
                  title: 'Bem-vindo à tela de Pagamentos!',
                  description:
                    'Aqui ficam os <b>comprovantes emitidos</b> e as <b>formas de ' +
                    'pagamento</b> aceitas na pousada. Avance com <b>Próximo</b>.',
                },
              },
              {
                element: '.pg-resumo',
                popover: {
                  title: 'Resumo rápido',
                  description:
                    'Quantos <b>comprovantes</b> já foram emitidos e quantas ' +
                    '<b>formas de pagamento</b> estão ativas no momento.',
                  side: 'bottom',
                },
              },
              {
                element: '.pg-busca',
                popover: {
                  title: 'Busca instantânea',
                  description:
                    'Digite o <b>nome do hóspede</b>, o <b>nº da reserva</b> ou a ' +
                    '<b>acomodação</b> — a lista filtra sozinha.',
                  side: 'bottom',
                },
              },
              {
                element: '#tour-tabela',
                popover: {
                  title: 'Comprovantes',
                  description:
                    'Cada linha é um comprovante de check-out. Os botões permitem ' +
                    '<b>visualizar</b> (olho), <b>baixar o arquivo</b> (seta) e ' +
                    '<b>imprimir na térmica</b> (impressora).',
                  side: 'top',
                },
              },
              {
                element: '#tour-formas',
                popover: {
                  title: 'Formas de pagamento',
                  description:
                    'Abre o cadastro dos meios aceitos: <b>PIX, cartões, dinheiro</b>… ' +
                    'O que estiver <b>ativo</b> aparece na hora de receber do hóspede ' +
                    'no check-out.',
                  side: 'bottom',
                },
              },
              {
                popover: {
                  title: 'Pronto!',
                  description:
                    'Tela de Pagamentos dominada. Lembre: comprovante só existe após ' +
                    'o check-out — e a impressão sai direto na térmica da recepção.',
                },
              },
            ]);
          },
      };
    },
  ),
  withHooks({
    onInit(store,
        rt = inject(RealtimeService)) {
      
      let ultimo = -1;
          effect(() => {
            const v = rt.mudanca('forma_pagamento', 'consumo', 'pagamento');
            if (ultimo < 0) {
              ultimo = v;
              return;
            }
            if (v !== ultimo) {
              ultimo = v;
              store.carregar();
              store.carregarFormas();
            }
          });
      store.carregar();
          store.carregarFormas();    },
  }),
);
export type PagamentosStore = InstanceType<typeof PagamentosStore>;
