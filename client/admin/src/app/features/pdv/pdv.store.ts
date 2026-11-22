// Lógica e estado de pdv — separada da camada de UI (pdv.component.ts).
// O componente herda os membros; templates e comportamento não mudam.
import { computed, effect, inject } from '@angular/core';
import { FormControl, FormGroup, Validators } from '@angular/forms';
import { ComunicacaoApi } from '@core/api/comunicacao.api';
import { PdvApi } from '@core/api/pdv.api';
import { num } from '@core/utils/num.utils';

import { ContaFinanceira } from '@core/models/financeiro.models';
import { Funcionario } from '@core/models/funcionarios.models';
import { FormaPagamento } from '@core/models/pagamentos.models';
import { ComandaItemView, ComandaView, ComissaoResumo, ComissaoView, GarcomView, ItemVendaView, MesaView } from '@core/models/pdv.models';
import { ReservaResumo } from '@core/models/reservas.models';
import { NotifyService } from '@core/services/notify.service';
import { RealtimeService } from '@core/services/realtime.service';
import type { Signal } from '@angular/core';
import type { ElementRef } from '@angular/core';
import type { ColDef, ValueFormatterParams } from 'ag-grid-community';
import { AcaoDef, AcoesCell, fmtDataHoraGrid, StatusChipCell, TextoSubCell } from '@shared/data-grid/grid-cells';

const BRL = new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' });
const fmt = (v: string | number | null | undefined) => BRL.format(num(v));

type Aba = 'mesas' | 'comandas' | 'garcons';

/** Rótulo humano da comanda — mesa, quarto ou balcão. */
function rotuloComanda(c: ComandaView): string {
  if (c.tipo === 'mesa') return `Mesa ${c.mesa_numero ?? '?'}`;
  if (c.tipo === 'quarto') return `Quarto ${c.quarto_numero ?? '?'}`;
  return c.rotulo ?? 'Balcão';
}
import { patchState, signalStore, withComputed, withHooks, withMethods, withProps, withState } from '@ngrx/signals';

interface PdvState {
  refs: PdvRefs | null;
  aba: Aba;
  salvando: boolean;
  tipoAtend: 'mesa' | 'quarto' | 'balcao';
  buscaAtend: string;
  buscaProd: string;
  filtroLista: 'todas' | 'livre' | 'ocupada';
  catProd: string | null;
  comandasAbertas: ComandaView[];
  selecao: {
    tipo: 'mesa' | 'quarto' | 'balcao';
    id: number | null;
    rotulo: string;
  } | null;
  mesas: MesaView[];
  comandas: ComandaView[];
  comanda: ComandaView | null;
  itens: ComandaItemView[];
  itensVenda: ItemVendaView[];
  garcons: GarcomView[];
  funcionarios: Funcionario[];
  reservasEstadia: ReservaResumo[];
  contas: ContaFinanceira[];
  formas: FormaPagamento[];
  comissoes: ComissaoView[];
  resumoComissoes: ComissaoResumo[];
  novaMesa: boolean;
  abrindo: boolean;
  fechando: boolean;
  modo: 'pagar' | 'faturar';
  pagando: number | null;
  cancelando: 'item' | 'comanda' | null;
  cancelandoItem: number | null;
  comandasPage: number;
  comandasTotal: number;
  comissoesPage: number;
  comissoesTotal: number;
}

export interface PdvRefs {
  modalVoltar: Signal<ElementRef<HTMLButtonElement> | undefined>;
}

function comandaDoQuartoM(abertas: ComandaView[], numero: string | null | undefined): ComandaView | undefined { return abertas.find((c) => c.tipo === "quarto" && String(c.quarto_numero) === String(numero)); }

