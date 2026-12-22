// Lógica e estado de clientes — separada da camada de UI (clientes.component.ts).
// O componente herda os membros; templates e comportamento não mudam.
import {
  inject,
  signal,
  computed,
  OnInit,
  OnDestroy,
  effect,
  DestroyRef,
  Directive,
} from '@angular/core';
import type { TemplateRef } from '@angular/core';
import { HttpErrorResponse } from '@angular/common/http';
import { Dialog, type DialogRef } from '@angular/cdk/dialog';
import { BreakpointObserver } from '@angular/cdk/layout';
import { takeUntilDestroyed, toSignal } from '@angular/core/rxjs-interop';
import { FormBuilder, Validators } from '@angular/forms';
import { Observable, type Subscription, debounceTime, distinctUntilChanged, finalize, map, timeout } from 'rxjs';
import { ClientesApi } from '@core/api/clientes.api';
import { GeoApi } from '@core/api/geo.api';
import { Cliente, ClienteInput, DocumentoInput } from '@core/models/clientes.models';
import { NACIONALIDADES, PROFISSOES, PaisGeo, UfGeo } from '@core/models/geo.models';
import { ConfirmService } from '@core/services/confirm.service';
import { ExportacaoService, RelatorioCfg } from '@core/services/exportacao.service';
import { NotifyService } from '@core/services/notify.service';
import { RealtimeService } from '@core/services/realtime.service';
import { TourService } from '@core/services/tour.service';
import type { ColDef } from 'ag-grid-community';
import {
  AcaoDef,
  AcoesCell,
  AvatarNomeCell,
  StatusChipCell,
  TagOuTextoCell,
  fmtDataGrid,
} from '@shared/data-grid/grid-cells';
import { textoComparavel } from './identidade-parser';
import { marcarCpfJaCadastrado } from '@core/utils/cpf-cadastro-erro';

/** Recorte quadrado máximo usado também para normalizar uploads de arquivo. */
const LADO_FOTO = 640;
const TAMANHO_PAGINA = 20;
const CELULA_NUMERICA = { display: 'flex', alignItems: 'center', fontVariantNumeric: 'tabular-nums' };

