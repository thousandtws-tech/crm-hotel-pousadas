// Lógica e estado de clientes — separada da camada de UI (clientes.component.ts).
// O componente herda os membros; templates e comportamento não mudam.
import { inject, computed, effect, DestroyRef, Signal } from '@angular/core';
import { FormBuilder } from '@angular/forms';
import { takeUntilDestroyed, toSignal } from '@angular/core/rxjs-interop';
import { Validators } from '@angular/forms';
import { Observable } from 'rxjs';
import { debounceTime, distinctUntilChanged } from 'rxjs';
import { PageEvent } from '@angular/material/paginator';
import { ClientesApi } from '@core/api/clientes.api';
import { GeoApi } from '@core/api/geo.api';
import { Cliente, ClienteInput } from '@core/models/clientes.models';
import { NACIONALIDADES, PaisGeo } from '@core/models/geo.models';
import { ConfirmService } from '@core/services/confirm.service';
import { ExportacaoService, RelatorioCfg } from '@core/services/exportacao.service';
import { NotifyService } from '@core/services/notify.service';
import { RealtimeService } from '@core/services/realtime.service';
import { TourService } from '@core/services/tour.service';
import type { ColDef, ValueFormatterParams } from 'ag-grid-community';
import { AcaoDef, AcoesCell, AvatarNomeCell, StatusChipCell, TagOuTextoCell } from '@shared/data-grid/grid-cells';

/** Recorte quadrado máximo usado também para normalizar uploads de arquivo. */
const LADO_FOTO = 640;

