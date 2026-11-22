// Lógica e estado de compras — separada da camada de UI (compras.component.ts).
// O componente herda os membros; templates e comportamento não mudam.
import { computed, effect, inject, signal } from '@angular/core';
import { FormControl, FormGroup, Validators } from '@angular/forms';
import { firstValueFrom } from 'rxjs';
import { Fornecedor, FornecedorInput, PedidoCompraView, PedidoItemView, RecebimentoItem } from '@core/models/compras.models';
import { ItemEstoque } from '@core/models/estoque.models';
import { msgErroCnpj } from '@core/models/geo.models';
import { ComprasApi } from '@core/api/compras.api';
import { EstoqueApi } from '@core/api/estoque.api';
import { GeoApi } from '@core/api/geo.api';
import { ConfirmService } from '../../core/services/confirm.service';
import { NotifyService } from '../../core/services/notify.service';
import { RealtimeService } from '../../core/services/realtime.service';
import { TourService } from '../../core/services/tour.service';

const STATUS_LABEL: Record<string, string> = {
  pendente: 'Pendente',
  parcial: 'Parcial',
  recebido: 'Recebido',
  cancelado: 'Cancelado',
};

const STATUS_ICON: Record<string, string> = {
  pendente: 'schedule',
  parcial: 'hourglass_top',
  recebido: 'check_circle',
  cancelado: 'cancel',
};

interface LinhaPedido {
  readonly uid: number;
  iditem: number | null;
  quantidade: number;
  valor_unit: number | null;
}

/** "1123851939" -> "(11) 2385-1939" */
function formatarFoneCnpj(t: string): string {
  const d = t.replace(/\D/g, '');
  if (d.length === 11) return `(${d.slice(0, 2)}) ${d.slice(2, 7)}-${d.slice(7)}`;
  if (d.length === 10) return `(${d.slice(0, 2)}) ${d.slice(2, 6)}-${d.slice(6)}`;
  return d;
}
import { patchState, signalStore, withComputed, withHooks, withMethods, withProps, withState } from '@ngrx/signals';

interface ComprasState {
  aba: 'pedidos' | 'fornecedores';
  pedidos: PedidoCompraView[];
  fornecedores: Fornecedor[];
  itens: ItemEstoque[];
  detalhe: PedidoCompraView | null;
  detalheItens: PedidoItemView[];
  novo: boolean;
  abrindoNovo: boolean;
  criando: boolean;
  salvandoForn: boolean;
  salvandoReceb: boolean;
  recebendo: boolean;
  fornSel: number | null;
  geraPag: boolean;
  recebMap: Record<number, number>;
  filtro: string;
  pagina: number;
  total: number;
  carregando: boolean;
  busca: string;
  buscaForn: string;
  contagens: Record<string, number>;
  criandoFornRapido: boolean;
  rapidoNome: string;
  rapidoCnpj: string;
  rapidoLead: number;
  linhas: LinhaPedido[];
  cnpjFornBuscando: boolean;
  cnpjFornMsg: string | null;
}