/** Normalização para busca de país — minúsculo e sem acentos. */
function normPais(s: string | null | undefined): string {
  return (s ?? '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();
}

// -- página --------------------------------------------------------------------

@Directive()
export abstract class ClientesStore implements OnInit, OnDestroy {
  private readonly rt = inject(RealtimeService);

  constructor() {
    let ultimo = -1;
    effect(() => {
      const v = this.rt.mudanca('cliente');
      if (ultimo < 0) {
        ultimo = v;
        return;
      }
      if (v !== ultimo) {
        ultimo = v;
        if (!this.somenteCadastro()) this.carregar();
      }
    });
  }
  private readonly clientesApi = inject(ClientesApi);
  private readonly dialog = inject(Dialog);
  private cameraRef?: DialogRef;
  private leituraIdentidade?: AbortController;
  private leituraEmVideo = false;
  protected readonly statusCameraIdentidade = signal('');
  protected readonly lendoIdentidade = signal(false);
  protected readonly mensagemIdentidade = signal('');
  protected readonly rgLido = signal<DocumentoInput | null>(null);
  protected readonly clienteEmAcoes = signal<Cliente | null>(null);
  protected readonly origemAcoes = signal<HTMLButtonElement | true>(true);
  protected readonly processandoAcao = signal(false);
  protected readonly exclusaoBloqueada = signal(false);
  private readonly exp = inject(ExportacaoService);
  private readonly notify = inject(NotifyService);
  private readonly tour = inject(TourService);
  private readonly confirm = inject(ConfirmService);
  private readonly fb = inject(FormBuilder);
  private readonly destroyRef = inject(DestroyRef);

  protected readonly items = signal<Cliente[]>([]);
  protected readonly total = signal(0);
  private pagina = 1;
  private termoLista: string | null = null;
  private consultaLista?: Subscription;
  protected readonly listaCompacta = toSignal(
    inject(BreakpointObserver).observe('(max-width: 760px)').pipe(map((layout) => layout.matches)),
    { initialValue: false },
  );
  protected readonly apenasAtivos = signal(false);
  protected readonly carregando = signal(false);
  protected readonly carregandoMais = signal(false);
  protected readonly erroLista = signal(false);
  protected readonly temMais = computed(() => this.items().length < this.total());
  protected readonly exportando = signal(false);
  protected readonly busca = this.fb.nonNullable.control('');
  protected readonly buscaFoco = signal(false);
  protected readonly modalAberto = signal(false);
  protected readonly editando = signal<Cliente | null>(null);
  /** Marca a 1ª tentativa de salvar — exibe os erros inline daí em diante. */
  protected readonly tentouSalvar = signal(false);
  protected readonly preparandoFoto = signal(false);
  protected readonly salvandoCadastro = signal(false);
  protected readonly clienteParaReserva = signal<Cliente | null>(null);

  fecharReserva(): void {
    this.clienteParaReserva.set(null);
  }

  reservaCriada(): void {
    this.fecharReserva();
    this.notify.ok('Reserva criada.');
  }
  private revisaoFoto = 0;
  /** Prévia exibida no modal (foto existente ou recém-capturada). */
  protected readonly fotoPreview = signal<string | null>(null);
  /** Foto nova aguardando o Salvar (webcam ou arquivo normalizado). */
  private readonly fotoPendente = signal<Blob | null>(null);
  /** Marca remoção da foto existente ao salvar. */
  private readonly fotoRemover = signal(false);
  /** Cliente com modal de documentos/FNRH aberto. */
  protected readonly docsCliente = signal<Cliente | null>(null);
  protected readonly formatarData = fmtDataGrid;
  protected readonly acoesCliente: AcaoDef<Cliente>[] = [
    { icone: 'edit', titulo: 'Editar', rotulo: 'Editar', onClick: (c) => this.abrirForm(c) },
    {
      icone: 'badge', titulo: 'Documentos e fichas FNRH', rotulo: 'FNRH',
      onClick: (c) => this.docsCliente.set(c),
    },
    {
      icone: 'privacy_tip', titulo: 'Anonimizar dados (LGPD)', noMenu: true,
      onClick: (c) => void this.anonimizar(c),
    },
    {
      icone: 'archive', titulo: 'Arquivar ou excluir', noMenu: true,
      onClick: (c, origem) => void this.abrirAcoesCliente(c, origem),
    },
  ];

  // -- AG Grid -----------------------------------------------------------------
  protected readonly colunas: ColDef<Cliente>[] = [
    {
      headerName: 'Cliente',
      field: 'nome',
      flex: 2,
      minWidth: 240,
      equals: () => false,
      cellRenderer: AvatarNomeCell<Cliente>,
      cellRendererParams: {
        fotoClienteId: (c: Cliente) => c.tem_foto ? c.id : null,
        iniciais: (c: Cliente) => this.iniciais(c.nome),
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
        tag: (c: Cliente) => this.cpfSite(c.cpf),
        icone: 'public',
        textoTag: 'Via site',
        texto: (c: Cliente) => c.internacional && !c.cpf ? 'Internacional · sem CPF' : this.formatarCpf(c.cpf),
      },
    },
    {
      headerName: 'Nascimento',
      field: 'data_nascimento',
      width: 130,
      cellStyle: CELULA_NUMERICA,
      valueFormatter: (p) => fmtDataGrid(p.value),
    },
    {
      headerName: 'Telefone',
      field: 'telefone',
      width: 150,
      cellStyle: CELULA_NUMERICA,
      valueFormatter: (p) => p.data ? this.formatarTelefone(p.data) : '—',
    },
    {
      headerName: 'Status',
      field: 'ativo',
      width: 115,
      cellRenderer: StatusChipCell<Cliente>,
      cellRendererParams: {
        rotulo: (c: Cliente) => (c.ativo ? 'Ativo' : 'Arquivado'),
        tom: (c: Cliente) => (c.ativo ? 'ok' : 'neutro'),
        onClick: (c: Cliente) => this.toggleStatus(c, !c.ativo),
        title: (c: Cliente) => (c.ativo ? 'Clique para arquivar' : 'Clique para reativar'),
      },
    },
    {
      headerName: 'Ações',
      width: 230,
      minWidth: 215,
      sortable: false,
      filter: false,
      resizable: false,
      cellRenderer: AcoesCell<Cliente>,
      cellRendererParams: {
        acoes: () => this.acoesCliente,
      },
    },
  ];
  protected readonly form = this.fb.nonNullable.group({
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
  });

  // -- geografia: ViaCEP + seletor de país com bandeiras ---------------------
  private readonly geo = inject(GeoApi);
  protected readonly nacionalidades = NACIONALIDADES;
  protected readonly profissoes = PROFISSOES;
  protected readonly paises = signal<PaisGeo[]>([]);
  protected readonly paisAberto = signal(false);
  protected readonly paisBusca = this.fb.nonNullable.control('');
  protected readonly cepBuscando = signal(false);
  protected readonly cepErro = signal(false);
  private cepReq = 0;
  private ultimoCep = '';
  // IBGE: UFs para o select de estado e municípios para o datalist de cidade.
  protected readonly estados = signal<UfGeo[]>([]);
  protected readonly municipios = signal<string[]>([]);
  private ufMunicipios = '';
  protected readonly paisValor = toSignal(this.form.controls.pais.valueChanges, {
    initialValue: '',
  });
  protected readonly paisBuscaValor = toSignal(this.paisBusca.valueChanges, { initialValue: '' });
  protected readonly paisSelecionado = computed(() => {
    const v = (this.paisValor() ?? '').trim().toLowerCase();
    return v ? (this.paises().find((p) => p.nome.toLowerCase() === v) ?? null) : null;
  });
  protected readonly ddiAtual = computed(() => this.paisSelecionado()?.ddi ?? null);
  protected readonly paisesFiltrados = computed(() => {
    const t = normPais(this.paisBuscaValor());
    const all = this.paises();
    return t ? all.filter((p) => normPais(p.nome).includes(t) || p.cca2.toLowerCase() === t) : all;
  });

  // -- nacionalidade: combobox filtrável (mesmo padrão do seletor de país) ---
  protected readonly nacAberto = signal(false);
  protected readonly nacIdx = signal(-1);
  protected readonly nacValor = toSignal(this.form.controls.nacionalidade.valueChanges, {
    initialValue: '',
  });
  protected readonly nacFiltradas = computed(() => {
    const t = normPais(this.nacValor());
    return t
      ? this.nacionalidades.filter((n) => normPais(n).includes(t))
      : [...this.nacionalidades];
  });

  // -- mat-autocomplete: cada campo filtra a propria lista pelo texto digitado
  protected readonly profValor = toSignal(this.form.controls.profissao.valueChanges, {
    initialValue: '',
  });
  protected readonly cidadeValor = toSignal(this.form.controls.cidade.valueChanges, {
    initialValue: '',
  });
  protected readonly natuValor = toSignal(this.form.controls.naturalidade.valueChanges, {
    initialValue: '',
  });
  protected readonly profissoesFiltradas = computed(() => {
    const t = normPais(this.profValor());
    return t ? this.profissoes.filter((p) => normPais(p).includes(t)) : [...this.profissoes];
  });
  protected readonly municipiosCidade = computed(() => {
    const t = normPais(this.cidadeValor());
    const all = this.municipios();
    return t ? all.filter((m) => normPais(m).includes(t)) : all;
  });
  protected readonly municipiosNatu = computed(() => {
    const t = normPais(this.natuValor());
    const all = this.municipios();
    return t ? all.filter((m) => normPais(m).includes(t)) : all;
  });

  protected somenteCadastro(): boolean { return false; }

  protected encaminharCadastro(_cliente: Cliente): void {}

  ngOnInit(): void {
    if (!this.somenteCadastro()) this.carregar();
    // UF escolhida -> municípios do IBGE alimentam o datalist de cidade.
    this.form.controls.estado.valueChanges
      .pipe(distinctUntilChanged(), takeUntilDestroyed(this.destroyRef))
      .subscribe((uf) => this.carregarMunicipios(uf));
    if (this.somenteCadastro()) return;
    // busca em tempo real — digita e a lista filtra sozinha (300 ms)
    this.busca.valueChanges
      .pipe(debounceTime(300), distinctUntilChanged(), takeUntilDestroyed(this.destroyRef))
      .subscribe(() => this.recarregar());
    // sugestões instantâneas do smart search (150 ms — percebido como imediato)
    this.busca.valueChanges
      .pipe(debounceTime(150), distinctUntilChanged(), takeUntilDestroyed(this.destroyRef))
      .subscribe((v) => this.buscarSugestoes(v));
  }

  limparBusca(): void {
    if (this.busca.value) this.busca.setValue('');
    this.fecharSugestoes();
    this.sugestoes.set([]);
    this.buscandoSug.set(false);
  }

  // -- smart search (sugestões instantâneas) ---------------------------------

  protected readonly sugestaoAberta = signal(false);
  protected readonly sugestoes = signal<Cliente[]>([]);
  protected readonly sugestaoIdx = signal(-1);
  protected readonly buscandoSug = signal(false);
  protected readonly totalSug = signal(0);
  private sugestaoReq = 0;

  private buscarSugestoes(v: string): void {
    const termo = this.termoBusca(v);
    const req = ++this.sugestaoReq;
    this.sugestaoIdx.set(-1);
    if (!termo || termo.length < 2 || !this.buscaFoco()) {
      this.fecharSugestoes();
      this.sugestoes.set([]);
      this.buscandoSug.set(false);
      return;
    }
    this.sugestaoAberta.set(true);
    this.buscandoSug.set(true);
    this.sugestoes.set([]);
    this.clientesApi.listarClientes(termo, 1, 6, this.apenasAtivos())
      .pipe(takeUntilDestroyed(this.destroyRef)).subscribe({
      next: (p) => {
        if (req !== this.sugestaoReq || termo !== this.termoBusca()) return;
        this.sugestoes.set(p.items);
        this.totalSug.set(p.total);
        this.sugestaoIdx.set(-1);
        this.buscandoSug.set(false);
      },
      error: () => {
        if (req !== this.sugestaoReq) return;
        this.buscandoSug.set(false);
        this.fecharSugestoes();
      },
    });
  }

  /** ↓/↑ navega nas sugestões, Enter abre a selecionada, Esc fecha a lista. */
  teclaBusca(e: KeyboardEvent): void {
    const n = this.sugestoes().length;
    if (e.key === 'ArrowDown' && n > 0) {
      e.preventDefault();
      this.sugestaoAberta.set(true);
      this.sugestaoIdx.update((i) => (i + 1) % n);
    } else if (e.key === 'ArrowUp' && n > 0) {
      e.preventDefault();
      this.sugestaoAberta.set(true);
      this.sugestaoIdx.update((i) => (i <= 0 ? n - 1 : i - 1));
    } else if (e.key === 'Enter' && this.sugestaoIdx() >= 0) {
      const s = this.sugestoes()[this.sugestaoIdx()];
      if (s) {
        e.preventDefault();
        this.selecionarSugestao(s);
      }
    } else if (e.key === 'Escape' || e.key === 'Enter') {
      this.fecharSugestoes();
    }
  }

  /** Reabre a lista ao focar de volta no campo (se já houver sugestões). */
  reabrirSugestoes(): void {
    if ((this.busca.value ?? '').trim().length >= 2 && this.sugestoes().length) {
      this.sugestaoAberta.set(true);
    }
  }

  fecharSugestoes(): void {
    this.sugestaoAberta.set(false);
    this.sugestaoIdx.set(-1);
  }

  /** Enter/click numa sugestão abre direto a ficha do cliente (caminho curto). */
  selecionarSugestao(s: Cliente): void {
    this.sugestaoAberta.set(false);
    this.sugestaoIdx.set(-1);
    this.abrirForm(s);
  }

  /** Quebra o texto no trecho que bate com a busca, para o <mark> do template. */
  partes(texto: string): { antes: string; meio: string; depois: string } {
    const t = (this.busca.value ?? '').trim();
    if (!t) return { antes: texto, meio: '', depois: '' };
    const i = texto.toLowerCase().indexOf(t.toLowerCase());
    if (i < 0) return { antes: texto, meio: '', depois: '' };
    return {
      antes: texto.slice(0, i),
      meio: texto.slice(i, i + t.length),
      depois: texto.slice(i + t.length),
    };
  }

  /** Iniciais para o avatar (ex.: "Ana Costa" → "AC"). */
  iniciais(nome: string): string {
    const partes = nome.trim().split(/\s+/).filter(Boolean);
    if (partes.length === 0) return '?';
    const a = partes[0].charAt(0);
    const b = partes.length > 1 ? partes[partes.length - 1].charAt(0) : '';
    return (a + b).toUpperCase();
  }

  /** CPFs gerados automaticamente pelo site (SITE-…) viram selo amigável. */
  cpfSite(cpf: string | null | undefined): boolean {
    return !!cpf && cpf.startsWith('SITE-');
  }

  private termoBusca(valor = this.busca.value): string | null {
    const termo = valor.trim();
    return /^[\d.-]+$/.test(termo) ? termo.replace(/\D/g, '') || null : termo || null;
  }

  formatarCpf(cpf: string): string {
    return cpf.replace(/^(\d{3})(\d{3})(\d{3})(\d{2})$/, '$1.$2.$3-$4');
  }

  formatarTelefone(cliente: Cliente): string {
    const telefone = cliente.telefone;
    if (!telefone) return '—';
    if (cliente.pais && cliente.pais !== 'Brasil') return telefone;
    return telefone
      .replace(/^\+?55(\d{2})(\d{4,5})(\d{4})$/, '+55 ($1) $2-$3')
      .replace(/^(\d{2})(\d{4,5})(\d{4})$/, '($1) $2-$3');
  }

  ngOnDestroy(): void {
    this.limparLeituraIdentidade();
    this.cameraRef?.close();
    this.revisaoFoto++;
    this.liberarPreview();
  }

  carregar(): void {
    this.consultaLista?.unsubscribe();
    this.carregandoMais.set(false);
    this.carregando.set(true);
    this.erroLista.set(false);
    const termo = this.termoBusca();
    this.consultaLista = this.clientesApi
      .listarClientes(termo, 1, TAMANHO_PAGINA, this.apenasAtivos())
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: (p) => {
          this.pagina = 1;
          this.termoLista = termo;
          this.items.set(p.items);
          this.total.set(p.total);
          this.carregando.set(false);
        },
        error: () => {
          this.erroLista.set(true);
          this.carregando.set(false);
        },
      });
  }

  recarregar(): void {
    this.carregar();
  }

  toggleAtivos(v: boolean): void {
    if (v === this.apenasAtivos()) return;
    this.apenasAtivos.set(v);
    this.sugestaoReq++;
    this.fecharSugestoes();
    this.sugestoes.set([]);
    this.buscandoSug.set(false);
    this.recarregar();
  }

  carregarMais(): void {
    if (this.carregando() || this.carregandoMais() || !this.temMais() || this.erroLista()) return;
    if (this.termoBusca() !== this.termoLista) return;
    const proxima = this.pagina + 1;
    this.carregandoMais.set(true);
    this.consultaLista = this.clientesApi
      .listarClientes(this.termoLista, proxima, TAMANHO_PAGINA, this.apenasAtivos())
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: (p) => {
          this.pagina = proxima;
          this.items.update((atual) => [...atual, ...p.items]);
          this.total.set(p.total);
          this.carregandoMais.set(false);
        },
        error: (e) => {
          this.carregandoMais.set(false);
          this.notify.erro(e);
        },
      });
  }

  toggleStatus(c: Cliente, ativo: boolean): void {
    this.clientesApi.statusCliente(c.id, ativo).subscribe({
      next: (novo) => {
        this.items.update((xs) => xs.map((x) => (x.id === novo.id ? novo : x)));
        if (this.apenasAtivos()) this.carregar();
        this.notify.ok(ativo ? 'Cliente reativado.' : 'Cliente arquivado.');
      },
      error: (e) => this.notify.erro(e),
    });
  }

  /** LGPD art. 18 — eliminação: apaga PII mantendo a trilha fiscal/FNRH
   *  que a lei obriga a reter (admin/gerente, confirmado em duas etapas). */
  async anonimizar(c: Cliente): Promise<void> {
    const ok = await this.confirm.perguntar(
      `Anonimizar ${c.nome}? Nome, CPF, contatos e documentos viram dados \
irreversíveis — reservas e FNRH ficam preservadas por obrigação legal. \
Use para pedidos de eliminação do titular.`,
      { titulo: 'Anonimizar titular (LGPD)', confirmar: 'Anonimizar' },
    );
    if (!ok) return;
    this.clientesApi.anonimizarCliente(c.id).subscribe({
      next: () => {
        this.notify.ok('Titular anonimizado — dados pessoais removidos.');
        this.carregar();
      },
      error: (e) => this.notify.erro(e),
    });
  }

  protected async abrirAcoesCliente(c: Cliente, origem?: HTMLButtonElement): Promise<void> {
    // Abra após o menu da linha disparar o fechamento.
    await Promise.resolve();
    if (this.destroyRef.destroyed || this.clienteEmAcoes()) return;
    this.origemAcoes.set(origem ?? true);
    this.exclusaoBloqueada.set(false);
    this.clienteEmAcoes.set(c);
  }

  protected fecharAcoesCliente(): void {
    if (!this.processandoAcao()) this.clienteEmAcoes.set(null);
  }

  protected arquivarOuReativarCliente(): void {
    const cliente = this.clienteEmAcoes();
    if (!cliente || this.processandoAcao()) return;
    const ativo = !cliente.ativo;
    this.executarAcaoCliente(
      this.clientesApi.statusCliente(cliente.id, ativo),
      ativo ? 'Cliente reativado.' : 'Cliente arquivado. O histórico foi preservado.',
    );
  }

  protected excluirClienteSelecionado(): void {
    const cliente = this.clienteEmAcoes();
    if (!cliente || this.processandoAcao() || this.exclusaoBloqueada()) return;
    this.executarAcaoCliente(this.clientesApi.excluirCliente(cliente.id), 'Cliente excluído.', true);
  }

  private executarAcaoCliente(operacao: Observable<unknown>, sucesso: string, exclusao = false): void {
    this.processandoAcao.set(true);
    operacao
      .pipe(
        takeUntilDestroyed(this.destroyRef),
        finalize(() => this.processandoAcao.set(false)),
      )
      .subscribe({
        next: () => {
          this.clienteEmAcoes.set(null);
          this.notify.ok(sucesso);
          this.carregar();
        },
        error: (e: unknown) => {
          if (exclusao && e instanceof HttpErrorResponse && e.status === 409) {
            this.exclusaoBloqueada.set(true);
            return;
          }
          this.notify.erro(e);
        },
      });
  }

  /** Monta o relatório respeitando a busca e o filtro atuais e exporta. */
  async exportar(tipo: 'pdf' | 'xlsx' | 'doc' | 'email' | 'whats'): Promise<void> {
    this.exportando.set(true);
    try {
      const p = await new Promise<{ items: Cliente[]; total: number }>((resolve, reject) =>
        this.clientesApi
          .listarClientes(this.termoBusca(), 1, 500, this.apenasAtivos())
          .subscribe({ next: resolve, error: reject }),
      );

      const filtro = [
        this.busca.value ? `Busca: "${this.busca.value}"` : null,
        this.apenasAtivos() ? 'Somente ativos' : null,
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
          await this.exp.pdf(cfg);
          break;
        case 'xlsx':
          await this.exp.excel(cfg);
          break;
        case 'doc':
          this.exp.word(cfg);
          break;
        case 'email':
          this.exp.email(cfg);
          break;
        case 'whats':
          this.exp.whatsapp(cfg);
          break;
      }
    } catch (e) {
      this.notify.erro(e);
    } finally {
      this.exportando.set(false);
    }
  }

  fecharModal(): void {
    if (this.salvandoCadastro()) return;
    this.limparLeituraIdentidade();
    this.revisaoFoto++;
    this.preparandoFoto.set(false);
    this.modalAberto.set(false);
    this.paisAberto.set(false);
    this.nacAberto.set(false);
    this.editando.set(null);
    this.fotoPendente.set(null);
    this.fotoRemover.set(false);
    this.tentouSalvar.set(false);
    this.liberarPreview();
  }

  fecharSeletorPais(evento: Event): void {
    if (!this.paisAberto()) return;
    evento.stopPropagation();
    this.paisAberto.set(false);
    (evento.currentTarget as HTMLElement).querySelector('button')?.focus();
  }

  saiuDoSeletor(evento: FocusEvent, seletor: 'pais' | 'nacionalidade'): void {
    const origem = evento.currentTarget as HTMLElement;
    if (origem.contains(evento.relatedTarget as Node | null)) return;
    (seletor === 'pais' ? this.paisAberto : this.nacAberto).set(false);
  }

  /** Tour guiado da tela (driver.js). */
  iniciarTour(): void {
    this.tour.iniciar(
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
            title: 'Filtro por status',
            description:
              'Use <b>Ativos</b> para consultar os hóspedes ativos ou <b>Todos</b> para incluir os inativos.',
            side: 'bottom',
          },
        },
        {
          element: '#tour-novo',
          popover: {
            title: 'Cadastrar novo hóspede',
            description:
              'Clique aqui para cadastrar um cliente. O formulário abre na parte inferior da tela.',
            side: 'bottom',
            onNextClick: () => {
              this.abrirForm();
              setTimeout(() => this.tour.avancar(), 420);
            },
          },
        },
        {
          element: '.cdk-dialog-container:has(#cliente-form)',
          popover: {
            title: 'Painel de cadastro',
            description:
              'Preencha os dados do hóspede neste painel. Campos com <b>*</b> são obrigatórios ' +
              'e CPF, telefone e CEP ganham formatação automática ao digitar. ' +
              'Clique em <b>Cadastrar cliente</b> no rodapé para concluir.',
            side: 'top',
            onNextClick: () => {
              this.fecharModal();
              setTimeout(() => this.tour.avancar(), 120);
            },
            onPrevClick: () => {
              this.fecharModal();
              this.tour.voltar();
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
          element: '.ag-row .dg-st',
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
          element: '#tour-tabela .dg-acao[title="Editar"]',
          skipMissingElement: true,
          popover: {
            title: 'Ações do cliente',
            description:
              'Use <b>Editar</b> para atualizar os dados e <b>FNRH</b> para abrir os documentos. ' +
              'As opções de anonimizar, arquivar e excluir ficam em <b>Mais ações</b>.',
            side: 'left',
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
        if (this.modalAberto()) this.fecharModal();
      },
    );
  }

  abrirForm(cliente?: Cliente): void {
    this.limparLeituraIdentidade();
    const revisao = ++this.revisaoFoto;
    this.preparandoFoto.set(false);
    this.editando.set(cliente ?? null);
    this.form.controls.cpf.setValidators(cliente?.internacional ? null : Validators.required);
    this.form.controls.cpf.updateValueAndValidity({ emitEvent: false });
    this.fotoPendente.set(null);
    this.fotoRemover.set(false);
    this.tentouSalvar.set(false);
    this.paisAberto.set(false);
    this.paisBusca.setValue('');
    this.nacAberto.set(false);
    this.nacIdx.set(-1);
    this.cepBuscando.set(false);
    this.cepErro.set(false);
    this.ultimoCep = '';
    if (!this.paises().length) {
      this.geo.listarPaises().subscribe({
        next: (l) => this.paises.set(l),
        error: () => {},
      });
    }
    if (!this.estados().length) {
      this.geo.listarEstados().subscribe({
        next: (l) => this.estados.set(l),
        error: () => {},
      });
    }
    this.liberarPreview();
    if (cliente?.tem_foto) {
      this.clientesApi.fotoCliente(cliente.id).pipe(takeUntilDestroyed(this.destroyRef)).subscribe({
        next: (b) => {
          if (revisao === this.revisaoFoto) this.definirPreview(URL.createObjectURL(b));
        },
        error: () => {},
      });
    }
    this.form.reset({
      nome: cliente?.nome ?? '',
      cpf: cliente?.cpf ?? '',
      data_nascimento: cliente?.data_nascimento ?? '',
      email: cliente?.email ?? '',
      telefone: cliente?.telefone ?? '',
      estado: cliente?.estado ?? '',
      cidade: cliente?.cidade ?? '',
      nacionalidade: cliente ? (cliente.nacionalidade ?? '') : 'Brasileira',
      naturalidade: cliente?.naturalidade ?? '',
      profissao: cliente?.profissao ?? '',
      logradouro: cliente?.logradouro ?? '',
      numero: cliente?.numero ?? '',
      complemento: cliente?.complemento ?? '',
      bairro: cliente?.bairro ?? '',
      cep: cliente?.cep ?? '',
      pais: cliente ? (cliente.pais ?? '') : 'Brasil',
    });
    this.modalAberto.set(true);
  }

  protected salvarProvisorio(): void {
    if (!this.somenteCadastro() || this.editando() || this.salvandoCadastro() ||
        this.preparandoFoto() || this.lendoIdentidade()) return;
    const nome = this.form.controls.nome.value.trim();
    if (!nome || [...nome].length > 150) {
      this.notify.aviso('Informe o nome do hóspede (até 150 caracteres).');
      return;
    }
    this.salvandoCadastro.set(true);
    this.clientesApi.criarClienteProvisorio(nome)
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: cliente => {
          this.salvandoCadastro.set(false);
          this.notify.ok('Cadastro provisório salvo. Confira as datas e o quarto.');
          this.encaminharCadastro(cliente);
        },
        error: erro => {
          this.salvandoCadastro.set(false);
          this.notify.erro(erro);
        },
      });
  }

  salvar(abrirReserva = false): void {
    if (this.preparandoFoto() || this.salvandoCadastro() || this.lendoIdentidade()) return;
    const rg = this.rgLido();
    if (rg && (!/^(?=(?:.*\d){5})[\d.\s-]{5,17}[\dX]$/i.test(rg.numero.trim()))) {
      this.mensagemIdentidade.set('Corrija o número do RG ou remova o documento antes de salvar.');
      document.getElementById('cli-rg-lido')?.focus();
      return;
    }
    if (this.form.invalid) {
      this.tentouSalvar.set(true);
      this.form.markAllAsTouched();
      const campo = document.querySelector<HTMLElement>(
        '#cliente-form input.ng-invalid, #cliente-form app-date.ng-invalid input',
      );
      campo?.focus();
      return;
    }
    const v = this.form.getRawValue();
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
      version: this.editando()?.version,
    };
    const cliente = this.editando();
    const op = cliente
      ? this.clientesApi.atualizarCliente(cliente.id, input)
      : this.clientesApi.criarCliente(input);
    this.salvandoCadastro.set(true);
    op.subscribe({
      next: (salvo) => {
        const continuar = () => this.persistirFoto(salvo, cliente, abrirReserva && !cliente);
        if (!cliente && rg) {
          this.clientesApi.criarDocumento(salvo.id, { ...rg, numero: rg.numero.trim() })
            .pipe(timeout({ first: 12000 }), takeUntilDestroyed(this.destroyRef)).subscribe({
              next: continuar,
              error: () => {
                this.notify.aviso('Cliente cadastrado, mas o RG não foi confirmado. Confira em Documentos.');
                continuar();
              },
            });
        } else continuar();
      },
      error: (e) => {
        this.salvandoCadastro.set(false);
        if (marcarCpfJaCadastrado(e, this.form.controls.cpf, input.cpf)) {
          document.getElementById('cli-cpf')?.focus();
        } else {
          this.notify.erro(e);
        }
      },
    });
  }

  /** Campo inválido que já foi tocado ou após tentativa de salvar. */
  invalido(campo: string): boolean {
    const c = this.form.get(campo);
    return !!c && c.invalid && (c.touched || this.tentouSalvar());
  }

  // -- máscaras de digitação -------------------------------------------------

  mascaraCpf(e: Event): void {
    const el = e.target as HTMLInputElement;
    const d = el.value.replace(/\D/g, '').slice(0, 11);
    let v = d;
    if (d.length > 9) v = d.replace(/(\d{3})(\d{3})(\d{3})(\d{0,2})/, '$1.$2.$3-$4');
    else if (d.length > 6) v = d.replace(/(\d{3})(\d{3})(\d{0,3})/, '$1.$2.$3');
    else if (d.length > 3) v = d.replace(/(\d{3})(\d{0,3})/, '$1.$2');
    this.form.controls.cpf.setValue(v, { emitEvent: false });
  }

  mascaraTelefone(e: Event): void {
    const el = e.target as HTMLInputElement;
    const d = el.value.replace(/\D/g, '').slice(0, 11);
    let v = d;
    if (d.length > 10) v = d.replace(/(\d{2})(\d{5})(\d{0,4})/, '($1) $2-$3');
    else if (d.length > 6) v = d.replace(/(\d{2})(\d{4})(\d{0,4})/, '($1) $2-$3');
    else if (d.length > 2) v = d.replace(/(\d{2})(\d{0,5})/, '($1) $2');
    else if (d.length > 0) v = `(${d}`;
    this.form.controls.telefone.setValue(v, { emitEvent: false });
  }

  mascaraCep(e: Event): void {
    const el = e.target as HTMLInputElement;
    const d = el.value.replace(/\D/g, '').slice(0, 8);
    const v = d.length > 5 ? d.replace(/(\d{5})(\d{0,3})/, '$1-$2') : d;
    this.form.controls.cep.setValue(v, { emitEvent: false });
    if (d.length === 8) this.buscarCep(d);
    else this.ultimoCep = '';
  }

  /** CEP completo -> ViaCEP preenche endereço; falhas ficam manuais. */
  private buscarCep(digitos: string): void {
    if (digitos === this.ultimoCep) return;
    this.ultimoCep = digitos;
    const req = ++this.cepReq;
    this.cepBuscando.set(true);
    this.cepErro.set(false);
    this.geo.buscarCep(digitos).subscribe({
      next: (r) => {
        if (req !== this.cepReq) return;
        this.cepBuscando.set(false);
        if (r?.erro || !r?.localidade) {
          this.cepErro.set(true);
          return;
        }
        this.form.patchValue({
          logradouro: r.logradouro || this.form.controls.logradouro.value,
          bairro: r.bairro || this.form.controls.bairro.value,
          cidade: r.localidade || this.form.controls.cidade.value,
          estado: r.uf || this.form.controls.estado.value,
          pais: this.form.controls.pais.value || 'Brasil',
        });
        document.getElementById('cli-num')?.focus();
      },
      error: () => {
        if (req === this.cepReq) this.cepBuscando.set(false);
      },
    });
  }

  /** UF válida -> municípios IBGE (cache); inválida/vazia zera o datalist. */
  private carregarMunicipios(uf: string): void {
    const k = (uf ?? '').trim().toUpperCase();
    if (k === this.ufMunicipios) return;
    this.ufMunicipios = k;
    if (!/^[A-Z]{2}$/.test(k)) {
      this.municipios.set([]);
      return;
    }
    this.geo.listarMunicipios(k).subscribe({
      next: (l) => {
        if (this.ufMunicipios === k) this.municipios.set(l);
      },
      error: () => {},
    });
  }

  // -- país (bandeiras + DDI) -----------------------------------------------

  togglePais(): void {
    this.paisAberto.update((v) => !v);
    if (this.paisAberto()) {
      this.paisBusca.setValue('');
      setTimeout(() => {
        const el = document.querySelector<HTMLInputElement>('.pais-busca-wrap input');
        el?.focus();
      });
    }
  }

  selecionarPais(p: PaisGeo): void {
    this.form.controls.pais.setValue(p.nome);
    this.paisAberto.set(false);
    this.paisBusca.setValue('');
  }

  /** Bandeira 40px (retina via srcset 80px) do CDN público flagcdn. */
  bandeira(cca2: string, w = 40): string {
    return `https://flagcdn.com/w${w}/${cca2.toLowerCase()}.png`;
  }

  // -- nacionalidade: dropdown filtrável ------------------------------------

  abrirNac(): void {
    this.nacAberto.set(true);
    this.nacIdx.set(-1);
  }

  selecionarNac(n: string): void {
    this.form.controls.nacionalidade.setValue(n);
    this.nacAberto.set(false);
    this.nacIdx.set(-1);
  }

  teclaNac(e: KeyboardEvent): void {
    const lista = this.nacFiltradas();
    if (e.key === 'Escape' && this.nacAberto() && lista.length) {
      e.stopPropagation();
      this.nacAberto.set(false);
      return;
    }
    if (!this.nacAberto() || !lista.length) {
      if (e.key === 'ArrowDown') this.abrirNac();
      return;
    }
    if (e.key === 'ArrowDown') {
      e.preventDefault();
      this.nacIdx.set(Math.min(this.nacIdx() + 1, lista.length - 1));
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      this.nacIdx.set(Math.max(this.nacIdx() - 1, 0));
    } else if (e.key === 'Enter' && this.nacIdx() >= 0 && this.nacIdx() < lista.length) {
      e.preventDefault();
      this.selecionarNac(lista[this.nacIdx()]);
    }
  }

  // -- foto ---------------------------------------------------------------

  abrirCamera(template: TemplateRef<unknown>, identidade = false): void {
    if (this.cameraRef || this.lendoIdentidade() || this.salvandoCadastro()) return;
    if (identidade) this.statusCameraIdentidade.set('');
    const ref = this.dialog.open(template, {
      ariaLabel: identidade ? 'Ler RG ou CIN' : 'Tirar foto do hóspede',
      ariaModal: true,
      width: 'min(560px, calc(100vw - 24px))',
      maxHeight: 'calc(100dvh - 24px)',
    });
    this.cameraRef = ref;
    ref.closed.subscribe(() => {
      if (this.cameraRef !== ref) return;
      this.cameraRef = undefined;
      if (identidade && this.leituraEmVideo) this.pararLeituraIdentidade();
    });
  }

  protected async preencherPelaIdentidade(imagem: Blob | HTMLVideoElement): Promise<void> {
    if (this.editando() || this.lendoIdentidade() || !this.modalAberto()) return;
    const controle = new AbortController();
    this.leituraIdentidade = controle;
    this.lendoIdentidade.set(true);
    const automatica = imagem instanceof HTMLVideoElement;
    this.leituraEmVideo = automatica;
    if (automatica) this.statusCameraIdentidade.set('Procurando os dados na moldura…');
    else this.mensagemIdentidade.set('Lendo o documento neste navegador…');
    const avisar = (texto: string) => (automatica ? this.statusCameraIdentidade : this.mensagemIdentidade).set(texto);
    try {
      const { lerIdentidade } = await import('./identidade-ocr');
      const dados = await lerIdentidade(imagem, controle.signal);
      if (controle.signal.aborted) return;
      if (!Object.keys(dados).length) {
        avisar('Não encontrei dados legíveis. Enquadre o lado com os dados ou preencha à mão.');
        return;
      }
      const c = this.form.controls;
      const cpfAtual = c.cpf.value.replace(/\D/g, '');
      if ((dados.cpf && cpfAtual && cpfAtual !== dados.cpf) ||
          (dados.nome && c.nome.value.trim() && textoComparavel(c.nome.value) !== textoComparavel(dados.nome))) {
        avisar('O nome ou CPF lido difere do formulário. Confira o documento e corrija os dados à mão.');
        return;
      }
      if (dados.nome && !c.nome.value.trim()) c.nome.setValue(dados.nome);
      if (dados.cpf && !cpfAtual) c.cpf.setValue(this.formatarCpf(dados.cpf));
      if (dados.data_nascimento && !c.data_nascimento.value) c.data_nascimento.setValue(dados.data_nascimento);
      if (dados.naturalidade && !c.naturalidade.value.trim()) c.naturalidade.setValue(dados.naturalidade);
      if (dados.nacionalidade && !c.nacionalidade.value.trim()) c.nacionalidade.setValue(dados.nacionalidade);
      if (dados.documento && !this.rgLido()) this.rgLido.set(dados.documento);
      this.mensagemIdentidade.set('Confira os dados preenchidos. Você pode ler o outro lado ou completar à mão.');
      if (automatica) {
        this.leituraEmVideo = false;
        this.cameraRef?.close();
      }
    } catch {
      if (!controle.signal.aborted) avisar('Não foi possível ler. Evite reflexos, enquadre de novo ou use a captura manual.');
    } finally {
      if (this.leituraIdentidade === controle) {
        this.leituraEmVideo = false;
        this.leituraIdentidade = undefined;
        this.lendoIdentidade.set(false);
      }
    }
  }

  protected ajustarRg(numero: string): void {
    this.rgLido.update((rg) => rg ? { ...rg, numero } : null);
  }

  protected pararLeituraIdentidade(): void {
    this.leituraEmVideo = false;
    this.leituraIdentidade?.abort();
    this.leituraIdentidade = undefined;
    this.lendoIdentidade.set(false);
    this.statusCameraIdentidade.set('');
  }

  private limparLeituraIdentidade(): void {
    this.pararLeituraIdentidade();
    this.mensagemIdentidade.set('');
    this.rgLido.set(null);
  }

  fotoCapturada(blob: Blob): void {
    this.revisaoFoto++;
    this.preparandoFoto.set(false);
    this.definirPendente(blob);
  }

  /** Normaliza qualquer imagem escolhida para JPEG quadrado ≤ 640px. */
  arquivoFoto(ev: Event): void {
    const input = ev.target as HTMLInputElement;
    const file = input.files?.[0];
    input.value = '';
    if (!file) return;
    const revisao = ++this.revisaoFoto;
    this.preparandoFoto.set(true);
    createImageBitmap(file)
      .then((bmp) => {
        const lado = Math.min(bmp.width, bmp.height);
        const sx = (bmp.width - lado) / 2;
        const sy = (bmp.height - lado) / 2;
        const canvas = document.createElement('canvas');
        canvas.width = canvas.height = LADO_FOTO;
        const ctx = canvas.getContext('2d');
        if (!ctx) {
          bmp.close();
          return null;
        }
        ctx.drawImage(bmp, sx, sy, lado, lado, 0, 0, LADO_FOTO, LADO_FOTO);
        bmp.close();
        return new Promise<Blob | null>((r) => canvas.toBlob(r, 'image/jpeg', 0.85));
      })
      .then((blob) => {
        if (revisao !== this.revisaoFoto) return;
        if (blob) this.definirPendente(blob);
        else this.notify.aviso('Não foi possível processar a imagem escolhida.');
      })
      .catch(() => {
        if (revisao === this.revisaoFoto) this.notify.aviso('Não foi possível ler a imagem escolhida.');
      })
      .finally(() => {
        if (revisao === this.revisaoFoto) this.preparandoFoto.set(false);
      });
  }

  removerFoto(): void {
    this.revisaoFoto++;
    this.preparandoFoto.set(false);
    this.fotoPendente.set(null);
    this.liberarPreview();
    if (this.editando()?.tem_foto) this.fotoRemover.set(true);
  }

  private definirPendente(blob: Blob): void {
    this.fotoPendente.set(blob);
    this.fotoRemover.set(false);
    this.definirPreview(URL.createObjectURL(blob));
  }

  /** Envia/remove a foto depois do cadastro salvo (precisa do id). */
  private persistirFoto(salvo: Cliente, anterior: Cliente | null, abrirReserva: boolean): void {
    const pendente = this.fotoPendente();
    const removida = this.fotoRemover();
    const foto$: Observable<unknown> | null = pendente
      ? this.clientesApi.uploadFotoCliente(salvo.id, pendente)
      : removida
        ? this.clientesApi.removerFotoCliente(salvo.id)
        : null;
    if (!foto$) {
      this.finalizarSalvar(salvo, anterior, abrirReserva);
      return;
    }
    foto$.subscribe({
      next: () => {
        this.finalizarSalvar({ ...salvo, tem_foto: !!pendente }, anterior, abrirReserva);
      },
      error: () => {
        if (abrirReserva) {
          this.finalizarSalvar(salvo, anterior, true);
          this.notify.aviso('A foto não foi salva. Você pode adicioná-la depois na ficha do cliente.');
          return;
        }
        this.salvandoCadastro.set(false);
        this.editando.set(salvo);
        this.notify.ok(anterior ? 'Cliente atualizado.' : 'Cliente cadastrado.');
        this.notify.aviso('Não foi possível salvar a foto. Tente salvar novamente.');
        this.carregar();
      },
    });
  }

  private finalizarSalvar(salvo: Cliente, anterior: Cliente | null, abrirReserva: boolean): void {
    this.salvandoCadastro.set(false);
    this.notify.ok(anterior ? 'Cliente atualizado.' : 'Cliente cadastrado.');
    this.fecharModal();
    if (this.somenteCadastro()) {
      this.encaminharCadastro(salvo);
      return;
    }
    // Edição: aplica a entidade retornada direto na página — evita 1 RTT de
    // refetch. Cadastro novo muda o total paginado: refetch ainda é necessário.
    if (anterior) this.items.update((xs) => xs.map((x) => (x.id === salvo.id ? salvo : x)));
    else this.carregar();
    if (abrirReserva) this.clienteParaReserva.set(salvo);
  }

  private definirPreview(url: string | null): void {
    this.liberarPreview();
    this.fotoPreview.set(url);
  }

  private liberarPreview(): void {
    const url = this.fotoPreview();
    if (url) URL.revokeObjectURL(url);
    this.fotoPreview.set(null);
  }
}