/** Normalização para busca de país — minúsculo e sem acentos. */
function normPais(s: string | null | undefined): string {
  return (s ?? '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();
}

// -- página --------------------------------------------------------------------
import { patchState, signalStore, withComputed, withHooks, withMethods, withProps, withState } from '@ngrx/signals';

interface ClientesState {
  items: Cliente[];
  total: number;
  pagina: number;
  apenasAtivos: boolean;
  carregando: boolean;
  exportando: boolean;
  buscaFoco: boolean;
  modalAberto: boolean;
  editando: Cliente | null;
  tentouSalvar: boolean;
  fotos: ReadonlyMap<number, string>;
  fotoPreview: string | null;
  fotoPendente: Blob | null;
  fotoRemover: boolean;
  capturando: boolean;
  docsCliente: Cliente | null;
  paises: PaisGeo[];
  paisAberto: boolean;
  cepBuscando: boolean;
  cepErro: boolean;
  nacAberto: boolean;
  nacIdx: number;
  sugestaoAberta: boolean;
  sugestoes: Cliente[];
  sugestaoIdx: number;
  buscandoSug: boolean;
  totalSug: number;
}

export const ClientesStore = signalStore(
  withState<ClientesState>({
    items: [],
    total: 0,
    pagina: 1,
    apenasAtivos: false,
    carregando: false,
    exportando: false,
    buscaFoco: false,
    modalAberto: false,
    editando: null,
    tentouSalvar: false,
    fotos: new Map(),
    fotoPreview: null,
    fotoPendente: null,
    fotoRemover: false,
    capturando: false,
    docsCliente: null,
    paises: [],
    paisAberto: false,
    cepBuscando: false,
    cepErro: false,
    nacAberto: false,
    nacIdx: -1,
    sugestaoAberta: false,
    sugestoes: [],
    sugestaoIdx: -1,
    buscandoSug: false,
    totalSug: 0,
  }),
  withProps(() => {
      const fb = inject(FormBuilder);
    return {
      busca: fb.nonNullable.control(''),
      colunas: undefined as unknown as ColDef<Cliente>[] /* lateInit */,
      form: fb.nonNullable.group({
    nome: ['', Validators.required],
    cpf: ['', Validators.required],
    data_nascimento: ['', Validators.required],
    email: [''],
    telefone: [''],
    estado: [''],
    cidade: [''],
    nacionalidade: [''],
    naturalidade: [''],
    profissao: [''],
    logradouro: [''],
    numero: [''],
    complemento: [''],
    bairro: [''],
    cep: [''],
    pais: [''],
  }),
      nacionalidades: NACIONALIDADES,
      paisBusca: fb.nonNullable.control(''),
      paisValor: undefined as unknown as Signal<string> /* lateInit */,
      paisBuscaValor: undefined as unknown as Signal<string> /* lateInit */,
      nacValor: undefined as unknown as Signal<string> /* lateInit */,
    };
  }),
  withComputed((store) => ({
    paisSelecionado: computed(() => {
    const v = (store.paisValor() ?? '').trim().toLowerCase();
    return v ? (store.paises().find((p) => p.nome.toLowerCase() === v) ?? null) : null;
  }),
  })),
  withComputed((store) => ({
    ddiAtual: computed(() => store.paisSelecionado()?.ddi ?? null),
  })),
  withComputed((store) => ({
    paisesFiltrados: computed(() => {
    const t = normPais(store.paisBuscaValor());
    const all = store.paises();
    return t ? all.filter((p) => normPais(p.nome).includes(t) || p.cca2.toLowerCase() === t) : all;
  }),
  })),
  withComputed((store) => ({
    nacFiltradas: computed(() => {
    const t = normPais(store.nacValor());
    return t
      ? store.nacionalidades.filter((n) => normPais(n).includes(t))
      : [...store.nacionalidades];
  }),
  })),
  withMethods(
    (store,
      rt = inject(RealtimeService),
      clientesApi = inject(ClientesApi),
      exp = inject(ExportacaoService),
      notify = inject(NotifyService),
      tour = inject(TourService),
      confirm = inject(ConfirmService),
      fb = inject(FormBuilder),
      destroyRef = inject(DestroyRef),
      geo = inject(GeoApi),
    ) => {
      let cepReq = 0;
      let ultimoCep = '';
      let sugestaoReq = 0;

      return {
        definirBuscaFoco(v: boolean): void {
                patchState(store, { buscaFoco: v });
              },
        definirCapturando(v: boolean): void {
                patchState(store, { capturando: v });
              },
        definirNacAberto(v: boolean): void {
                patchState(store, { nacAberto: v });
              },
        definirPaisAberto(v: boolean): void {
                patchState(store, { paisAberto: v });
              },
        definirDocsCliente(v: Cliente | null): void {
                patchState(store, { docsCliente: v });
              },

        limparBusca(): void {
            if (store.busca.value) store.busca.setValue('');
            patchState(store, { sugestaoAberta: false });
            patchState(store, { sugestoes: [] });
            patchState(store, { sugestaoIdx: -1 });
          },
        buscarSugestoes(v: string): void {
            const termo = (v ?? '').trim();
            const req = ++sugestaoReq;
            if (termo.length < 2) {
              patchState(store, { sugestaoAberta: false });
              patchState(store, { sugestoes: [] });
              patchState(store, { buscandoSug: false });
              return;
            }
            patchState(store, { sugestaoAberta: true });
            patchState(store, { buscandoSug: true });
            clientesApi.listarClientes(termo, 1, 6, store.apenasAtivos()).subscribe({
              next: (p) => {
                if (req !== sugestaoReq) return;
                patchState(store, { sugestoes: p.items });
                patchState(store, { totalSug: p.total });
                patchState(store, { sugestaoIdx: -1 });
                patchState(store, { buscandoSug: false });
                this.carregarFotos(p.items);
              },
              error: () => {
                if (req === sugestaoReq) patchState(store, { buscandoSug: false });
              },
            });
          },
        /** ↓/↑ navega nas sugestões, Enter abre a selecionada, Esc fecha a lista. */
        teclaBusca(e: KeyboardEvent): void {
            const n = store.sugestoes().length;
            if (e.key === 'ArrowDown' && n > 0) {
              e.preventDefault();
              patchState(store, { sugestaoAberta: true });
              patchState(store, { sugestaoIdx: ((i) => (i + 1) % n)(store.sugestaoIdx()) });
            } else if (e.key === 'ArrowUp' && n > 0) {
              e.preventDefault();
              patchState(store, { sugestaoIdx: ((i) => (i <= 0 ? n - 1 : i - 1))(store.sugestaoIdx()) });
            } else if (e.key === 'Enter' && store.sugestaoIdx() >= 0) {
              const s = store.sugestoes()[store.sugestaoIdx()];
              if (s) {
                e.preventDefault();
                this.selecionarSugestao(s);
              }
            } else if (e.key === 'Escape') {
              patchState(store, { sugestaoAberta: false });
              patchState(store, { sugestaoIdx: -1 });
            }
          },
        /** Reabre a lista ao focar de volta no campo (se já houver sugestões). */
        reabrirSugestoes(): void {
            if ((store.busca.value ?? '').trim().length >= 2 && store.sugestoes().length) {
              patchState(store, { sugestaoAberta: true });
            }
          },
        /** Fecha ao perder o foco — o delay deixa o clique na sugestão acontecer. */
        fecharSugestoes(): void {
            setTimeout(() => patchState(store, { sugestaoAberta: false }), 140);
          },
        /** Enter/click numa sugestão abre direto a ficha do cliente (caminho curto). */
        selecionarSugestao(s: Cliente): void {
            patchState(store, { sugestaoAberta: false });
            patchState(store, { sugestaoIdx: -1 });
            this.abrirForm(s);
          },
        /** Quebra o texto no trecho que bate com a busca, para o <mark> do template. */
        partes(texto: string): { antes: string; meio: string; depois: string } {
            const t = (store.busca.value ?? '').trim();
            if (!t) return { antes: texto, meio: '', depois: '' };
            const i = texto.toLowerCase().indexOf(t.toLowerCase());
            if (i < 0) return { antes: texto, meio: '', depois: '' };
            return {
              antes: texto.slice(0, i),
              meio: texto.slice(i, i + t.length),
              depois: texto.slice(i + t.length),
            };
          },
        /** Iniciais para o avatar (ex.: "Ana Costa" → "AC"). */
        iniciais(nome: string): string {
            const partes = nome.trim().split(/\s+/).filter(Boolean);
            if (partes.length === 0) return '?';
            const a = partes[0].charAt(0);
            const b = partes.length > 1 ? partes[partes.length - 1].charAt(0) : '';
            return (a + b).toUpperCase();
          },
        /** CPFs gerados automaticamente pelo site (SITE-…) viram selo amigável. */
        cpfSite(cpf: string | null | undefined): boolean {
            return !!cpf && cpf.startsWith('SITE-');
          },
        carregar(): void {
            patchState(store, { carregando: true });
            clientesApi
              .listarClientes(store.busca.value || null, store.pagina(), 20, store.apenasAtivos())
              .subscribe({
                next: (p) => {
                  patchState(store, { items: p.items });
                  patchState(store, { total: p.total });
                  patchState(store, { carregando: false });
                  this.carregarFotos(p.items);
                },
                error: (e) => {
                  patchState(store, { carregando: false });
                  notify.erro(e);
                },
              });
          },
        recarregar(): void {
            patchState(store, { pagina: 1 });
            this.carregar();
          },
        toggleAtivos(v: boolean): void {
            patchState(store, { apenasAtivos: v });
            this.recarregar();
          },
        mudouPagina(e: PageEvent): void {
            patchState(store, { pagina: e.pageIndex + 1 });
            this.carregar();
          },
        toggleStatus(c: Cliente, ativo: boolean): void {
            clientesApi.statusCliente(c.id, ativo).subscribe({
              next: (novo) => {
                patchState(store, { items: ((xs) => xs.map((x) => (x.id === novo.id ? novo : x)))(store.items()) });
                notify.ok(ativo ? 'Cliente ativado.' : 'Cliente desativado.');
              },
              error: (e) => notify.erro(e),
            });
          },
        /** LGPD art. 18 — eliminação: apaga PII mantendo a trilha fiscal/FNRH
           *  que a lei obriga a reter (admin/gerente, confirmado em duas etapas). */
        async anonimizar(c: Cliente): Promise<void> {
            const ok = await confirm.perguntar(
              `Anonimizar ${c.nome}? Nome, CPF, contatos e documentos viram dados \
        irreversíveis — reservas e FNRH ficam preservadas por obrigação legal. \
        Use para pedidos de eliminação do titular.`,
              { titulo: 'Anonimizar titular (LGPD)', confirmar: 'Anonimizar' },
            );
            if (!ok) return;
            clientesApi.anonimizarCliente(c.id).subscribe({
              next: () => {
                notify.ok('Titular anonimizado — dados pessoais removidos.');
                this.carregar();
              },
              error: (e) => notify.erro(e),
            });
          },
        async excluir(c: Cliente): Promise<void> {
            const ok = await confirm.perguntar(
              `Excluir o cliente ${c.nome}? Documentos e foto serão apagados.`,
              { titulo: 'Excluir cliente', confirmar: 'Excluir' },
            );
            if (!ok) return;
            clientesApi.excluirCliente(c.id).subscribe({
              next: () => {
                notify.ok('Cliente excluído.');
                this.carregar();
              },
              error: (e) => notify.erro(e),
            });
          },
        /** Monta o relatório respeitando a busca e o filtro atuais e exporta. */
        async exportar(tipo: 'pdf' | 'xlsx' | 'doc' | 'email' | 'whats'): Promise<void> {
            patchState(store, { exportando: true });
            try {
              const p = await new Promise<{ items: Cliente[]; total: number }>((resolve, reject) =>
                clientesApi
                  .listarClientes(store.busca.value || null, 1, 500, store.apenasAtivos())
                  .subscribe({ next: resolve, error: reject }),
              );
        
              const filtro = [
                store.busca.value ? `Busca: "${store.busca.value}"` : null,
                store.apenasAtivos() ? 'Somente ativos' : null,
              ]
                .filter(Boolean)
                .join(' · ');
        
              const cfg: RelatorioCfg = {
                titulo: 'Relatório de Hóspedes',
                subtitulo: filtro || 'Todos os hóspedes cadastrados',
                nomeArquivo: 'hospedes',
                colunas: ['ID', 'Nome', 'CPF', 'Nascimento', 'E-mail', 'Telefone', 'Cidade/UF', 'Status'],
                linhas: p.items.map((c) => [
                  c.id,
                  c.nome,
                  c.cpf || '—',
                  c.data_nascimento ? c.data_nascimento.split('-').reverse().join('/') : '—',
                  c.email ?? '—',
                  c.telefone ?? '—',
                  [c.cidade, c.estado].filter(Boolean).join('/') || '—',
                  c.ativo ? 'Ativo' : 'Inativo',
                ]),
                resumo: [
                  { rotulo: 'Hóspedes', valor: String(p.total) },
                  { rotulo: 'Na listagem', valor: String(p.items.length) },
                ],
              };
        
              switch (tipo) {
                case 'pdf':
                  await exp.pdf(cfg);
                  break;
                case 'xlsx':
                  await exp.excel(cfg);
                  break;
                case 'doc':
                  exp.word(cfg);
                  break;
                case 'email':
                  exp.email(cfg);
                  break;
                case 'whats':
                  exp.whatsapp(cfg);
                  break;
              }
            } catch (e) {
              notify.erro(e);
            } finally {
              patchState(store, { exportando: false });
            }
          },
        fecharModal(): void {
            patchState(store, { modalAberto: false });
            patchState(store, { paisAberto: false });
            patchState(store, { editando: null });
            patchState(store, { fotoPendente: null });
            patchState(store, { fotoRemover: false });
            patchState(store, { tentouSalvar: false });
            this.liberarPreview();
            document.body.style.overflow = '';
          },
        /** Esc fecha o seletor de país antes do drawer (e nunca durante o tour). */
        onEsc(): void {
            if (tour.ativo()) return;
            if (store.paisAberto()) {
              patchState(store, { paisAberto: false });
              return;
            }
            if (store.nacAberto()) {
              patchState(store, { nacAberto: false });
              return;
            }
            if (!store.modalAberto() || store.capturando() || store.docsCliente()) return;
            this.fecharModal();
          },
        /** Tour guiado da tela (driver.js) — abre até o drawer de cadastro. */
        iniciarTour(): void {
            tour.iniciar(
              [
                {
                  popover: {
                    title: 'Bem-vindo à tela de Clientes!',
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
                      'Digite parte do <b>nome</b> ou do <b>CPF</b> — a lista filtra sozinha, ' +
                      'sem apertar Enter. O ✕ dentro do campo limpa a busca.',
                    side: 'bottom',
                  },
                },
                {
                  element: '#tour-ativos',
                  popover: {
                    title: 'Somente ativos',
                    description:
                      'Ligado, a lista mostra apenas hóspedes ativos. Desligado, aparecem todos — ' +
                      'inclusive os inativos.',
                    side: 'bottom',
                  },
                },
                {
                  element: '#tour-novo',
                  popover: {
                    title: 'Cadastrar novo hóspede',
                    description:
                      'Clique aqui para cadastrar um cliente. Um painel abre à direita com o ' +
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
                      'Preencha os dados do hóspede neste painel. Campos com <b>*</b> são obrigatórios ' +
                      'e CPF, telefone e CEP ganham formatação automática ao digitar. ' +
                      'Conclua em <b>Salvar</b> no rodapé.',
                    side: 'left',
                    onNextClick: () => {
                      this.fecharModal();
                      setTimeout(() => tour.avancar(), 120);
                    },
                    onPrevClick: () => {
                      this.fecharModal();
                      tour.voltar();
                    },
                  },
                },
                {
                  element: '#tour-tabela',
                  popover: {
                    title: 'Lista de clientes',
                    description:
                      'Cada linha é um hóspede: foto ou iniciais, nome e e-mail, CPF, ' +
                      'data de nascimento e telefone.',
                    side: 'top',
                  },
                },
                {
                  element: 'tr.cli-row .st-chip',
                  skipMissingElement: true,
                  popover: {
                    title: 'Ativar / desativar',
                    description:
                      'Clique no selo para alternar entre <b>Ativo</b> e <b>Inativo</b>. ' +
                      'Clientes inativos não entram em novas reservas.',
                    side: 'top',
                  },
                },
                {
                  element: 'tr.cli-row .cli-acoes',
                  skipMissingElement: true,
                  popover: {
                    title: 'Ações do cliente',
                    description:
                      'Os ícones permitem <b>editar</b> os dados, abrir os <b>documentos e a ficha ' +
                      'FNRH</b>, <b>anonimizar</b> (LGPD) e <b>excluir</b> o cadastro (sempre com confirmação).',
                    side: 'left',
                  },
                },
                {
                  element: '#tour-pag',
                  popover: {
                    title: 'Paginação',
                    description: 'Escolha quantos clientes aparecem por página e navegue com as setas.',
                    side: 'top',
                  },
                },
                {
                  popover: {
                    title: 'Pronto!',
                    description:
                      'Você já conhece a tela de Clientes. Para rever, clique em <b>Tutorial</b> ' +
                      'no topo a qualquer momento.',
                  },
                },
              ],
              () => {
                if (store.modalAberto()) this.fecharModal();
              },
            );
          },
        abrirForm(cliente?: Cliente): void {
            patchState(store, { editando: cliente ?? null });
            patchState(store, { fotoPendente: null });
            patchState(store, { fotoRemover: false });
            patchState(store, { tentouSalvar: false });
            patchState(store, { paisAberto: false });
            store.paisBusca.setValue('');
            patchState(store, { nacAberto: false });
            patchState(store, { nacIdx: -1 });
            patchState(store, { cepBuscando: false });
            patchState(store, { cepErro: false });
            ultimoCep = '';
            if (!store.paises().length) {
              geo.listarPaises().subscribe({
                next: (l) => patchState(store, { paises: l }),
                error: () => {},
              });
            }
            this.liberarPreview();
            document.body.style.overflow = 'hidden';
            setTimeout(() => document.getElementById('cli-nome')?.focus(), 260);
            if (cliente?.tem_foto) {
              clientesApi.fotoCliente(cliente.id).subscribe({
                next: (b) => this.definirPreview(URL.createObjectURL(b)),
                error: () => {},
              });
            }
            store.form.reset({
              nome: cliente?.nome ?? '',
              cpf: cliente?.cpf ?? '',
              data_nascimento: cliente?.data_nascimento ?? '',
              email: cliente?.email ?? '',
              telefone: cliente?.telefone ?? '',
              estado: cliente?.estado ?? '',
              cidade: cliente?.cidade ?? '',
              nacionalidade: cliente?.nacionalidade ?? '',
              naturalidade: cliente?.naturalidade ?? '',
              profissao: cliente?.profissao ?? '',
              logradouro: cliente?.logradouro ?? '',
              numero: cliente?.numero ?? '',
              complemento: cliente?.complemento ?? '',
              bairro: cliente?.bairro ?? '',
              cep: cliente?.cep ?? '',
              pais: cliente?.pais ?? '',
            });
            patchState(store, { modalAberto: true });
          },
        salvar(): void {
            if (store.form.invalid) {
              patchState(store, { tentouSalvar: true });
              store.form.markAllAsTouched();
              const el = document.querySelector('.drawer-body .inval, .drawer-body .ng-invalid input');
              el?.scrollIntoView({ behavior: 'smooth', block: 'center' });
              notify.erroMsg('Preencha os campos obrigatórios destacados.');
              return;
            }
            const v = store.form.getRawValue();
            const input: ClienteInput = {
              nome: v.nome,
              cpf: v.cpf,
              data_nascimento: v.data_nascimento,
              email: v.email || null,
              telefone: v.telefone || null,
              estado: v.estado || null,
              cidade: v.cidade || null,
              nacionalidade: v.nacionalidade || null,
              naturalidade: v.naturalidade || null,
              profissao: v.profissao || null,
              logradouro: v.logradouro || null,
              numero: v.numero || null,
              complemento: v.complemento || null,
              bairro: v.bairro || null,
              cep: v.cep || null,
              pais: v.pais || null,
              version: store.editando()?.version,
            };
            const cliente = store.editando();
            const op = cliente
              ? clientesApi.atualizarCliente(cliente.id, input)
              : clientesApi.criarCliente(input);
            op.subscribe({
              next: (salvo) => this.persistirFoto(salvo, cliente),
              error: (e) => notify.erro(e),
            });
          },
        /** Campo inválido que já foi tocado ou após tentativa de salvar. */
        invalido(campo: string): boolean {
            const c = store.form.get(campo);
            return !!c && c.invalid && (c.touched || store.tentouSalvar());
          },
        // -- máscaras de digitação -------------------------------------------------
        mascaraCpf(e: Event): void {
            const el = e.target as HTMLInputElement;
            const d = el.value.replace(/\D/g, '').slice(0, 11);
            let v = d;
            if (d.length > 9) v = d.replace(/(\d{3})(\d{3})(\d{3})(\d{0,2})/, '$1.$2.$3-$4');
            else if (d.length > 6) v = d.replace(/(\d{3})(\d{3})(\d{0,3})/, '$1.$2.$3');
            else if (d.length > 3) v = d.replace(/(\d{3})(\d{0,3})/, '$1.$2');
            store.form.controls.cpf.setValue(v, { emitEvent: false });
          },
        mascaraTelefone(e: Event): void {
            const el = e.target as HTMLInputElement;
            const d = el.value.replace(/\D/g, '').slice(0, 11);
            let v = d;
            if (d.length > 10) v = d.replace(/(\d{2})(\d{5})(\d{0,4})/, '($1) $2-$3');
            else if (d.length > 6) v = d.replace(/(\d{2})(\d{4})(\d{0,4})/, '($1) $2-$3');
            else if (d.length > 2) v = d.replace(/(\d{2})(\d{0,5})/, '($1) $2');
            else if (d.length > 0) v = `(${d}`;
            store.form.controls.telefone.setValue(v, { emitEvent: false });
          },
        mascaraCep(e: Event): void {
            const el = e.target as HTMLInputElement;
            const d = el.value.replace(/\D/g, '').slice(0, 8);
            const v = d.length > 5 ? d.replace(/(\d{5})(\d{0,3})/, '$1-$2') : d;
            store.form.controls.cep.setValue(v, { emitEvent: false });
            if (d.length === 8) this.buscarCep(d);
            else ultimoCep = '';
          },
        /** CEP completo -> ViaCEP preenche endereço; falhas ficam manuais. */
        buscarCep(digitos: string): void {
            if (digitos === ultimoCep) return;
            ultimoCep = digitos;
            const req = ++cepReq;
            patchState(store, { cepBuscando: true });
            patchState(store, { cepErro: false });
            geo.buscarCep(digitos).subscribe({
              next: (r) => {
                if (req !== cepReq) return;
                patchState(store, { cepBuscando: false });
                if (r?.erro || !r?.localidade) {
                  patchState(store, { cepErro: true });
                  return;
                }
                store.form.patchValue({
                  logradouro: r.logradouro || store.form.controls.logradouro.value,
                  bairro: r.bairro || store.form.controls.bairro.value,
                  cidade: r.localidade || store.form.controls.cidade.value,
                  estado: r.uf || store.form.controls.estado.value,
                  pais: store.form.controls.pais.value || 'Brasil',
                });
                document.getElementById('cli-num')?.focus();
              },
              error: () => {
                if (req === cepReq) patchState(store, { cepBuscando: false });
              },
            });
          },
        // -- país (bandeiras + DDI) -----------------------------------------------
        togglePais(): void {
            patchState(store, { paisAberto: ((v) => !v)(store.paisAberto()) });
            if (store.paisAberto()) {
              store.paisBusca.setValue('');
              setTimeout(() => {
                const el = document.querySelector<HTMLInputElement>('.pais-busca-wrap input');
                el?.focus();
              });
            }
          },
        selecionarPais(p: PaisGeo): void {
            store.form.controls.pais.setValue(p.nome);
            patchState(store, { paisAberto: false });
            store.paisBusca.setValue('');
          },
        /** Bandeira 40px (retina via srcset 80px) do CDN público flagcdn. */
        bandeira(cca2: string, w = 40): string {
            return `https://flagcdn.com/w${w}/${cca2.toLowerCase()}.png`;
          },
        // -- nacionalidade: dropdown filtrável ------------------------------------
        abrirNac(): void {
            patchState(store, { nacAberto: true });
            patchState(store, { nacIdx: -1 });
          },
        selecionarNac(n: string): void {
            store.form.controls.nacionalidade.setValue(n);
            patchState(store, { nacAberto: false });
            patchState(store, { nacIdx: -1 });
          },
        teclaNac(e: KeyboardEvent): void {
            const lista = store.nacFiltradas();
            if (e.key === 'Escape') {
              patchState(store, { nacAberto: false });
              return;
            }
            if (!store.nacAberto() || !lista.length) {
              if (e.key === 'ArrowDown') this.abrirNac();
              return;
            }
            if (e.key === 'ArrowDown') {
              e.preventDefault();
              patchState(store, { nacIdx: Math.min(store.nacIdx() + 1, lista.length - 1) });
            } else if (e.key === 'ArrowUp') {
              e.preventDefault();
              patchState(store, { nacIdx: Math.max(store.nacIdx() - 1, 0) });
            } else if (e.key === 'Enter' && store.nacIdx() >= 0 && store.nacIdx() < lista.length) {
              e.preventDefault();
              this.selecionarNac(lista[store.nacIdx()]);
            }
          },
        // -- foto ---------------------------------------------------------------
        fotoCapturada(blob: Blob): void {
            patchState(store, { capturando: false });
            this.definirPendente(blob);
          },
        /** Normaliza qualquer imagem escolhida para JPEG quadrado ≤ 640px. */
        arquivoFoto(ev: Event): void {
            const input = ev.target as HTMLInputElement;
            const file = input.files?.[0];
            input.value = '';
            if (!file) return;
            createImageBitmap(file)
              .then((bmp) => {
                const lado = Math.min(bmp.width, bmp.height);
                const sx = (bmp.width - lado) / 2;
                const sy = (bmp.height - lado) / 2;
                const canvas = document.createElement('canvas');
                canvas.width = canvas.height = LADO_FOTO;
                const ctx = canvas.getContext('2d');
                if (!ctx) return null;
                ctx.drawImage(bmp, sx, sy, lado, lado, 0, 0, LADO_FOTO, LADO_FOTO);
                bmp.close();
                return new Promise<Blob | null>((r) => canvas.toBlob(r, 'image/jpeg', 0.85));
              })
              .then((blob) => {
                if (blob) this.definirPendente(blob);
                else notify.aviso('Não foi possível processar a imagem escolhida.');
              })
              .catch(() => notify.aviso('Não foi possível ler a imagem escolhida.'));
          },
        removerFoto(): void {
            patchState(store, { fotoPendente: null });
            this.liberarPreview();
            if (store.editando()?.tem_foto) patchState(store, { fotoRemover: true });
          },
        definirPendente(blob: Blob): void {
            patchState(store, { fotoPendente: blob });
            patchState(store, { fotoRemover: false });
            this.definirPreview(URL.createObjectURL(blob));
          },
        /** Envia/remove a foto depois do cadastro salvo (precisa do id). */
        persistirFoto(salvo: Cliente, anterior: Cliente | null): void {
            const pendente = store.fotoPendente();
            const removida = store.fotoRemover();
            const foto$: Observable<unknown> | null = pendente
              ? clientesApi.uploadFotoCliente(salvo.id, pendente)
              : removida
                ? clientesApi.removerFotoCliente(salvo.id)
                : null;
            if (!foto$) {
              this.finalizarSalvar(salvo, anterior);
              return;
            }
            foto$.subscribe({
              next: () => {
                this.invalidarFoto(salvo.id);
                this.finalizarSalvar(salvo, anterior);
              },
              error: () => {
                notify.ok(anterior ? 'Cliente atualizado.' : 'Cliente cadastrado.');
                notify.aviso('A foto não pôde ser salva — ajuste pelo cadastro.');
                this.fecharModal();
                this.carregar();
              },
            });
          },
        finalizarSalvar(salvo: Cliente, anterior: Cliente | null): void {
            notify.ok(anterior ? 'Cliente atualizado.' : 'Cliente cadastrado.');
            this.fecharModal();
            // Edição: aplica a entidade retornada direto na página — evita 1 RTT de
            // refetch. Cadastro novo muda o total paginado: refetch ainda é necessário.
            if (anterior) patchState(store, { items: ((xs) => xs.map((x) => (x.id === salvo.id ? salvo : x)))(store.items()) });
            else this.carregar();
          },
        carregarFotos(lista: Cliente[]): void {
            for (const c of lista) {
              if (c.tem_foto && !store.fotos().has(c.id)) {
                clientesApi.fotoCliente(c.id).subscribe({
                  next: (b) =>
                    patchState(store, { fotos: ((m) => {
                      const n = new Map(m);
                      n.set(c.id, URL.createObjectURL(b));
                      return n;
                    })(store.fotos()) }),
                  error: () => {},
                });
              }
            }
          },
        invalidarFoto(id: number): void {
            const url = store.fotos().get(id);
            if (url) URL.revokeObjectURL(url);
            patchState(store, { fotos: ((m) => {
              const n = new Map(m);
              n.delete(id);
              return n;
            })(store.fotos()) });
          },
        definirPreview(url: string | null): void {
            this.liberarPreview();
            patchState(store, { fotoPreview: url });
          },
        liberarPreview(): void {
            const url = store.fotoPreview();
            if (url) URL.revokeObjectURL(url);
            patchState(store, { fotoPreview: null });
          },
      };
    },
  ),
  withHooks({
    onInit(store,
        rt = inject(RealtimeService)) {
      const destroyRef = inject(DestroyRef);
      // -- AG Grid -----------------------------------------------------------------
      store.colunas = [
    {
      headerName: 'Cliente',
      field: 'nome',
      flex: 2,
      minWidth: 240,
      cellRenderer: AvatarNomeCell<Cliente>,
      cellRendererParams: {
        foto: (c: Cliente) => store.fotos().get(c.id),
        iniciais: (c: Cliente) => store.iniciais(c.nome),
        titulo: (c: Cliente) => c.nome,
        subtitulo: (c: Cliente) => c.email ?? '—',
      },
    },
    {
      headerName: 'CPF',
      field: 'cpf',
      width: 160,
      cellRenderer: TagOuTextoCell<Cliente>,
      cellRendererParams: {
        tag: (c: Cliente) => store.cpfSite(c.cpf),
        icone: 'public',
        textoTag: 'Via site',
        texto: (c: Cliente) => c.cpf,
      },
    },
    {
      headerName: 'Nascimento',
      field: 'data_nascimento',
      width: 130,
      valueFormatter: (p: ValueFormatterParams) =>
        p.value ? new Date(`${p.value}T00:00:00`).toLocaleDateString('pt-BR') : '—',
    },
    {
      headerName: 'Telefone',
      field: 'telefone',
      width: 150,
      valueFormatter: (p: ValueFormatterParams) => p.value || '—',
    },
    {
      headerName: 'Status',
      field: 'ativo',
      width: 115,
      cellRenderer: StatusChipCell<Cliente>,
      cellRendererParams: {
        rotulo: (c: Cliente) => (c.ativo ? 'Ativo' : 'Inativo'),
        tom: (c: Cliente) => (c.ativo ? 'ok' : 'neutro'),
        onClick: (c: Cliente) => store.toggleStatus(c, !c.ativo),
        title: (c: Cliente) => (c.ativo ? 'Clique para desativar' : 'Clique para ativar'),
      },
    },
    {
      headerName: 'Ações',
      width: 172,
      sortable: false,
      filter: false,
      resizable: false,
      cellRenderer: AcoesCell<Cliente>,
      cellRendererParams: {
        acoes: (): AcaoDef<Cliente>[] => [
          { icone: 'edit', titulo: 'Editar', onClick: (x) => store.abrirForm(x) },
          {
            icone: 'badge',
            titulo: 'Documentos e fichas FNRH',
            onClick: (x) => patchState(store, { docsCliente: x }),
          },
          {
            icone: 'privacy_tip',
            titulo: 'Anonimizar dados (LGPD — direito de eliminação)',
            onClick: (x) => void store.anonimizar(x),
          },
          {
            icone: 'delete',
            titulo: 'Excluir',
            classe: 'perigo',
            onClick: (x) => void store.excluir(x),
          },
        ],
      },
    },
  ];
      store.paisValor = toSignal(store.form.controls.pais.valueChanges, {
    initialValue: '',
  });
      store.paisBuscaValor = toSignal(store.paisBusca.valueChanges, { initialValue: '' });
      store.nacValor = toSignal(store.form.controls.nacionalidade.valueChanges, {
    initialValue: '',
  });
      let ultimo = -1;
          effect(() => {
            const v = rt.mudanca('cliente');
            if (ultimo < 0) {
              ultimo = v;
              return;
            }
            if (v !== ultimo) {
              ultimo = v;
              store.carregar();
            }
          });
      store.carregar();
          // busca em tempo real — digita e a lista filtra sozinha (300 ms)
          store.busca.valueChanges
            .pipe(debounceTime(300), distinctUntilChanged(), takeUntilDestroyed(destroyRef))
            .subscribe(() => store.recarregar());
          // sugestões instantâneas do smart search (150 ms — percebido como imediato)
          store.busca.valueChanges
            .pipe(debounceTime(150), distinctUntilChanged(), takeUntilDestroyed(destroyRef))
            .subscribe((v) => store.buscarSugestoes(v));
    },
    onDestroy(store) {
      
      for (const url of store.fotos().values()) URL.revokeObjectURL(url);
          store.liberarPreview();    },
  }),
);
export type ClientesStore = InstanceType<typeof ClientesStore>;
