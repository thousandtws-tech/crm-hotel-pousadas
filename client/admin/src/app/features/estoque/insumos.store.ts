// Lógica e estado de insumos — separada da camada de UI (insumos.component.ts).
// O componente herda os membros; templates e comportamento não mudam.
import { computed, effect, inject } from '@angular/core';
import { FormControl, FormGroup, Validators } from '@angular/forms';
import { EstoqueApi } from '@core/api/estoque.api';
import { num } from '@core/utils/num.utils';
import { RealtimeService } from '@core/services/realtime.service';
import { NotifyService } from '@core/services/notify.service';
import { TourService } from '@core/services/tour.service';
import { ConversaoUnidade, EstoqueBaixoView, FichaItemView, ItemEstoque, NfeImportRequest, NfePreview } from '@core/models/estoque.models';

const BRL = new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' });
const fmt = (v: string | number | null | undefined) => BRL.format(num(v));

interface LinhaNfe {
  nome: string;
  unidade_compra: string;
  quantidade: string;
  valor_unit: string;
  valor_total: string;
  iditem: FormControl<number | null>; // null = criar insumo novo
  fator: FormControl<number>;
}
import { patchState, signalStore, withComputed, withHooks, withMethods, withProps, withState } from '@ngrx/signals';

interface InsumosState {
  itens: ItemEstoque[];
  alertas: EstoqueBaixoView[];
  selecionado: ItemEstoque | null;
  ficha: FichaItemView[];
  conversoes: ConversaoUnidade[];
  nfeAberto: boolean;
  nfe: NfePreview | null;
  nfeErro: string | null;
  nomeArquivo: string;
  linhas: LinhaNfe[];
  importando: boolean;
}

