// Lógica e estado de acomodacoes — separada da camada de UI (acomodacoes.component.ts).
// O componente herda os membros; templates e comportamento não mudam.
import { inject, computed, effect } from '@angular/core';
import { FormBuilder } from '@angular/forms';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { FormControl, Validators } from '@angular/forms';
import { forkJoin } from 'rxjs';
import { AcomodacoesApi } from '@core/api/acomodacoes.api';
import { EstacionamentoApi } from '@core/api/estacionamento.api';
import { num } from '@core/utils/num.utils';
import { Acomodacao, AcomodacaoInput, Quarto, TarifaOcupacaoInput, TarifaPeriodo, TarifaPeriodoInput, TipoAcomodacao } from '@core/models/catalogo.models';
import { TarifaHistorico } from '@core/models/comercial.models';
import { VagaEstacionamento } from '@core/models/estacionamento.models';
import { NotifyService } from '@core/services/notify.service';
import { ConfirmService } from '@core/services/confirm.service';
import { RealtimeService } from '@core/services/realtime.service';
import { AuthStore } from '@core/services/auth.store';
import { TourService } from '@core/services/tour.service';
import type { ColDef, ValueFormatterParams, ValueGetterParams } from 'ag-grid-community';
import { AcaoDef, AcoesCell, DotTextoCell, fmtDataGrid, StatusChipCell, TextoSubCell } from '@shared/data-grid/grid-cells';

type Modal = 'tipos' | 'quarto' | null;
import { patchState, signalStore, withComputed, withHooks, withMethods, withProps, withState } from '@ngrx/signals';

interface AcomodacoesState {
  items: Acomodacao[];
  tipos: TipoAcomodacao[];
  quartos: Quarto[];
  tarifas: TarifaHistorico[];
  vagasDaAcomodacao: VagaEstacionamento[];
  selecionada: Acomodacao | null;
  carregando: boolean;
  termo: string;
  buscaFoco: boolean;
  apenasAtivas: boolean;
  modal: Modal;
  drawerAberto: boolean;
  editando: Acomodacao | null;
  tentouSalvar: boolean;
  vagasLivres: VagaEstacionamento[];
  comVaga: boolean;
  vagasSel: number[];
  editandoTipo: number | null;
  tarifasTipo: number | null;
  faixas: { hospedes: number; valor: string }[];
  salvandoFaixas: boolean;
  tarifasPeriodo: TarifaPeriodo[];
  salvandoTarifa: boolean;
}

function tipoNomeM(tipos: { id: number; nome: string }[], id: number | null): string { return tipos.find((x) => x.id === id)?.nome ?? "—"; }