export const PdvStore = signalStore(
  withState<PdvState>({
    refs: null,
    aba: 'mesas',
    salvando: false,
    tipoAtend: 'mesa',
    buscaAtend: '',
    buscaProd: '',
    filtroLista: 'todas',
    catProd: null,
    comandasAbertas: [],
    selecao: null,
    mesas: [],
    comandas: [],
    comanda: null,
    itens: [],
    itensVenda: [],
    garcons: [],
    funcionarios: [],
    reservasEstadia: [],
    contas: [],
    formas: [],
    comissoes: [],
    resumoComissoes: [],
    novaMesa: false,
    abrindo: false,
    fechando: false,
    modo: 'pagar',
    pagando: null,
    cancelando: null,
    cancelandoItem: null,
    comandasPage: 1,
    comandasTotal: 0,
    comissoesPage: 1,
    comissoesTotal: 0,
  }),
  withProps(() => ({
    num: num,
    fmt: fmt,
    rotulo: rotuloComanda,
    abas: [
    { id: 'mesas', rotulo: 'Mesas', icone: 'grid_view' },
    { id: 'comandas', rotulo: 'Comandas', icone: 'assignment' },
    { id: 'garcons', rotulo: 'Garçons & Comissões', icone: 'group' },
  ] as const,
    tipos: [
    { id: 'mesa' as const, rotulo: 'Mesa', icone: 'table_restaurant' },
    { id: 'quarto' as const, rotulo: 'Quarto', icone: 'hotel' },
    { id: 'balcao' as const, rotulo: 'Balcão', icone: 'storefront' },
  ],
    tiposAtend: [
    { id: 'mesa' as const, rotulo: 'Mesas' },
    { id: 'quarto' as const, rotulo: 'Quartos' },
    { id: 'balcao' as const, rotulo: 'Balcão' },
  ],
    colunasComandas: ([
    { headerName: 'Nº', field: 'id', width: 80, type: 'rightAligned' },
    {
      headerName: 'Comanda',
      flex: 1.5,
      minWidth: 170,
      cellRenderer: TextoSubCell,
      cellRendererParams: {
        titulo: (c: ComandaView) => rotuloComanda(c),
        sub: (c: ComandaView) => c.cliente_nome ?? '',
      },
    },
    {
      headerName: 'Garçom',
      field: 'garcom_nome',
      flex: 1,
      minWidth: 130,
      valueFormatter: (p: ValueFormatterParams) => p.data?.garcom_nome ?? '—',
    },
    {
      headerName: 'Abertura',
      field: 'aberto_em',
      width: 150,
      valueFormatter: (p: ValueFormatterParams) => fmtDataHoraGrid(p.data?.aberto_em),
    },
    { headerName: 'Itens', field: 'itens_pendentes', width: 90, type: 'rightAligned' },
    {
      headerName: 'Total',
      field: 'total',
      width: 120,
      type: 'rightAligned',
      valueFormatter: (p: ValueFormatterParams) =>
        p.data ? fmt(p.data.status === 'fechada' ? p.data.total : p.data.total_itens) : '',
    },
    {
      headerName: 'Status',
      field: 'status',
      width: 115,
      cellRenderer: StatusChipCell,
      cellRendererParams: {
        rotulo: (c: ComandaView) => c.status,
        tom: (c: ComandaView) =>
          c.status === 'fechada' ? 'ok' : c.status === 'cancelada' ? 'neutro' : 'info',
      },
    },
  ]) as ColDef<ComandaView>[],
    colunasGarcons: undefined as unknown as ColDef<GarcomView>[] /* lateInit */,
    colunasComissoes: undefined as unknown as ColDef<ComissaoView>[] /* lateInit */,
    POR_PAGINA: 15,
    mesaForm: new FormGroup({
    numero: new FormControl('', { nonNullable: true, validators: [Validators.required] }),
    lugares: new FormControl(4, { nonNullable: true, validators: [Validators.min(1)] }),
  }),
    abrirForm: new FormGroup({
    tipo: new FormControl<'mesa' | 'quarto' | 'balcao'>('balcao', { nonNullable: true }),
    idmesa: new FormControl<number | null>(null),
    idquarto: new FormControl<number | null>(null),
    idgarcom: new FormControl<number | null>(null),
    rotulo: new FormControl('', { nonNullable: true }),
  }),
    fecharForm: new FormGroup({
    idconta_financeira: new FormControl<number | null>(null),
    idforma_pagamento: new FormControl<number | null>(null),
    desconto: new FormControl<number | null>(null),
  }),
    garcomForm: new FormGroup({
    idfuncionario: new FormControl<number | null>(null, { validators: [Validators.required] }),
    percentual: new FormControl<number | null>(null, {
      validators: [Validators.required, Validators.min(0), Validators.max(100)],
    }),
  }),
    pagarForm: new FormGroup({
    idconta_financeira: new FormControl<number | null>(null, { validators: [Validators.required] }),
    idforma_pagamento: new FormControl<number | null>(null),
  }),
    filtroStatus: new FormControl<string | null>('aberta'),
    cancelForm: new FormGroup({
    motivo: new FormControl('', { nonNullable: true, validators: [Validators.required] }),
  }),
  })),
  withComputed((store) => ({
    qAtend: computed(() => store.buscaAtend().trim().toLowerCase()),
    mesasAtivas: computed(() => store.mesas().filter((m) => m.ativo)),
  })),
  withComputed((store) => ({
    mesasInativas: computed(() => store.mesas().filter((m) => !m.ativo)),
  })),
  withComputed((store) => ({
    comandasTotalPaginas: computed(() =>
    Math.max(1, Math.ceil(store.comandasTotal() / store.POR_PAGINA)),
  ),
  })),
  withComputed((store) => ({
    comissoesTotalPaginas: computed(() =>
    Math.max(1, Math.ceil(store.comissoesTotal() / store.POR_PAGINA)),
  ),
  })),
  withComputed((store) => ({
    mesasLivres: computed(() => store.mesasAtivas().filter((m) => m.idcomanda === null)),
  })),
  withComputed((store) => ({
    garconsAtivos: computed(() => store.garcons().filter((g) => g.ativo)),
  })),
  withComputed((store) => ({
    mesasVisiveis: computed(() => {
    const q = store.qAtend();
    const f = store.filtroLista();
    return store.mesasAtivas().filter((m) => {
      if (f === 'livre' && m.idcomanda !== null) return false;
      if (f === 'ocupada' && m.idcomanda === null) return false;
      return !q || String(m.numero).toLowerCase().includes(q);
    });
  }),
  })),
  withComputed((store) => ({
    quartosVisiveis: computed(() => {
    const q = store.qAtend();
    const f = store.filtroLista();
    return store.reservasEstadia().filter((r) => {
      const com = comandaDoQuartoM(store.comandasAbertas(), r.quarto_numero);
      if (f === 'livre' && com) return false;
      if (f === 'ocupada' && !com) return false;
      return (
        !q ||
        String(r.quarto_numero).toLowerCase().includes(q) ||
        (r.cliente_nome ?? '').toLowerCase().includes(q)
      );
    });
  }),
  })),
  withComputed((store) => ({
    balcaoVisiveis: computed(() => {
    const q = store.qAtend();
    return store.comandasAbertas().filter(
      (c) => c.tipo === 'balcao' && (!q || (c.rotulo ?? 'balcão').toLowerCase().includes(q)),
    );
  }),
  })),
  withComputed((store) => ({
    categorias: computed(() => {
    const set = new Set<string>();
    for (const i of store.itensVenda()) if (i.categoria_nome) set.add(i.categoria_nome);
    return [...set].sort();
  }),
  })),
  withComputed((store) => ({
    itensFiltrados: computed(() => {
    const cat = store.catProd();
    const q = store.buscaProd().trim().toLowerCase();
    return store.itensVenda().filter(
      (i) => (!cat || i.categoria_nome === cat) && (!q || i.nome.toLowerCase().includes(q)),
    );
  }),
  })),
  withMethods(
    (store,
      comunicacaoApi = inject(ComunicacaoApi),
      pdvApi = inject(PdvApi),
      notify = inject(NotifyService),
      rt = inject(RealtimeService),
    ) => {


      return {
    vincular(r: PdvRefs): void {
      patchState(store, { refs: r });
    },
        definirTipoAtend(v: 'mesa' | 'quarto' | 'balcao'): void {
                patchState(store, { tipoAtend: v });
              },
        definirBuscaAtend(v: string): void {
                patchState(store, { buscaAtend: v });
              },
        definirFiltroLista(v: 'todas' | 'livre' | 'ocupada'): void {
                patchState(store, { filtroLista: v });
              },
        alternarNovaMesa(): void {
                patchState(store, { novaMesa: !store.novaMesa() });
              },
        definirBuscaProd(v: string): void {
                patchState(store, { buscaProd: v });
              },
        definirCatProd(v: string | null): void {
                patchState(store, { catProd: v });
              },
        definirFechando(v: boolean): void {
                patchState(store, { fechando: v });
              },
        definirCancelando(v: 'item' | 'comanda' | null): void {
                patchState(store, { cancelando: v });
              },
        alternarAbrindo(): void {
                patchState(store, { abrindo: !store.abrindo() });
              },
        definirPagando(v: number | null): void {
                patchState(store, { pagando: v });
              },

        rotuloItem(status: string): string {
            return status === 'em_preparo' ? 'em preparo' : status;
          },
        mudarAba(a: Aba): void {
            patchState(store, { aba: a });
            if (a === 'comandas') this.carregarComandas();
            if (a === 'garcons') this.carregarComissoes();
          },
        carregarMesas(): void {
            pdvApi.listarMesas().subscribe({
              next: (m) => patchState(store, { mesas: m }),
              error: () => notify.erro('Falha ao carregar mesas.'),
            });
          },
        carregarComandas(): void {
            pdvApi
              .listarComandas({
                status: store.filtroStatus.value,
                page: store.comandasPage(),
                porPagina: store.POR_PAGINA,
              })
              .subscribe({
                next: (p) => {
                  patchState(store, { comandas: p.items });
                  patchState(store, { comandasTotal: p.total });
                },
                error: () => notify.erro('Falha ao carregar comandas.'),
              });
          },
        paginarComandas(p: number): void {
            patchState(store, { comandasPage: p });
            this.carregarComandas();
          },
        paginarComissoes(p: number): void {
            patchState(store, { comissoesPage: p });
            this.carregarComissoes();
          },
        carregarGarcons(): void {
            pdvApi.listarGarcons().subscribe({
              next: (g) => patchState(store, { garcons: g }),
              error: () => {},
            });
          },
        carregarComissoes(): void {
            comunicacaoApi
              .listarComissoes({ page: store.comissoesPage(), porPagina: store.POR_PAGINA })
              .subscribe({
                next: (p) => {
                  patchState(store, { comissoes: p.items });
                  patchState(store, { comissoesTotal: p.total });
                },
                error: () => notify.erro('Falha ao carregar comissões.'),
              });
            pdvApi.resumoComissoes().subscribe({
              next: (r) => patchState(store, { resumoComissoes: r }),
              error: () => {},
            });
          },
        // -------------------------------------------------------------------- mesas
        criarMesa(): void {
            const v = store.mesaForm.getRawValue();
            pdvApi.criarMesa(v.numero.trim(), v.lugares).subscribe({
              next: () => {
                notify.ok('Mesa criada.');
                store.mesaForm.reset({ numero: '', lugares: 4 });
                patchState(store, { novaMesa: false });
                this.carregarMesas();
              },
              error: (e) => notify.erro(e?.error?.erro?.mensagem ?? 'Falha ao criar mesa.'),
            });
          },
        clicarMesa(m: MesaView): void {
            if (m.idcomanda !== null) {
              this.abrirDetalhe(m.idcomanda);
              return;
            }
            // mesa livre → abertura rápida na coluna de atendimentos
            patchState(store, { selecao: { tipo: 'mesa', id: m.id, rotulo: String(m.numero) } });
            store.abrirForm.patchValue({ tipo: 'mesa', idmesa: m.id, idquarto: null, rotulo: '' });
          },
        clicarQuarto(r: ReservaResumo): void {
            const aberta = this.comandaDoQuarto(r.quarto_numero);
            if (aberta) {
              this.abrirDetalhe(aberta.id);
              return;
            }
            patchState(store, { selecao: { tipo: 'quarto', id: r.idquarto, rotulo: String(r.quarto_numero) } });
            store.abrirForm.patchValue({ tipo: 'quarto', idquarto: r.idquarto, idmesa: null, rotulo: '' });
          },
        comandaDoQuarto(quartoNumero: string | null | undefined): ComandaView | undefined {
            return store.comandasAbertas().find(
              (c) => c.tipo === 'quarto' && String(c.quarto_numero) === String(quartoNumero),
            );
          },
        novoBalcao(): void {
            patchState(store, { selecao: { tipo: 'balcao', id: null, rotulo: '' } });
            store.abrirForm.patchValue({ tipo: 'balcao', idmesa: null, idquarto: null, rotulo: '' });
          },
        limparSelecao(): void {
            patchState(store, { selecao: null });
            store.abrirForm.reset({
              tipo: 'balcao',
              idmesa: null,
              idquarto: null,
              idgarcom: null,
              rotulo: '',
            });
          },
        selecionada(idcomanda: number | null, idmesa: number): boolean {
            const sel = store.selecao();
            if (sel?.tipo === 'mesa' && sel.id === idmesa) return true;
            const com = store.comanda();
            return com !== null && idcomanda !== null && com.id === idcomanda;
          },
        eyebrowComanda(c: ComandaView): string {
            return c.tipo === 'mesa'
              ? 'Comanda da mesa'
              : c.tipo === 'quarto'
                ? 'Comanda do quarto'
                : 'Comanda do balcão';
          },
        rotuloStatus(s: string): string {
            return s === 'aberta' ? 'Aberta' : s === 'fechada' ? 'Fechada' : 'Cancelada';
          },
        /** Esc fecha qualquer modal aberto (fechamento/cancelamento). */
        fecharModais(): void {
            patchState(store, { fechando: false });
            patchState(store, { cancelando: null });
          },
        // ----------------------------------------------------------------- comandas
        setTipo(t: 'mesa' | 'quarto' | 'balcao'): void {
            store.abrirForm.patchValue({ tipo: t, idmesa: null, idquarto: null });
          },
        abrirValido(): boolean {
            const v = store.abrirForm.getRawValue();
            if (v.tipo === 'mesa') return v.idmesa !== null;
            if (v.tipo === 'quarto') return v.idquarto !== null;
            return v.rotulo.trim().length > 0;
          },
        abrirComanda(): void {
            const v = store.abrirForm.getRawValue();
            patchState(store, { salvando: true });
            pdvApi
              .abrirComanda({
                tipo: v.tipo,
                idmesa: v.idmesa,
                idquarto: v.idquarto,
                idgarcom: v.idgarcom,
                rotulo: v.rotulo.trim() || null,
              })
              .subscribe({
                next: (c) => {
                  patchState(store, { salvando: false });
                  notify.ok(`Comanda Nº${c.id} aberta.`);
                  patchState(store, { abrindo: false });
                  patchState(store, { selecao: null });
                  store.abrirForm.reset({
                    tipo: 'balcao',
                    idmesa: null,
                    idquarto: null,
                    idgarcom: null,
                    rotulo: '',
                  });
                  this.carregarMesas();
                  this.carregarComandas();
                  this.carregarAbertas();
                  this.abrirDetalhe(c.id);
                },
                error: (e) => {
                  patchState(store, { salvando: false });
                  notify.erro(e?.error?.erro?.mensagem ?? 'Falha ao abrir comanda.');
                },
              });
          },
        abrirDetalhe(id: number): void {
            patchState(store, { aba: 'mesas' });
            patchState(store, { selecao: null });
            pdvApi.buscarComanda(id).subscribe({
              next: (c) => {
                patchState(store, { comanda: c });
                patchState(store, { fechando: false });
                patchState(store, { cancelando: null });
                pdvApi.itensComanda(id).subscribe({
                  next: (i) => patchState(store, { itens: i }),
                  error: () => {},
                });
              },
              error: (e) => notify.erro(e?.error?.erro?.mensagem ?? 'Comanda não encontrada.'),
            });
          },
        fecharDetalhe(): void {
            patchState(store, { comanda: null });
            patchState(store, { itens: [] });
            patchState(store, { fechando: false });
            patchState(store, { cancelando: null });
            this.carregarMesas();
            this.carregarComandas();
            this.carregarAbertas();
          },
        carregarAbertas(): void {
            pdvApi.listarComandas({ status: 'aberta', page: 1, porPagina: 50 }).subscribe({
              next: (p) => patchState(store, { comandasAbertas: p.items }),
              error: () => {},
            });
          },
        recarregarComanda(): void {
            const id = store.comanda()?.id;
            if (id) {
              pdvApi
                .buscarComanda(id)
                .subscribe({ next: (c) => patchState(store, { comanda: c }), error: () => {} });
              pdvApi.itensComanda(id).subscribe({ next: (i) => patchState(store, { itens: i }), error: () => {} });
              pdvApi.itensVenda().subscribe({ next: (i) => patchState(store, { itensVenda: i }), error: () => {} });
            }
          },
        // -------------------------------------------------------------------- itens
        adicionarProduto(i: ItemVendaView): void {
            const com = store.comanda();
            if (!com || com.status !== 'aberta') return;
            patchState(store, { salvando: true });
            pdvApi.adicionarItem(com.id, i.id, 1).subscribe({
              next: () => {
                patchState(store, { salvando: false });
                this.recarregarComanda();
              },
              error: (e) => {
                patchState(store, { salvando: false });
                notify.erro(e?.error?.erro?.mensagem ?? 'Falha ao lançar item.');
              },
            });
          },
        entregarItem(iditem: number): void {
            const com = store.comanda();
            if (!com) return;
            pdvApi.entregarItem(com.id, iditem).subscribe({
              next: () => this.recarregarComanda(),
              error: (e) => notify.erro(e?.error?.erro?.mensagem ?? 'Falha ao marcar entregue.'),
            });
          },
        iniciarCancelamento(tipo: 'item' | 'comanda', iditem?: number): void {
            patchState(store, { cancelando: tipo });
            patchState(store, { cancelandoItem: iditem ?? null });
            patchState(store, { fechando: false });
            store.cancelForm.reset({ motivo: '' });
          },
        confirmarCancelamento(): void {
            const com = store.comanda();
            const tipo = store.cancelando();
            const motivo = store.cancelForm.getRawValue().motivo.trim();
            if (!com || !tipo || !motivo) return;
            patchState(store, { salvando: true });
            const ok = (msg: string) => {
              patchState(store, { salvando: false });
              patchState(store, { cancelando: null });
              notify.ok(msg);
            };
            const erro = (e: { error?: { erro?: { mensagem?: string } } }) => {
              patchState(store, { salvando: false });
              notify.erro(
                e?.error?.erro?.mensagem ?? `Falha ao cancelar ${tipo === 'item' ? 'item' : 'comanda'}.`,
              );
            };
            if (tipo === 'item') {
              pdvApi.cancelarItem(com.id, store.cancelandoItem()!, motivo).subscribe({
                next: () => {
                  ok('Item cancelado — estoque devolvido.');
                  this.recarregarComanda();
                },
                error: erro,
              });
            } else {
              pdvApi.cancelarComanda(com.id, motivo).subscribe({
                next: () => {
                  ok('Comanda cancelada — itens devolvidos ao estoque.');
                  this.fecharDetalhe();
                },
                error: erro,
              });
            }
          },
        // -------------------------------------------------------------- fechamento
        setModo(m: 'pagar' | 'faturar'): void {
            patchState(store, { modo: m });
          },
        fecharValido(): boolean {
            const v = store.fecharForm.getRawValue();
            if (store.modo() === 'faturar') return true;
            return v.idconta_financeira !== null && v.idforma_pagamento !== null;
          },
        fecharComanda(): void {
            const com = store.comanda();
            if (!com) return;
            const v = store.fecharForm.getRawValue();
            patchState(store, { salvando: true });
            pdvApi
              .fecharComanda(com.id, {
                modo: store.modo(),
                desconto: v.desconto,
                idconta_financeira: v.idconta_financeira,
                idforma_pagamento: v.idforma_pagamento,
              })
              .subscribe({
                next: (c) => {
                  patchState(store, { salvando: false });
                  notify.ok(
                    store.modo() === 'pagar'
                      ? `Comanda Nº${c.id} fechada — ${fmt(c.total)} recebidos.`
                      : `Comanda Nº${c.id} faturada ao quarto — ${fmt(c.total)}.`,
                  );
                  this.fecharDetalhe();
                },
                error: (e) => {
                  patchState(store, { salvando: false });
                  notify.erro(e?.error?.erro?.mensagem ?? 'Falha ao fechar comanda.');
                },
              });
          },
        // ----------------------------------------------------------------- garçons
        salvarGarcom(): void {
            const v = store.garcomForm.getRawValue();
            if (v.idfuncionario === null || v.percentual === null) return;
            pdvApi.salvarGarcom(v.idfuncionario, v.percentual, true).subscribe({
              next: () => {
                notify.ok('Garçom configurado.');
                store.garcomForm.reset({ idfuncionario: null, percentual: null });
                this.carregarGarcons();
              },
              error: (e) => notify.erro(e?.error?.erro?.mensagem ?? 'Falha ao salvar garçom.'),
            });
          },
        toggleMesa(m: MesaView): void {
            pdvApi.statusMesa(m.id, !m.ativo).subscribe({
              next: () => {
                notify.ok(`Mesa ${m.numero} ${m.ativo ? 'desativada' : 'reativada'}.`);
                this.carregarMesas();
              },
              error: (e) => notify.erro(e?.error?.erro?.mensagem ?? 'Falha ao atualizar mesa.'),
            });
          },
        toggleGarcom(g: GarcomView): void {
            pdvApi.salvarGarcom(g.idfuncionario, num(g.percentual), !g.ativo).subscribe({
              next: () => {
                notify.ok(`${g.funcionario_nome} ${g.ativo ? 'desativado' : 'reativado'}.`);
                this.carregarGarcons();
              },
              error: (e) => notify.erro(e?.error?.erro?.mensagem ?? 'Falha ao atualizar garçom.'),
            });
          },
        // ---------------------------------------------------------------- comissões
        iniciarPagamento(id: number): void {
            patchState(store, { pagando: id });
          },
        pagarComissao(id: number): void {
            const v = store.pagarForm.getRawValue();
            if (v.idconta_financeira === null) return;
            patchState(store, { salvando: true });
            pdvApi.pagarComissao(id, v.idconta_financeira, v.idforma_pagamento).subscribe({
              next: () => {
                patchState(store, { salvando: false });
                notify.ok('Comissão paga — lançamento gerado no financeiro.');
                patchState(store, { pagando: null });
                store.pagarForm.reset({ idconta_financeira: null, idforma_pagamento: null });
                this.carregarComissoes();
              },
              error: (e) => {
                patchState(store, { salvando: false });
                notify.erro(e?.error?.erro?.mensagem ?? 'Falha ao pagar comissão.');
              },
            });
          },
      };
    },
  ),
  withHooks({
    onInit(store,
        notify = inject(NotifyService),
        pdvApi = inject(PdvApi),
        rt = inject(RealtimeService)) {
      
      store.colunasGarcons = [
    { headerName: 'Garçom', field: 'funcionario_nome', flex: 1.6, minWidth: 170 },
    {
      headerName: 'Comissão',
      field: 'percentual',
      width: 110,
      type: 'rightAligned',
      valueFormatter: (p: ValueFormatterParams) => `${p.data?.percentual ?? 0}%`,
    },
    {
      headerName: 'Status',
      field: 'ativo',
      width: 105,
      cellRenderer: StatusChipCell,
      cellRendererParams: {
        rotulo: (g: GarcomView) => (g.ativo ? 'Ativo' : 'Inativo'),
        tom: (g: GarcomView) => (g.ativo ? 'ok' : 'neutro'),
        onClick: (g: GarcomView) => store.toggleGarcom(g),
      },
    },
  ];
      store.colunasComissoes = [
    { headerName: 'Garçom', field: 'garcom_nome', flex: 1.3, minWidth: 150 },
    { headerName: 'Comanda', field: 'comanda_descricao', flex: 1.4, minWidth: 170 },
    {
      headerName: '%',
      field: 'percentual',
      width: 80,
      type: 'rightAligned',
      valueFormatter: (p: ValueFormatterParams) => `${p.data?.percentual ?? 0}%`,
    },
    {
      headerName: 'Base',
      field: 'base',
      width: 110,
      type: 'rightAligned',
      valueFormatter: (p: ValueFormatterParams) => fmt(p.data?.base),
    },
    {
      headerName: 'Valor',
      field: 'valor',
      width: 110,
      type: 'rightAligned',
      valueFormatter: (p: ValueFormatterParams) => fmt(p.data?.valor),
    },
    {
      headerName: 'Status',
      field: 'status',
      width: 105,
      cellRenderer: StatusChipCell,
      cellRendererParams: {
        rotulo: (c: ComissaoView) => c.status,
        tom: (c: ComissaoView) => (c.status === 'paga' ? 'ok' : 'aviso'),
      },
    },
    {
      headerName: 'Ação',
      width: 90,
      sortable: false,
      filter: false,
      resizable: false,
      cellRenderer: AcoesCell,
      cellRendererParams: {
        acoes: (c: ComissaoView): AcaoDef<ComissaoView>[] =>
          c.status === 'pendente'
            ? [
                {
                  icone: 'payments',
                  titulo: 'Pagar comissão',
                  classe: 'ok',
                  onClick: (x) => store.iniciarPagamento(x.id),
                },
              ]
            : [],
      },
    },
  ];
      effect(() => {
            if (store.fechando() || store.cancelando()) {
              store.refs()!.modalVoltar()?.nativeElement.focus();
            }
          });
          // deltas das triggers PDV → recarrega a aba ativa (mesas/comandas/comissões)
          let ultimo = -1;
          effect(() => {
            const v = rt.mudanca(
              'pdv_mesa',
              'pdv_comanda',
              'pdv_comanda_item',
              'pdv_garcom',
              'pdv_comissao',
            );
            if (ultimo < 0) {
              ultimo = v;
              return;
            }
            if (v !== ultimo) {
      const pdvApi = inject(PdvApi);
              ultimo = v;
              const a = store.aba();
              if (a === 'mesas') store.carregarMesas();
              else if (a === 'garcons') store.carregarComissoes();
              else store.carregarComandas();
            }
          });
      // Boot consolidado — 9 leituras em 1 request. Refreshes pós-ação
          // continuam nas chamadas direcionadas (carregarComandas & cia).
          pdvApi
            .painelPdv({
              status: store.filtroStatus.value,
              page: 1,
              porPagina: store.POR_PAGINA,
            })
            .subscribe({
              next: (p) => {
                patchState(store, { mesas: p.mesas });
                patchState(store, { comandas: p.comandas.items });
                patchState(store, { comandasTotal: p.comandas.total });
                patchState(store, { comandasAbertas: p.comandas_abertas });
                patchState(store, { garcons: p.garcons });
                patchState(store, { itensVenda: p.itens_venda });
                patchState(store, { contas: p.contas.filter((x) => x.ativo) });
                patchState(store, { formas: p.formas.filter((x) => x.ativo) });
                patchState(store, { funcionarios: p.funcionarios });
                patchState(store, { reservasEstadia: p.reservas_estadia.filter((r) => r.idquarto !== null) });
              },
              error: () => notify.erro('Falha ao carregar o PDV.'),
            });
          store.filtroStatus.valueChanges.subscribe(() => {
            patchState(store, { comandasPage: 1 });
            store.carregarComandas();
          });
    },
  }),
);
export type PdvStore = InstanceType<typeof PdvStore>;