export const InsumosStore = signalStore(
  withState<InsumosState>({
    itens: [],
    alertas: [],
    selecionado: null,
    ficha: [],
    conversoes: [],
    nfeAberto: false,
    nfe: null,
    nfeErro: null,
    nomeArquivo: '',
    linhas: [],
    importando: false,
  }),
  withProps(() => ({
    fmt: fmt,
    num: num,
    busca: new FormControl('', { nonNullable: true }),
    formFicha: new FormGroup({
    idinsumo: new FormControl<number | null>(null, Validators.required),
    quantidade: new FormControl(1, {
      nonNullable: true,
      validators: [Validators.required, Validators.min(1)],
    }),
  }),
    formConv: new FormGroup({
    unidade_compra: new FormControl('', {
      nonNullable: true,
      validators: [Validators.required],
    }),
    fator: new FormControl(1, {
      nonNullable: true,
      validators: [Validators.required, Validators.min(1)],
    }),
  }),
    formNfe: new FormGroup({
    vencimento: new FormControl('', { nonNullable: true }),
    gerar_pagamento: new FormControl(true, { nonNullable: true }),
  }),
  })),
  withComputed((store) => ({
    itensFiltrados: computed(() => {
    const t = store.busca.value.trim().toLowerCase();
    const base = store.itens();
    return t ? base.filter((i) => i.nome.toLowerCase().includes(t)) : base;
  }),
  })),
  withComputed((store) => ({
    candidatosInsumo: computed(() => {
    const sel = store.selecionado();
    const ja = new Set(store.ficha().map((f) => f.idinsumo));
    return store.itens().filter((i) => i.id !== sel?.id && !ja.has(i.id));
  }),
  })),
  withComputed((store) => ({
    custoFicha: computed(() =>
    store.ficha().reduce((acc, f) => acc + num(f.custo_unit) * f.quantidade, 0),
  ),
  })),
  withMethods(
    (store,
      estoqueApi = inject(EstoqueApi),
      notify = inject(NotifyService),
      tour = inject(TourService),
      rt = inject(RealtimeService),
    ) => {
      return {
        carregar(silencioso = false) {
            estoqueApi.listarItens(1, 500, true).subscribe({
              next: (p) => patchState(store, { itens: p.items }),
              error: () => !silencioso && notify.erro('Falha ao carregar itens.'),
            });
            estoqueApi.alertasEstoque().subscribe({
              next: (a) => patchState(store, { alertas: a }),
              error: () => {},
            });
          },
        selecionar(i: ItemEstoque) {
            patchState(store, { selecionado: i });
            this.carregarDetalhe(i);
          },
        carregarDetalhe(i: ItemEstoque) {
            estoqueApi.listarFicha(i.id).subscribe((f) => patchState(store, { ficha: f }));
            estoqueApi.listarConversoes(i.id).subscribe((c) => patchState(store, { conversoes: c }));
          },
        baixo(i: ItemEstoque) {
            return i.estoque_minimo > 0 && i.quantidade <= i.estoque_minimo;
          },
        // -- ficha -------------------------------------------------------------------
        addFicha() {
            const sel = store.selecionado();
            if (!sel) return;
            const { idinsumo, quantidade } = store.formFicha.getRawValue();
            if (!idinsumo || !quantidade) return;
            estoqueApi.salvarFichaItem(sel.id, { idinsumo, quantidade }).subscribe({
              next: () => {
                notify.ok('Insumo incluído na ficha.');
                store.formFicha.patchValue({ quantidade: 1 });
              },
              error: (e) => notify.erro(e),
            });
          },
        removerFicha(f: FichaItemView) {
            estoqueApi.removerFichaItem(f.id).subscribe({
              next: () => notify.ok('Insumo removido.'),
              error: () => notify.erro('Falha ao remover.'),
            });
          },
        // -- conversoes ----------------------------------------------------------------
        addConv() {
            const sel = store.selecionado();
            if (!sel) return;
            const { unidade_compra, fator } = store.formConv.getRawValue();
            estoqueApi
              .salvarConversao(sel.id, { unidade_compra: unidade_compra.trim(), fator })
              .subscribe({
                next: () => {
                  notify.ok('Conversão salva.');
                  store.formConv.patchValue({ unidade_compra: '', fator: 1 });
                },
                error: (e) => notify.erro(e),
              });
          },
        removerConversao(c: ConversaoUnidade) {
            estoqueApi.removerConversao(c.id).subscribe({
              next: () => notify.ok('Conversão removida.'),
              error: () => notify.erro('Falha ao remover.'),
            });
          },
        // -- NF-e ------------------------------------------------------------------------
        abrirNfe() {
            patchState(store, { nfeAberto: true });
            patchState(store, { nfe: null });
            patchState(store, { nfeErro: null });
            patchState(store, { nomeArquivo: '' });
            patchState(store, { linhas: [] });
          },
        fecharNfe() {
            patchState(store, { nfeAberto: false });
          },
        lerArquivo(ev: Event) {
            const file = (ev.target as HTMLInputElement).files?.[0];
            if (!file) return;
            patchState(store, { nomeArquivo: file.name });
            patchState(store, { nfeErro: null });
            const reader = new FileReader();
            reader.onload = () => {
              estoqueApi.previewNfe(String(reader.result)).subscribe({
                next: (n) => {
                  patchState(store, { nfe: n });
                  patchState(store, { linhas: n.itens.map((it) => ({
                      nome: it.nome,
                      unidade_compra: it.unidade_compra,
                      quantidade: it.quantidade,
                      valor_unit: it.valor_unit,
                      valor_total: it.valor_total,
                      iditem: new FormControl<number | null>(it.iditem_sugerido),
                      fator: new FormControl<number>(it.fator_sugerido ?? 1, {
                        nonNullable: true,
                      }),
                    })), });
                },
                error: (e) => patchState(store, { nfeErro: e?.error?.erro?.mensagem || 'Não consegui ler este XML.' }),
              });
            };
            reader.readAsText(file);
          },
        unidadeDe(l: LinhaNfe) {
            const id = l.iditem.value;
            return store.itens().find((i) => i.id === id)?.unidade ?? 'un';
          },
        confirmarNfe() {
            const n = store.nfe();
            if (!n) return;
            const { vencimento, gerar_pagamento } = store.formNfe.getRawValue();
            const req: NfeImportRequest = {
              chave: n.chave,
              numero: n.numero,
              emitente: n.emitente,
              cnpj: n.cnpj,
              emissao: n.emissao,
              total: n.total,
              vencimento: vencimento || null,
              gerar_pagamento,
              itens: store.linhas().map((l) => ({
                iditem: l.iditem.value,
                nome: l.nome,
                unidade_compra: l.unidade_compra,
                fator: l.fator.value || 1,
                quantidade: l.quantidade,
                valor_total: l.valor_total,
              })),
            };
            patchState(store, { importando: true });
            estoqueApi.importarNfe(req).subscribe({
              next: (r) => {
                patchState(store, { importando: false });
                notify.ok(
                  r.idlancamento
                    ? `NF-e importada — conta a pagar Nº${r.idlancamento} criada.`
                    : 'NF-e importada com sucesso.',
                );
                this.fecharNfe();
              },
              error: (e) => {
                patchState(store, { importando: false });
                patchState(store, { nfeErro: e?.error?.erro?.mensagem || 'Falha na importação.' });
              },
            });
          },
        iniciarTour(): void {
            tour.iniciar([
              {
                popover: {
                  title: 'Insumos & Compras',
                  description:
                    'Fichas técnicas dos itens do estoque: unidades, conversões e ' +
                    'importação direta da <b>nota fiscal eletrônica</b>.',
                },
              },
              {
                element: '#tour-nfe',
                popover: {
                  title: 'Importar NF-e',
                  description:
                    'Suba o XML da nota do fornecedor — o sistema lê os itens, ' +
                    'casa com seus insumos e propõe a <b>entrada no estoque</b> sem ' +
                    'digitação.',
                  side: 'bottom',
                },
              },
              {
                element: '#tour-grid',
                popover: {
                  title: 'Itens e fichas',
                  description:
                    'À esquerda os insumos com estoque e mínimo; à direita as ' +
                    '<b>fichas técnicas</b> — quanto de cada insumo vai em cada ' +
                    'produto (ex.: quanto café rende um café da manhã).',
                  side: 'top',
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
      
      // RealtimeService: deltas de estoque/ficha/conversao recarregam o painel
          effect(() => {
            rt.delta('estoque');
            rt.delta('ficha_tecnica');
            rt.delta('estoque_conversao');
            rt.delta('estoque_nfe');
            store.carregar(true);
            const sel = store.selecionado();
            if (sel) store.carregarDetalhe(sel);
          });
      store.carregar();    },
  }),
);
export type InsumosStore = InstanceType<typeof InsumosStore>;