export const ComprasStore = signalStore(
  withState<ComprasState>({
    aba: 'pedidos',
    pedidos: [],
    fornecedores: [],
    itens: [],
    detalhe: null,
    detalheItens: [],
    novo: false,
    abrindoNovo: false,
    criando: false,
    salvandoForn: false,
    salvandoReceb: false,
    recebendo: false,
    fornSel: null,
    geraPag: true,
    recebMap: {},
    filtro: '',
    pagina: 1,
    total: 0,
    carregando: false,
    busca: '',
    buscaForn: '',
    contagens: {},
    criandoFornRapido: false,
    rapidoNome: '',
    rapidoCnpj: '',
    rapidoLead: 3,
    linhas: [],
    cnpjFornBuscando: false,
    cnpjFornMsg: null,
  }),
  withProps(() => ({
    TABS: [
    { v: '', rotulo: 'Todos' },
    { v: 'pendente', rotulo: 'Pendente' },
    { v: 'parcial', rotulo: 'Parcial' },
    { v: 'recebido', rotulo: 'Recebido' },
    { v: 'cancelado', rotulo: 'Cancelado' },
  ],
    fornForm: new FormGroup({
    id: new FormControl<number | null>(null),
    nome: new FormControl('', { nonNullable: true, validators: [Validators.required] }),
    cnpj: new FormControl('', { nonNullable: true }),
    contato: new FormControl('', { nonNullable: true }),
    telefone: new FormControl('', { nonNullable: true }),
    lead_time_dias: new FormControl(0, { nonNullable: true }),
  }),
    pedForm: new FormGroup({
    idfornecedor: new FormControl<number | null>(null, { validators: [Validators.required] }),
    gerar_pagamento: new FormControl(true, { nonNullable: true }),
    vencimento: new FormControl('', { nonNullable: true }),
    observacao: new FormControl('', { nonNullable: true }),
  }),
  })),
  withComputed((store) => ({
    fornecedoresAtivos: computed(() => store.fornecedores().filter((f) => f.ativo)),
  })),
  withComputed((store) => ({
    fornecedorSelecionado: computed(() => {
    const id = store.fornSel();
    return id ? (store.fornecedores().find((f) => f.id === id) ?? null) : null;
  }),
  })),
  withComputed((store) => ({
    fornecedoresFiltrados: computed(() => {
    const b = store.buscaForn().trim().toLowerCase();
    if (!b) return store.fornecedores();
    return store.fornecedores().filter(
      (f) =>
        f.nome.toLowerCase().includes(b) ||
        (f.cnpj ?? '').toLowerCase().includes(b) ||
        (f.contato ?? '').toLowerCase().includes(b),
    );
  }),
  })),
  withComputed((store) => ({
    totalPaginas: computed(() => Math.max(1, Math.ceil(store.total() / 15))),
  })),
  withComputed((store) => ({
    totalReceb: computed(() => Object.values(store.recebMap()).reduce((s, v) => s + v, 0)),
  })),
  withComputed((store) => ({
    pedidosFiltrados: computed(() => {
    const b = store.busca().trim().toLowerCase();
    if (!b) return store.pedidos();
    return store.pedidos().filter(
      (p) => String(p.id).includes(b) || p.fornecedor.toLowerCase().includes(b),
    );
  }),
  })),
  withComputed((store) => ({
    itensValidosCount: computed(
    () => store.linhas().filter((l) => l.iditem !== null && l.quantidade > 0).length,
  ),
  })),
  withComputed((store) => ({
    totalPrevisto: computed(() =>
    store.linhas().reduce((s, l) => s + l.quantidade * (l.valor_unit ?? 0), 0),
  ),
  })),
  withComputed((store) => ({
    podeCriar: computed(() => store.fornSel() !== null && store.itensValidosCount() > 0),
  })),
  withComputed((store) => ({
    totalGeral: computed(() => store.contagens()[''] ?? store.total()),
  })),
  withComputed((store) => ({
    legendaPedidos: computed(() => {
    const n = store.totalGeral();
    return `${n} pedido${n === 1 ? '' : 's'} cadastrado${n === 1 ? '' : 's'}`;
  }),
  })),
  withMethods(
    (store,
      comprasApi = inject(ComprasApi),
      estoqueApi = inject(EstoqueApi),
      geo = inject(GeoApi),
      nt = inject(NotifyService),
      tour = inject(TourService),
      rt = inject(RealtimeService),
      confirm = inject(ConfirmService),
    ) => {
      let uidSeq = 0;
      let ultimoCnpjForn = '';
      let ultimoCnpjRapido = '';
      let cnpjFornReq = 0;

      return {
        definirAba(v: 'pedidos' | 'fornecedores'): void {
                patchState(store, { aba: v });
              },
        definirBusca(v: string): void {
                patchState(store, { busca: v });
              },
        definirPagina(v: number): void {
                patchState(store, { pagina: v });
              },
        definirBuscaForn(v: string): void {
                patchState(store, { buscaForn: v });
              },
        definirNovo(v: boolean): void {
                patchState(store, { novo: v });
              },
        alternarCriandoFornRapido(): void {
                patchState(store, { criandoFornRapido: !store.criandoFornRapido() });
              },
        definirRapidoNome(v: string): void {
                patchState(store, { rapidoNome: v });
              },
        definirRapidoLead(v: number): void {
                patchState(store, { rapidoLead: v });
              },
        definirGeraPag(v: boolean): void {
                patchState(store, { geraPag: v });
              },
        definirRecebendo(v: boolean): void {
                patchState(store, { recebendo: v });
              },

        fecharModais(): void {
            if (store.novo()) patchState(store, { novo: false });
            else if (store.detalhe()) this.fechar();
          },
        alternarAba(): void {
            patchState(store, { aba: store.aba() === 'fornecedores' ? 'pedidos' : 'fornecedores' });
          },
        irParaStatus(st: string): void {
            patchState(store, { aba: 'pedidos' });
            this.setFiltro(store.filtro() === st ? '' : st);
          },
        rotulo(s: string): string {
            return STATUS_LABEL[s] ?? s;
          },
        statusIcon(s: string): string {
            return STATUS_ICON[s] ?? 'help';
          },
        inp(e: Event): string {
            return (e.target as HTMLInputElement).value;
          },
        chk(e: Event): boolean {
            return (e.target as HTMLInputElement).checked;
          },
        pos(v: string | number | null | undefined): boolean {
            return Number(v) > 0;
          },
        numVal(v: string | number | null | undefined): number {
            return Number(v) || 0;
          },
        pendente(i: PedidoItemView): number {
            return Math.max(0, i.quantidade - i.quantidade_recebida);
          },
        pctPedido(p: PedidoCompraView): number {
            if (p.status === 'recebido') return 100;
            if (!p.total_itens) return 0;
            return Math.min(100, Math.round((p.recebido_itens / p.total_itens) * 100));
          },
        itemPorId(id: number | null): ItemEstoque | undefined {
            return id ? store.itens().find((x) => x.id === id) : undefined;
          },
        dataPrevistaEstimada(leadDias: number): string {
            const ms = Date.now() + Math.max(0, leadDias) * 86_400_000;
            return new Intl.DateTimeFormat('pt-BR').format(ms);
          },
        moeda(v: number | string | null | undefined): string {
            return Number(v ?? 0).toLocaleString('pt-BR', {
              minimumFractionDigits: 2,
              maximumFractionDigits: 2,
            });
          },
        num(e: Event): number {
            return Number((e.target as HTMLInputElement).value) || 0;
          },
        sincronizarFornecedor(): void {
            const val = store.pedForm.controls.idfornecedor.value;
            patchState(store, { fornSel: typeof val === 'number' ? val : null });
          },
        adicionarLinha(): void {
            patchState(store, { linhas: ((v) => [
              ...v,
              { uid: ++uidSeq, iditem: null, quantidade: 1, valor_unit: null },
            ])(store.linhas()) });
          },
        removerLinha(uid: number): void {
            patchState(store, { linhas: ((v) => (v.length > 1 ? v.filter((x) => x.uid !== uid) : v))(store.linhas()) });
          },
        selecionarItemLinha(uid: number, e: Event): void {
            const raw = (e.target as HTMLSelectElement).value;
            const iditem = raw === '' ? null : Number(raw);
            const est = this.itemPorId(iditem);
            const custoPadrao = est && Number(est.valor_unitario) > 0 ? Number(est.valor_unitario) : null;
            patchState(store, { linhas: ((lista) =>
              lista.map((ln) =>
                ln.uid === uid ? { ...ln, iditem, valor_unit: ln.valor_unit ?? custoPadrao } : ln,
              ))(store.linhas()) });
          },
        atualizarQtdLinha(uid: number, e: Event): void {
            const quantidade = Math.max(1, this.num(e));
            patchState(store, { linhas: ((lista) => lista.map((ln) => (ln.uid === uid ? { ...ln, quantidade } : ln)))(store.linhas()) });
          },
        atualizarValorLinha(uid: number, e: Event): void {
            const raw = (e.target as HTMLInputElement).value;
            const valor_unit = raw === '' ? null : Math.max(0, Number(raw));
            patchState(store, { linhas: ((lista) => lista.map((ln) => (ln.uid === uid ? { ...ln, valor_unit } : ln)))(store.linhas()) });
          },
        setFiltro(s: string): void {
            patchState(store, { filtro: s });
            patchState(store, { pagina: 1 });
            void this.carregar();
          },
        async carregar(): Promise<void> {
            patchState(store, { carregando: true });
            try {
              const r = await firstValueFrom(
                comprasApi.listarPedidos({
                  status: store.filtro() || undefined,
                  pagina: store.pagina(),
                }),
              );
              patchState(store, { pedidos: r.items });
              patchState(store, { total: r.total });
              void this.carregarContagens();
            } catch (e) {
              nt.erro(e);
            } finally {
              patchState(store, { carregando: false });
            }
          },
        async carregarContagens(): Promise<void> {
            try {
              const sts = ['pendente', 'parcial', 'recebido', 'cancelado'];
              const rs = await Promise.all(
                sts.map((s) => firstValueFrom(comprasApi.listarPedidos({ status: s, pagina: 1 }))),
              );
              const m: Record<string, number> = { '': 0 };
              rs.forEach((r, i) => {
                m[sts[i]] = r.total;
                m[''] += r.total;
              });
              patchState(store, { contagens: m });
            } catch {
              /* contagem é auxiliar */
            }
          },
        async carregarFornecedores(): Promise<void> {
            try {
              patchState(store, { fornecedores: await firstValueFrom(comprasApi.listarFornecedores(false)) });
            } catch (e) {
              nt.erro(e);
            }
          },
        async novoPedido(): Promise<void> {
            patchState(store, { linhas: [{ uid: ++uidSeq, iditem: null, quantidade: 1, valor_unit: null }] });
            patchState(store, { geraPag: true });
            patchState(store, { criandoFornRapido: false });
            const primeiroAtivo = store.fornecedoresAtivos()[0]?.id ?? null;
            patchState(store, { fornSel: primeiroAtivo });
            store.pedForm.reset({
              idfornecedor: primeiroAtivo,
              gerar_pagamento: true,
              vencimento: '',
              observacao: '',
            });
            patchState(store, { novo: true });
            patchState(store, { abrindoNovo: true });
            try {
              const [it] = await Promise.all([
                store.itens().length
                  ? Promise.resolve({ items: store.itens(), total: store.itens().length })
                  : firstValueFrom(estoqueApi.listarItens(1, 500, true)),
                store.fornecedores().length ? Promise.resolve() : this.carregarFornecedores(),
              ]);
              patchState(store, { itens: it.items });
              if (store.fornSel() === null && store.fornecedoresAtivos().length) {
                const id = store.fornecedoresAtivos()[0].id;
                patchState(store, { fornSel: id });
                store.pedForm.controls.idfornecedor.setValue(id);
              }
            } catch (e) {
              nt.erro(e);
            } finally {
              patchState(store, { abrindoNovo: false });
            }
          },
        async criarFornecedorRapido(): Promise<void> {
            const nome = store.rapidoNome().trim();
            if (!nome) return;
            patchState(store, { salvandoForn: true });
            try {
              const f = await firstValueFrom(
                comprasApi.salvarFornecedor({
                  nome,
                  cnpj: store.rapidoCnpj().trim() || undefined,
                  lead_time_dias: Math.max(0, store.rapidoLead()),
                }),
              );
              await this.carregarFornecedores();
              patchState(store, { fornSel: f.id });
              store.pedForm.controls.idfornecedor.setValue(f.id);
              patchState(store, { criandoFornRapido: false });
              patchState(store, { rapidoNome: '' });
              patchState(store, { rapidoCnpj: '' });
              nt.ok(`Fornecedor "${f.nome}" cadastrado e selecionado.`);
            } catch (e) {
              nt.erro(e);
            } finally {
              patchState(store, { salvandoForn: false });
            }
          },
        async salvarFornecedor(): Promise<void> {
            const v = store.fornForm.getRawValue();
            const b: FornecedorInput = {
              nome: v.nome.trim(),
              cnpj: v.cnpj.trim() || undefined,
              contato: v.contato.trim() || undefined,
              telefone: v.telefone.trim() || undefined,
              lead_time_dias: v.lead_time_dias,
            };
            patchState(store, { salvandoForn: true });
            try {
              await firstValueFrom(comprasApi.salvarFornecedor(b));
              nt.ok(v.id ? 'Fornecedor atualizado.' : 'Fornecedor cadastrado.');
              store.fornForm.reset({ lead_time_dias: 0 });
              await this.carregarFornecedores();
            } catch (e) {
              nt.erro(e);
            } finally {
              patchState(store, { salvandoForn: false });
            }
          },
        /** Mesma máscara/consulta do form completo — para o campo rápido (signal). */
        mascaraCnpjRapido(e: Event): void {
            const el = e.target as HTMLInputElement;
            const d = el.value.replace(/\D/g, '').slice(0, 14);
            const v = d
              .replace(/(\d{2})(\d)/, '$1.$2')
              .replace(/(\d{3})(\d)/, '$1.$2')
              .replace(/(\d{3})(\d)/, '$1/$2')
              .replace(/(\d{4})(\d{1,2})$/, '$1-$2');
            patchState(store, { rapidoCnpj: v });
            if (d.length === 14) this.buscarCnpjRapido(d);
            else ultimoCnpjRapido = '';
          },
        buscarCnpjRapido(digitos: string): void {
            if (digitos === ultimoCnpjRapido) return;
            ultimoCnpjRapido = digitos;
            const req = ++cnpjFornReq;
            geo.buscarCnpj(digitos).subscribe({
              next: (r) => {
                if (req !== cnpjFornReq || !r?.cnpj) return;
                if (!store.rapidoNome().trim()) patchState(store, { rapidoNome: r.nome_fantasia || r.razao_social || '' });
              },
              error: () => {},
            });
          },
        /** Máscara 00.000.000/0000-00; CNPJ completo consulta a BrasilAPI. */
        mascaraCnpjForn(e: Event): void {
            const el = e.target as HTMLInputElement;
            const d = el.value.replace(/\D/g, '').slice(0, 14);
            const v = d
              .replace(/(\d{2})(\d)/, '$1.$2')
              .replace(/(\d{3})(\d)/, '$1.$2')
              .replace(/(\d{3})(\d)/, '$1/$2')
              .replace(/(\d{4})(\d{1,2})$/, '$1-$2');
            store.fornForm.controls.cnpj.setValue(v, { emitEvent: false });
            if (d.length === 14) this.buscarCnpjForn(d);
            else ultimoCnpjForn = '';
          },
        /** CNPJ completo -> BrasilAPI preenche nome/telefone vazios; falhas ficam manuais. */
        buscarCnpjForn(digitos: string): void {
            if (digitos === ultimoCnpjForn) return;
            ultimoCnpjForn = digitos;
            const req = ++cnpjFornReq;
            patchState(store, { cnpjFornBuscando: true });
            patchState(store, { cnpjFornMsg: null });
            geo.buscarCnpj(digitos).subscribe({
              next: (r) => {
                if (req !== cnpjFornReq) return;
                patchState(store, { cnpjFornBuscando: false });
                if (!r?.cnpj) {
                  patchState(store, { cnpjFornMsg: 'CNPJ não encontrado — preencha manualmente.' });
                  return;
                }
                const f = store.fornForm.controls;
                if (!f.nome.value) f.nome.setValue(r.nome_fantasia || r.razao_social || '');
                const fone = r.ddd_telefone_1 || r.ddd_telefone_2;
                if (!f.telefone.value && fone) f.telefone.setValue(formatarFoneCnpj(fone));
                const socio = r.qsa?.[0]?.nome_socio?.trim();
                if (!f.contato.value && socio)
                  f.contato.setValue(socio.toLowerCase().replace(/(^|\s)\S/g, (c) => c.toUpperCase()));
              },
              error: (e) => {
                if (req === cnpjFornReq) {
                  patchState(store, { cnpjFornBuscando: false });
                  patchState(store, { cnpjFornMsg: msgErroCnpj(e) });
                }
              },
            });
          },
        editarForn(f: Fornecedor): void {
            store.fornForm.setValue({
              id: f.id,
              nome: f.nome,
              cnpj: f.cnpj ?? '',
              contato: f.contato ?? '',
              telefone: f.telefone ?? '',
              lead_time_dias: f.lead_time_dias,
            });
          },
        async toggleForn(f: Fornecedor): Promise<void> {
            try {
              await firstValueFrom(comprasApi.statusFornecedor(f.id, !f.ativo));
              nt.ok(f.ativo ? 'Fornecedor desativado.' : 'Fornecedor reativado.');
              await this.carregarFornecedores();
            } catch (e) {
              nt.erro(e);
            }
          },
        async criarPedido(): Promise<void> {
            const v = store.pedForm.getRawValue();
            const itens = store.linhas().filter((l) => l.iditem !== null && l.quantidade > 0);
            const idforn = store.fornSel() ?? (typeof v.idfornecedor === 'number' ? v.idfornecedor : null);
            if (!itens.length || !idforn) return;
            patchState(store, { criando: true });
            try {
              const r = await firstValueFrom(
                comprasApi.criarPedido({
                  idfornecedor: idforn,
                  itens: itens.map((l) => ({
                    iditem: l.iditem!,
                    quantidade: l.quantidade,
                    valor_unit: l.valor_unit ?? undefined,
                  })),
                  gerar_pagamento: v.gerar_pagamento,
                  vencimento: v.gerar_pagamento && v.vencimento ? v.vencimento : undefined,
                  observacao: v.observacao.trim() || undefined,
                  origem: 'manual',
                }),
              );
              nt.ok(`Pedido Nº ${r.pedido.id} criado — total R$ ${this.moeda(r.pedido.valor_total)}.`);
              patchState(store, { novo: false });
              await this.carregar();
            } catch (e) {
              nt.erro(e);
            } finally {
              patchState(store, { criando: false });
            }
          },
        async abrir(p: PedidoCompraView): Promise<void> {
            try {
              const d = await firstValueFrom(comprasApi.buscarPedido(p.id));
              patchState(store, { detalhe: d.pedido });
              patchState(store, { detalheItens: d.itens });
              patchState(store, { recebendo: false });
              patchState(store, { recebMap: {} });
            } catch (e) {
              nt.erro(e);
            }
          },
        fechar(): void {
            patchState(store, { detalhe: null });
            patchState(store, { detalheItens: [] });
            patchState(store, { recebendo: false });
          },
        iniciarRecebimento(): void {
            this.receberTudo();
            patchState(store, { recebendo: true });
          },
        setReceb(iditem: number, maxPend: number, e: Event): void {
            const v = Math.min(maxPend, Math.max(0, this.num(e)));
            patchState(store, { recebMap: ((m) => ({ ...m, [iditem]: v }))(store.recebMap()) });
          },
        receberTudo(): void {
            const m: Record<number, number> = {};
            for (const i of store.detalheItens()) {
              const pend = this.pendente(i);
              if (pend > 0) m[i.iditem] = pend;
            }
            patchState(store, { recebMap: m });
          },
        async receberTotalDireto(p: PedidoCompraView): Promise<void> {
            this.receberTudo();
            await this.confirmarRecebimento(p, 'Recebimento integral');
          },
        async confirmarRecebimento(p: PedidoCompraView, obs: string): Promise<void> {
            const itens: RecebimentoItem[] = Object.entries(store.recebMap())
              .filter(([, q]) => q > 0)
              .map(([id, q]) => ({ iditem: Number(id), quantidade: q }));
            if (!itens.length) return;
            patchState(store, { salvandoReceb: true });
            try {
              const r = await firstValueFrom(
                comprasApi.receberPedido(p.id, {
                  itens,
                  observacao: obs.trim() || undefined,
                }),
              );
              nt.ok(`Entrada registrada no estoque — pedido ${this.rotulo(r.status).toLowerCase()}.`);
              const d = await firstValueFrom(comprasApi.buscarPedido(p.id));
              patchState(store, { detalhe: d.pedido });
              patchState(store, { detalheItens: d.itens });
              patchState(store, { recebendo: false });
              patchState(store, { recebMap: {} });
              await this.carregar();
            } catch (e) {
              nt.erro(e);
            } finally {
              patchState(store, { salvandoReceb: false });
            }
          },
        async cancelar(p: PedidoCompraView): Promise<void> {
            const ok = await confirm.perguntar(
              `Deseja cancelar o Pedido Nº ${p.id} de ${p.fornecedor}?`,
              {
                titulo: 'Cancelar pedido de compra',
                confirmar: 'Sim, cancelar pedido',
                cancelar: 'Voltar',
                detalhe: p.idlancamento
                  ? `A conta a pagar Nº ${p.idlancamento} vinculada será estornada automaticamente.`
                  : 'Esta ação não poderá ser desfeita.',
              },
            );
            if (!ok) return;
            try {
              const r = await firstValueFrom(comprasApi.cancelarPedido(p.id));
              nt.ok(r.mensagem ?? 'Pedido cancelado.');
              this.fechar();
              await this.carregar();
            } catch (e) {
              nt.erro(e);
            }
          },
        iniciarTour(): void {
            tour.iniciar([
              {
                popover: {
                  title: 'Compras',
                  description:
                    'Pedidos de compra integrados ao <b>estoque</b> e ao ' +
                    '<b>financeiro</b> — o recebimento já dá entrada nos itens e ' +
                    'gera a conta a pagar.',
                },
              },
              {
                element: '#tour-kpis',
                popover: {
                  title: 'Situação dos pedidos',
                  description:
                    'Cartões clicáveis: aguardando entrega, recebidos e atrasados — ' +
                    'clique num deles e a lista já vem filtrada.',
                  side: 'bottom',
                },
              },
              {
                element: '#tour-abas',
                popover: {
                  title: 'Pedidos × fornecedores',
                  description:
                    'Alterne entre a lista de pedidos e o <b>cadastro de ' +
                    'fornecedores</b> (contato, prazo e condições).',
                  side: 'bottom',
                },
              },
              {
                element: '#tour-novo',
                popover: {
                  title: 'Novo pedido',
                  description:
                    'Monte o pedido por itens do estoque. Na chegada, confira item a ' +
                    'item e o sistema faz a <b>entrada automática</b> no estoque.',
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
        rt = inject(RealtimeService)) {
      
      effect(() => {
            rt.delta('compra_pedido');
            rt.delta('fornecedor');
            void store.carregar();
            void store.carregarFornecedores();
          });    },
  }),
);
export type ComprasStore = InstanceType<typeof ComprasStore>;