export const AcomodacoesStore = signalStore(
  withState<AcomodacoesState>({
    items: [],
    tipos: [],
    quartos: [],
    tarifas: [],
    vagasDaAcomodacao: [],
    selecionada: null,
    carregando: true,
    termo: '',
    buscaFoco: false,
    apenasAtivas: false,
    modal: null,
    drawerAberto: false,
    editando: null,
    tentouSalvar: false,
    vagasLivres: [],
    comVaga: false,
    vagasSel: [],
    editandoTipo: null,
    tarifasTipo: null,
    faixas: [],
    salvandoFaixas: false,
    tarifasPeriodo: [],
    salvandoTarifa: false,
  }),
  withProps(() => {
      const fb = inject(FormBuilder);
    return {
      colunas: undefined as unknown as ColDef<Acomodacao>[] /* lateInit */,
      colunasTarifas: undefined as unknown as ColDef<TarifaPeriodo>[] /* lateInit */,
      busca: new FormControl('', { nonNullable: true }),
      skel: [1, 2, 3, 4, 5],
      num: num,
      novoTipo: new FormControl('', [Validators.required]),
      tipoNomeCtrl: new FormControl('', [Validators.required]),
      quartoNumero: new FormControl('', [Validators.required]),
      tarifaForm: fb.nonNullable.group({
    inicio: ['', Validators.required],
    fim: ['', Validators.required],
    valor: [null as number | null, [Validators.required, Validators.min(0.01)]],
    rotulo: [''],
    prioridade: [0],
  }),
      form: fb.nonNullable.group({
    nome: ['', Validators.required],
    numero: [0, [Validators.required, Validators.min(0)]],
    andar: [0, [Validators.min(0), Validators.max(99)]],
    idtipo_acomodacao: [null as number | null, Validators.required],
    valor: [null as number | null],
    capacidade: [1, [Validators.required, Validators.min(1)]],
    descricao: [''],
    cor: ['#1a6f8a'],
  }),
    };
  }),
  withComputed((store) => ({
    quartosAtivos: computed(() => store.quartos().filter((q) => q.ativo).length),
  })),
  withComputed((store) => ({
    ativas: computed(() => store.items().filter((a) => a.ativo).length),
  })),
  withComputed((store) => ({
    filtradas: computed(() => {
    const q = store.termo();
    return store.items().filter((a) => {
      if (store.apenasAtivas() && !a.ativo) return false;
      if (!q) return true;
      return (
        a.nome.toLowerCase().includes(q) ||
        String(a.numero).includes(q) ||
        tipoNomeM(store.tipos(), a.idtipo_acomodacao).toLowerCase().includes(q)
      );
    });
  }),
  })),
  withMethods(
    (store,
      rt = inject(RealtimeService),
      acomodacoesApi = inject(AcomodacoesApi),
      estacionamentoApi = inject(EstacionamentoApi),
      notify = inject(NotifyService),
      tour = inject(TourService),
      confirm = inject(ConfirmService),
      fb = inject(FormBuilder),
      auth = inject(AuthStore),
    ) => {
      return {
        definirBuscaFoco(v: boolean): void {
                patchState(store, { buscaFoco: v });
              },
        alternarApenasAtivas(): void {
                patchState(store, { apenasAtivas: !store.apenasAtivas() });
              },
        definirSelecionada(v: Acomodacao | null): void {
                patchState(store, { selecionada: v });
              },
        definirComVaga(v: boolean): void {
                patchState(store, { comVaga: v });
              },
        definirVagasSel(v: number[]): void {
                patchState(store, { vagasSel: v });
              },
        definirEditandoTipo(v: number | null): void {
                patchState(store, { editandoTipo: v });
              },

        carregar(): void {
            acomodacoesApi.listarAcomodacoes(1, 200).subscribe({
              next: (p) => {
                patchState(store, { items: p.items });
                patchState(store, { carregando: false });
              },
              error: (e) => {
                patchState(store, { carregando: false });
                notify.erro(e);
              },
            });
          },
        carregarTipos(): void {
            acomodacoesApi.listarTipos().subscribe({
              next: (t) => patchState(store, { tipos: t }),
              error: (e) => notify.erro(e),
            });
          },
        tipoNome(id: number | null): string {
            return store.tipos().find((t) => t.id === id)?.nome ?? '—';
          },
        visualizar(a: Acomodacao): void {
            patchState(store, { selecionada: a });
            acomodacoesApi.listarQuartos(a.id).subscribe({
              next: (q) => patchState(store, { quartos: q }),
              error: () => undefined,
            });
            acomodacoesApi.tarifasAcomodacao(a.id).subscribe({
              next: (t) => patchState(store, { tarifas: t }),
              error: () => undefined,
            });
            acomodacoesApi.tarifasPeriodo(a.id).subscribe({
              next: (t) => patchState(store, { tarifasPeriodo: t }),
              error: () => patchState(store, { tarifasPeriodo: [] }),
            });
            estacionamentoApi.listarVagas().subscribe({
              next: (v) => patchState(store, { vagasDaAcomodacao: v.filter((x) => x.idacomodacao === a.id && x.ativo) }),
              error: () => patchState(store, { vagasDaAcomodacao: [] }),
            });
          },
        onEsc(): void {
            if (tour.ativo()) return;
            if (store.modal()) this.fecharModal();
            else if (store.selecionada()) patchState(store, { selecionada: null });
            else if (store.drawerAberto()) this.fecharDrawer();
          },
        fecharDrawer(): void {
            patchState(store, { drawerAberto: false });
            patchState(store, { editando: null });
            document.body.style.overflow = '';
          },
        fecharModal(): void {
            patchState(store, { modal: null });
            patchState(store, { editandoTipo: null });
          },
        chk(e: Event): boolean {
            return (e.target as HTMLInputElement).checked;
          },
        invalido(ctrl: string): boolean {
            const c = store.form.get(ctrl);
            return !!c && c.invalid && (c.touched || store.tentouSalvar());
          },
        abrirForm(a?: Acomodacao): void {
            patchState(store, { editando: a ?? null });
            patchState(store, { comVaga: false });
            patchState(store, { vagasSel: [] });
            patchState(store, { tentouSalvar: false });
            if (a) {
              store.form.patchValue({
                nome: a.nome,
                numero: a.numero,
                andar: a.andar ?? 0,
                idtipo_acomodacao: a.idtipo_acomodacao,
                valor: a.valor !== null ? Number(a.valor) : null,
                capacidade: a.capacidade,
                descricao: a.descricao ?? '',
                cor: a.cor ?? '#1a6f8a',
              });
            } else {
              store.form.reset({
                nome: '',
                numero: 0,
                andar: 0,
                idtipo_acomodacao: null,
                valor: null,
                capacidade: 1,
                descricao: '',
                cor: '#1a6f8a',
              });
              estacionamentoApi.listarVagas().subscribe({
                next: (v) => patchState(store, { vagasLivres: v.filter((x) => x.ativo && x.idacomodacao === null) }),
                error: () => patchState(store, { vagasLivres: [] }),
              });
            }
            patchState(store, { drawerAberto: true });
            document.body.style.overflow = 'hidden';
            setTimeout(() => document.getElementById('ac-nome')?.focus(), 260);
          },
        salvar(): void {
            if (store.form.invalid) {
              patchState(store, { tentouSalvar: true });
              notify.aviso('Revise os campos destacados.');
              setTimeout(
                () => document.querySelector('.drawer .inval')?.scrollIntoView({ block: 'center' }),
                60,
              );
              return;
            }
            const v = store.form.getRawValue();
            const input: AcomodacaoInput = {
              nome: v.nome,
              numero: v.numero,
              andar: v.andar,
              idtipo_acomodacao: v.idtipo_acomodacao,
              valor: v.valor,
              capacidade: v.capacidade,
              descricao: v.descricao || null,
              cor: v.cor || null,
              version: store.editando()?.version,
            };
            const editando = store.editando();
            const op = editando
              ? acomodacoesApi.atualizarAcomodacao(editando.id, input)
              : acomodacoesApi.criarAcomodacao(input);
            op.subscribe({
              next: (salva) => {
                const vagas = store.vagasSel();
                if (!editando && vagas.length > 0) {
                  forkJoin(vagas.map((id) => estacionamentoApi.vincularVaga(id, salva.id))).subscribe({
                    error: (e) => notify.erro(e),
                  });
                }
                notify.ok(editando ? 'Acomodação atualizada.' : 'Acomodação cadastrada.');
                this.fecharDrawer();
                this.carregar();
              },
              error: (e) => notify.erro(e),
            });
          },
        abrirTipos(): void {
            patchState(store, { modal: 'tipos' });
          },
        criarTipo(): void {
            const nome = store.novoTipo.value?.trim();
            if (!nome) return;
            acomodacoesApi.criarTipo(nome).subscribe({
              next: (salvo) => {
                store.novoTipo.reset();
                patchState(store, { tipos: ((l) => [...l, salvo].sort((a, b) => a.nome.localeCompare(b.nome)))(store.tipos()) });
                notify.ok('Tipo criado.');
              },
              error: (e) => notify.erro(e),
            });
          },
        editarTipo(t: TipoAcomodacao): void {
            patchState(store, { editandoTipo: t.id });
            store.tipoNomeCtrl.setValue(t.nome);
          },
        // -- tarifa por ocupação -----------------------------------------------------
        toggleTarifas(t: TipoAcomodacao): void {
            if (store.tarifasTipo() === t.id) {
              patchState(store, { tarifasTipo: null });
              return;
            }
            patchState(store, { tarifasTipo: t.id });
            acomodacoesApi.tarifasOcupacao(t.id).subscribe({
              next: (lista) => {
                // Semente: faixas 1..3 sempre visíveis (spec), mescladas com o que já existe.
                const base = [1, 2, 3].map((h) => {
                  const ex = lista.find((x) => x.hospedes === h);
                  return { hospedes: h, valor: ex ? String(Number(ex.valor)) : '' };
                });
                const extras = lista
                  .filter((x) => x.hospedes > 3)
                  .map((x) => ({ hospedes: x.hospedes, valor: String(Number(x.valor)) }));
                patchState(store, { faixas: [...base, ...extras] });
              },
              error: (e) => notify.erro(e),
            });
          },
        faixaCampo(i: number, campo: 'hospedes' | 'valor', ev: Event): void {
            const v = (ev.target as HTMLInputElement).value;
            patchState(store, { faixas: ((f) =>
              f.map((x, j) => (j === i ? { ...x, [campo]: campo === 'hospedes' ? Number(v) : v } : x)))(store.faixas()) });
          },
        addFaixa(): void {
            const prox = Math.max(0, ...store.faixas().map((f) => f.hospedes)) + 1;
            patchState(store, { faixas: ((f) => [...f, { hospedes: prox, valor: '' }])(store.faixas()) });
          },
        remFaixa(i: number): void {
            patchState(store, { faixas: ((f) => f.filter((_, j) => j !== i))(store.faixas()) });
          },
        salvarFaixas(t: TipoAcomodacao): void {
            const payload: TarifaOcupacaoInput[] = store.faixas()
              .filter((f) => f.valor !== '' && Number(f.valor) > 0)
              .map((f) => ({ hospedes: f.hospedes, valor: Number(f.valor) }));
            patchState(store, { salvandoFaixas: true });
            acomodacoesApi.salvarTarifasOcupacao(t.id, payload).subscribe({
              next: () => {
                patchState(store, { salvandoFaixas: false });
                notify.ok(`Faixas de ocupação de '${t.nome}' salvas.`);
              },
              error: (e) => {
                patchState(store, { salvandoFaixas: false });
                notify.erro(e);
              },
            });
          },
        salvarTipo(t: TipoAcomodacao): void {
            const nome = store.tipoNomeCtrl.value?.trim();
            if (!nome) return;
            acomodacoesApi.atualizarTipo(t.id, nome, t.version).subscribe({
              next: (salvo) => {
                patchState(store, { editandoTipo: null });
                patchState(store, { tipos: ((l) => l.map((x) => (x.id === salvo.id ? salvo : x)))(store.tipos()) });
                notify.ok('Tipo atualizado.');
              },
              error: (e) => notify.erro(e),
            });
          },
        statusTipo(t: TipoAcomodacao, ativo: boolean): void {
            acomodacoesApi.statusTipo(t.id, ativo).subscribe({
              next: (salvo) => patchState(store, { tipos: ((l) => l.map((x) => (x.id === salvo.id ? salvo : x)))(store.tipos()) }),
              error: (e) => notify.erro(e),
            });
          },
        statusAcomodacao(a: Acomodacao, ativo: boolean): void {
            acomodacoesApi.statusAcomodacao(a.id, ativo).subscribe({
              next: (salva) => {
                notify.ok(ativo ? 'Acomodação ativada.' : 'Acomodação desativada.');
                patchState(store, { items: ((l) => l.map((x) => (x.id === salva.id ? salva : x)))(store.items()) });
              },
              error: (e) => notify.erro(e),
            });
          },
        async excluirAcomodacao(a: Acomodacao): Promise<void> {
            const ok = await confirm.perguntar(
              `Excluir a acomodação ${a.nome}? Quartos físicos, conteúdo do site e mídias serão apagados.`,
              { titulo: 'Excluir acomodação', confirmar: 'Excluir' },
            );
            if (!ok) return;
            acomodacoesApi.excluirAcomodacao(a.id).subscribe({
              next: (r) => {
                notify.ok(r.mensagem);
                if (store.selecionada()?.id === a.id) patchState(store, { selecionada: null });
                this.carregar();
              },
              error: (e) => notify.erro(e),
            });
          },
        async excluirTipo(t: TipoAcomodacao): Promise<void> {
            const ok = await confirm.perguntar(`Excluir o tipo de acomodação "${t.nome}"?`, {
              titulo: 'Excluir tipo',
              confirmar: 'Excluir',
            });
            if (!ok) return;
            acomodacoesApi.excluirTipo(t.id).subscribe({
              next: () => {
                notify.ok('Tipo excluído.');
                this.carregarTipos();
              },
              error: (e) => notify.erro(e),
            });
          },
        async excluirQuarto(q: Quarto): Promise<void> {
            const ok = await confirm.perguntar(`Excluir o quarto ${q.numero}?`, {
              titulo: 'Excluir quarto',
              confirmar: 'Excluir',
            });
            if (!ok) return;
            acomodacoesApi.excluirQuarto(q.id).subscribe({
              next: () => {
                notify.ok('Quarto excluído.');
                const a = store.selecionada();
                if (a) this.visualizar(a);
              },
              error: (e) => notify.erro(e),
            });
          },
        abrirQuarto(): void {
            store.quartoNumero.reset();
            patchState(store, { modal: 'quarto' });
          },
        criarQuarto(): void {
            const a = store.selecionada();
            const numero = store.quartoNumero.value?.trim();
            if (!a || !numero) return;
            acomodacoesApi.criarQuarto(a.id, numero).subscribe({
              next: (salvo) => {
                this.fecharModal();
                patchState(store, { quartos: ((l) => [...l, salvo].sort((x, y) => x.numero.localeCompare(y.numero)))(store.quartos()) });
                notify.ok('Quarto cadastrado.');
              },
              error: (e) => notify.erro(e),
            });
          },
        statusQuarto(q: Quarto, ativo: boolean): void {
            acomodacoesApi.statusQuarto(q.id, ativo).subscribe({
              next: (novo) => {
                patchState(store, { quartos: ((list) => list.map((x) => (x.id === novo.id ? novo : x)))(store.quartos()) });
              },
              error: (e) => notify.erro(e),
            });
          },
        // -- tarifa por período (fds, feriados, alta temporada) ----------------------
        criarTarifaPeriodo(): void {
            const a = store.selecionada();
            if (!a || store.tarifaForm.invalid || store.salvandoTarifa()) return;
            const v = store.tarifaForm.getRawValue();
            if (v.fim < v.inicio) {
              notify.aviso('O fim do período não pode ser antes do início.');
              return;
            }
            const input: TarifaPeriodoInput = {
              inicio: v.inicio,
              fim: v.fim,
              valor: v.valor ?? 0,
              rotulo: v.rotulo.trim() || null,
              prioridade: v.prioridade,
            };
            patchState(store, { salvandoTarifa: true });
            acomodacoesApi.criarTarifaPeriodo(a.id, input).subscribe({
              next: (t) => {
                patchState(store, { salvandoTarifa: false });
                store.tarifaForm.reset({ inicio: '', fim: '', valor: null, rotulo: '', prioridade: 0 });
                patchState(store, { tarifasPeriodo: ((l) =>
                  [...l, t].sort((x, y) => x.inicio.localeCompare(y.inicio) || x.fim.localeCompare(y.fim)))(store.tarifasPeriodo()) });
                notify.ok('Tarifa de período cadastrada.');
              },
              error: (e) => {
                patchState(store, { salvandoTarifa: false });
                notify.erro(e);
              },
            });
          },
        async excluirTarifaPeriodo(t: TarifaPeriodo): Promise<void> {
            const a = store.selecionada();
            if (!a) return;
            const ok = await confirm.perguntar(
              `Excluir a tarifa ${t.rotulo ?? 'de período'} (${t.inicio} → ${t.fim})? Reservas existentes mantêm o valor já fechado.`,
              { titulo: 'Excluir tarifa de período', confirmar: 'Excluir' },
            );
            if (!ok) return;
            acomodacoesApi.removerTarifaPeriodo(a.id, t.id).subscribe({
              next: () => {
                patchState(store, { tarifasPeriodo: ((l) => l.filter((x) => x.id !== t.id))(store.tarifasPeriodo()) });
                notify.ok('Tarifa de período excluída.');
              },
              error: (e) => notify.erro(e),
            });
          },
        /** Tour guiado da tela (driver.js) — abre até o drawer de cadastro. */
        iniciarTour(): void {
            tour.iniciar(
              [
                {
                  popover: {
                    title: 'Bem-vindo à tela de Acomodações!',
                    description:
                      'Este tour rápido mostra cada parte da tela. Avance com <b>Próximo</b> ' +
                      'e feche a qualquer momento no ✕ ou pela tecla Esc.',
                  },
                },
                {
                  element: '#tour-busca',
                  popover: {
                    title: 'Busca rápida',
                    description:
                      'Filtre por <b>nome</b>, <b>número</b> ou <b>tipo</b> — a lista ' +
                      'filtra sozinha enquanto digita.',
                    side: 'bottom',
                  },
                },
                {
                  element: '#tour-ativas',
                  popover: {
                    title: 'Somente ativas',
                    description:
                      'Ligado, a lista mostra apenas acomodações ativas. Desligado, ' +
                      'aparecem todas — inclusive as inativas.',
                    side: 'bottom',
                  },
                },
                {
                  element: '#tour-tipos',
                  popover: {
                    title: 'Tipos de acomodação',
                    description:
                      'Aqui você cria e organiza os <b>tipos</b> (Suíte, Chalé, ' +
                      'Apartamento…) usados no cadastro de cada acomodação.',
                    side: 'bottom',
                  },
                },
                {
                  element: '#tour-nova',
                  popover: {
                    title: 'Nova acomodação',
                    description:
                      'Clique aqui para cadastrar. Um painel abre à direita com o ' +
                      'formulário — vou abrir para você ver!',
                    side: 'bottom',
                    onNextClick: () => {
                      this.abrirForm();
                      setTimeout(() => tour.avancar(), 420);
                    },
                  },
                },
                {
                  element: '.drawer',
                  popover: {
                    title: 'Painel de cadastro',
                    description:
                      'Campos com <b>*</b> são obrigatórios. Você ainda escolhe a ' +
                      '<b>cor do calendário</b> e pode vincular vagas de estacionamento ' +
                      'livres. Conclua em <b>Cadastrar</b> no rodapé.',
                    side: 'left',
                    onNextClick: () => {
                      this.fecharDrawer();
                      setTimeout(() => tour.avancar(), 120);
                    },
                    onPrevClick: () => {
                      this.fecharDrawer();
                      tour.voltar();
                    },
                  },
                },
                {
                  element: '#tour-tabela',
                  popover: {
                    title: 'Lista de acomodações',
                    description:
                      'Cada linha mostra a <b>cor do calendário</b>, nome, tipo, diária ' + 'e capacidade.',
                    side: 'top',
                  },
                },
                {
                  element: 'tr.acm-row .acm-ver',
                  skipMissingElement: true,
                  popover: {
                    title: 'Quartos físicos e tarifas',
                    description:
                      'O <b>olho</b> abre a janela da acomodação: cadastre quartos ' +
                      'reais, ative/desative cada um e veja o histórico de tarifas.',
                    side: 'left',
                  },
                },
                {
                  element: 'tr.acm-row .badge-toggle',
                  skipMissingElement: true,
                  popover: {
                    title: 'Ativar / desativar',
                    description:
                      'Clique no selo para mudar o status — <b>Ativo</b> aparece ' +
                      'destacado, <b>Inativo</b> esmaecido. Acomodações inativas não ' +
                      'aparecem para reserva.',
                    side: 'top',
                  },
                },
                {
                  element: 'tr.acm-row .acm-acoes',
                  skipMissingElement: true,
                  popover: {
                    title: 'Ações da acomodação',
                    description:
                      '<b>Lápis</b> edita os dados · <b>olho</b> abre quartos e ' +
                      'tarifas · <b>lixeira</b> exclui (apaga também quartos e fotos ' +
                      'do site, sempre com confirmação).',
                    side: 'left',
                  },
                },
                {
                  popover: {
                    title: 'Pronto!',
                    description:
                      'Você já conhece a tela de Acomodações. Para rever, clique em ' +
                      '<b>Tutorial</b> no topo a qualquer momento.',
                  },
                },
              ],
              () => {
                if (store.drawerAberto()) this.fecharDrawer();
              },
            );
          },
      };
    },
  ),
  withHooks({
    onInit(store,
        auth = inject(AuthStore),
        rt = inject(RealtimeService)) {
      
      // -- AG Grid -----------------------------------------------------------------
      store.colunas = [
    {
      headerName: 'Acomodação',
      field: 'nome',
      flex: 1.7,
      minWidth: 190,
      cellRenderer: DotTextoCell,
      cellRendererParams: {
        cor: (a: Acomodacao) => a.cor,
        titulo: (a: Acomodacao) => a.nome,
        sub: (a: Acomodacao) => `Nº ${a.numero}` + (a.descricao ? ` · ${a.descricao}` : ''),
      },    },
    {
      headerName: 'Tipo',
      flex: 0.9,
      minWidth: 120,
      valueGetter: (p: ValueGetterParams) => store.tipoNome(p.data?.idtipo_acomodacao ?? null),
    },
    {
      headerName: 'Diária',
      field: 'valor',
      width: 120,
      type: 'rightAligned',
      valueFormatter: (p: ValueFormatterParams) =>
        p.data?.valor !== null && p.data?.valor !== undefined
          ? `R$ ${num(p.data.valor).toLocaleString('pt-BR', { minimumFractionDigits: 2 })}`
          : '—',
    },
    {
      headerName: 'Capacidade',
      field: 'capacidade',
      width: 120,
      valueFormatter: (p: ValueFormatterParams) =>
        `${p.data?.capacidade ?? 0} ${p.data?.capacidade === 1 ? 'pessoa' : 'pessoas'}`,
    },
    {
      headerName: 'Status',
      field: 'ativo',
      width: 110,
      cellRenderer: StatusChipCell,
      cellRendererParams: {
        rotulo: (a: Acomodacao) => (a.ativo ? 'Ativo' : 'Inativo'),
        tom: (a: Acomodacao) => (a.ativo ? 'ok' : 'neutro'),
        onClick: (a: Acomodacao) => {
          if (auth.isAdmin()) store.statusAcomodacao(a, !a.ativo);
        },
      },
    },
    {
      headerName: 'Ações',
      width: 135,
      sortable: false,
      filter: false,
      resizable: false,
      cellRenderer: AcoesCell,
      cellRendererParams: {
        acoes: (a: Acomodacao): AcaoDef<Acomodacao>[] => [
          { icone: 'edit', titulo: 'Editar', onClick: (x) => store.abrirForm(x) },
          {
            icone: 'visibility',
            titulo: 'Quartos físicos e tarifas',
            onClick: (x) => store.visualizar(x),
          },
          ...(auth.isAdmin()
            ? [
                {
                  icone: 'delete',
                  titulo: 'Excluir',
                  classe: 'perigo',
                  onClick: (x: Acomodacao) => void store.excluirAcomodacao(x),
                },
              ]
            : []),
        ],
      },
    },
  ];
      store.colunasTarifas = [
    {
      headerName: 'Período',
      flex: 1.4,
      minWidth: 190,
      cellRenderer: TextoSubCell,
      cellRendererParams: {
        titulo: (t: TarifaPeriodo) =>
          `${fmtDataGrid(t.inicio)} → ${fmtDataGrid(t.fim)}`,
        sub: (t: TarifaPeriodo) =>
          t.prioridade > 0 ? `prioridade ${t.prioridade} no desempate` : '',
      },
    },
    {
      headerName: 'Diária',
      field: 'valor',
      width: 120,
      type: 'rightAligned',
      valueFormatter: (p: ValueFormatterParams) =>
        `R$ ${num(p.data?.valor).toLocaleString('pt-BR', { minimumFractionDigits: 2 })}`,
    },
    {
      headerName: 'Rótulo',
      field: 'rotulo',
      flex: 1,
      minWidth: 120,
      valueFormatter: (p: ValueFormatterParams) => p.data?.rotulo ?? '—',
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
              acoes: (): AcaoDef<TarifaPeriodo>[] => [
                {
                  icone: 'delete',
                  titulo: 'Excluir tarifa de período',
                  classe: 'perigo',
                  onClick: (t: TarifaPeriodo) => void store.excluirTarifaPeriodo(t),
                },
              ],
            },
          } satisfies ColDef<TarifaPeriodo>,
        ]
      : []),
  ];
      let ultimo = -1;
          effect(() => {
            const v = rt.mudanca('acomodacao', 'quarto', 'tipo_acomodacao', 'estacionamento');
            if (ultimo < 0) {
              ultimo = v;
              return;
            }
            if (v !== ultimo) {
              ultimo = v;
              store.carregar();
              store.carregarTipos();
            }
          });
          store.busca.valueChanges
            .pipe(takeUntilDestroyed())
            .subscribe((v) => patchState(store, { termo: v.trim().toLowerCase() }));
      store.carregar();
          store.carregarTipos();
    },
  }),
);
export type AcomodacoesStore = InstanceType<typeof AcomodacoesStore>;
