// Lógica e estado da página /ia — separada da camada de UI (ia.component.ts).
// AI Hub fase 2: chat corporativo com seleção de agente, thread persistente,
// tool calls visíveis, central de aprovações e painel de agentes.
import { HttpErrorResponse } from '@angular/common/http';
import { computed, effect, inject, signal, Directive } from '@angular/core';
import { FormBuilder, Validators } from '@angular/forms';
import { IntegracoesApi } from '@core/api/integracoes.api';
import { NotifyService } from '@core/services/notify.service';
import * as M from '@core/models';

type Aba = 'chat' | 'agentes' | 'aprovacoes' | 'automacoes' | 'conhecimento';

const POLITICAS: { v: M.IaPolitica; r: string }[] = [
  { v: 'nunca', r: 'Nunca aprovar (somente leitura)' },
  { v: 'leitura_livre', r: 'Leitura livre, escrita aprovada' },
  { v: 'sempre', r: 'Sempre pedir aprovação' },
];

@Directive()
export abstract class IaStore {
  private readonly api = inject(IntegracoesApi);
  private readonly notify = inject(NotifyService);
  private readonly fb = inject(FormBuilder);

  protected readonly aba = signal<Aba>('chat');

  // ---- Chat --------------------------------------------------------------
  protected readonly agentes = signal<M.IaAgente[]>([]);
  protected readonly agenteId = signal<number | null>(null);
  protected readonly conversas = signal<M.IaConversa[]>([]);
  protected readonly conversaId = signal<number | null>(null);
  protected readonly mensagens = signal<M.IaMensagem[]>([]);
  /** Última execução — expõe tool calls e aprovação pendente na thread. */
  protected readonly execucao = signal<M.IaExecucaoView | null>(null);
  protected readonly enviando = signal(false);
  // Etapa atual do loop exibida no indicador "pensando" (via SSE).
  protected readonly progresso = signal<string | null>(null);
  protected readonly carregandoMsgs = signal(false);
  protected readonly fMsg = this.fb.nonNullable.control('');
  protected readonly buscaConversas = signal('');
  protected readonly carregandoAgentes = signal(true);
  protected readonly erroAgentes = signal(false);
  protected readonly carregandoConversas = signal(true);
  protected readonly erroConversas = signal(false);
  protected readonly erroMsgs = signal(false);
  private mensagemReq = 0;

  protected readonly conversasVisiveis = computed(() => {
    const busca = this.normalizar(this.buscaConversas().trim());
    return this.conversas().filter((c) =>
      !busca || this.normalizar(c.titulo || 'Conversa sem título').includes(busca),
    );
  });
  protected readonly conversaAtual = computed(() =>
    this.conversas().find((c) => c.id === this.conversaId()) ?? null,
  );

  private normalizar(texto: string): string {
    return texto.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLocaleLowerCase('pt-BR');
  }

  selecionarAgente(id: number) {
    if (this.agentesAtivos().some((agente) => agente.id === id)) this.agenteId.set(id);
  }

  // Mantém a thread colada no fim a cada mensagem/execução/estado de envio.
  // Prompt-kit ScrollButton: auto-scroll só quando o usuário está perto
  // do fim; subiu pra ler → mostra o botão flutuante "ir pro fim".
  protected readonly pertoDoFim = signal(true);

  private readonly rolarAoFim = effect(() => {
    this.mensagens();
    this.execucao();
    this.enviando();
    setTimeout(() => this.rolarFim());
  });

  rolarFim(forcar = false) {
    if (!forcar && !this.pertoDoFim()) return;
    document
      .querySelector<HTMLElement>('.chat .thread')
      ?.scrollTo({ top: 10_000_000, behavior: 'smooth' });
  }

  aoRolar(e: Event) {
    const el = e.target as HTMLElement;
    this.pertoDoFim.set(el.scrollHeight - el.scrollTop - el.clientHeight < 80);
  }

  irProFim() {
    this.pertoDoFim.set(true);
    this.rolarFim(true);
  }

  copiar(texto: string) {
    void navigator.clipboard.writeText(texto).then(
      () => this.notify.ok('Texto copiado.'),
      () => this.notify.erro('Não foi possível copiar o texto.'),
    );
  }

  // ---- Aprovações ----------------------------------------------------------
  protected readonly aprovacoes = signal<M.IaAprovacao[]>([]);
  protected readonly decidindo = signal<number | null>(null);
  protected readonly fMotivo = this.fb.nonNullable.control('');

  // ---- Agentes -------------------------------------------------------------
  protected readonly tools = signal<M.IaToolCatalogo[]>([]);
  protected readonly editando = signal<M.IaAgente | null>(null);
  protected readonly criando = signal(false);
  protected readonly salvando = signal(false);

  protected readonly form = this.fb.nonNullable.group({
    nome: ['', [Validators.required, Validators.minLength(2)]],
    descricao: [''],
    objetivo: [''],
    provedor: ['openai', Validators.required],
    modelo: [''],
    instrucoes: [''],
    politica_aprovacao: this.fb.nonNullable.control<M.IaPolitica>('leitura_livre'),
    ferramentas: this.fb.nonNullable.control<string[]>([]),
    max_passos: [12],
    max_tokens: [8000],
    custo_max_usd: [0.5],
    ativo: [true],
  });

  protected readonly politicas = POLITICAS;
  protected readonly agenteSel = computed(() =>
    this.agentes().find((a) => a.id === this.agenteId()) ?? null,
  );
  protected readonly agentesAtivos = computed(() => this.agentes().filter((a) => a.ativo));

  // ---- Automações ----------------------------------------------------------
  protected readonly automacoes = signal<M.IaAutomacao[]>([]);
  protected readonly autEditando = signal<M.IaAutomacao | null>(null);
  protected readonly autCriando = signal(false);
  protected readonly autSalvando = signal(false);
  protected readonly autDisparando = signal<number | null>(null);
  /** Histórico de execuções da automação selecionada no painel. */
  protected readonly autHistorico = signal<M.IaExecucao[]>([]);
  protected readonly autHistoricoDe = signal<number | null>(null);

  protected readonly formAut = this.fb.nonNullable.group({
    nome: ['', [Validators.required, Validators.minLength(2)]],
    descricao: [''],
    idagente: [0, [Validators.required, Validators.min(1)]],
    gatilho: this.fb.nonNullable.control<M.IaGatilho>('manual'),
    intervalo_min: [60],
    hora: ['07:00'],
    instrucao: ['', Validators.required],
    notificar: [true],
    ativo: [false],
  });

  protected readonly agenteNome = (id: number) =>
    this.agentes().find((a) => a.id === id)?.nome ?? `#${id}`;

  // ---- Conhecimento ---------------------------------------------------------
  protected readonly documentos = signal<M.IaDocumento[]>([]);
  protected readonly docEditando = signal<M.IaDocumento | null>(null);
  protected readonly docCriando = signal(false);
  protected readonly docSalvando = signal(false);
  protected readonly fDocBusca = this.fb.nonNullable.control('');
  protected readonly hits = signal<M.IaDocumentoHit[]>([]);
  protected readonly buscando = signal(false);

  protected readonly formDoc = this.fb.nonNullable.group({
    titulo: ['', [Validators.required, Validators.minLength(3)]],
    conteudo: ['', [Validators.required, Validators.minLength(10)]],
    ativo: [true],
  });

  constructor() {
    this.carregar();
  }

  carregar() {
    this.recarregarAgentes();
    this.recarregarConversas();
    this.api.iaTools().subscribe({ next: (t) => this.tools.set(t), error: () => {} });
    this.api.iaAutomacoes().subscribe({ next: (a) => this.automacoes.set(a), error: () => {} });
    this.recarregarDocumentos();
    this.recarregarAprovacoes();
  }

  // ---- Chat --------------------------------------------------------------

  recarregarAgentes() {
    this.carregandoAgentes.set(true);
    this.erroAgentes.set(false);
    this.api.iaAgentes().subscribe({
      next: (agentes) => {
        this.agentes.set(agentes);
        if (!this.agentesAtivos().some((agente) => agente.id === this.agenteId())) {
          this.agenteId.set(this.agentesAtivos()[0]?.id ?? null);
        }
        this.carregandoAgentes.set(false);
      },
      error: () => {
        this.carregandoAgentes.set(false);
        this.erroAgentes.set(true);
      },
    });
  }

  recarregarConversas() {
    this.erroConversas.set(false);
    this.carregandoConversas.set(true);
    this.api.iaConversas().subscribe({
      next: (conversas) => {
        this.conversas.set(conversas);
        this.carregandoConversas.set(false);
      },
      error: () => {
        this.carregandoConversas.set(false);
        this.erroConversas.set(true);
      },
    });
  }

  selecionarConversa(id: number | null, preservarExecucao = false) {
    if (this.enviando()) return;
    const req = ++this.mensagemReq;
    this.pertoDoFim.set(true);
    this.erroMsgs.set(false);
    const mudou = id !== this.conversaId();
    this.conversaId.set(id);
    if (!preservarExecucao) this.execucao.set(null);
    if (mudou || id == null) this.mensagens.set([]);
    if (id == null) {
      this.carregandoMsgs.set(false);
      return;
    }
    this.carregandoMsgs.set(true);
    this.api.iaMensagens(id).subscribe({
      next: (m) => {
        if (req !== this.mensagemReq) return;
        this.mensagens.set(m);
        this.carregandoMsgs.set(false);
      },
      error: () => {
        if (req !== this.mensagemReq) return;
        this.carregandoMsgs.set(false);
        this.erroMsgs.set(true);
      },
    });
  }

  enterNoTexto(e: Event) {
    if (!(e instanceof KeyboardEvent) || e.shiftKey || e.isComposing) return;
    e.preventDefault();
    this.enviar();
  }

  usarSugestao(texto: string) {
    this.fMsg.setValue(texto);
  }

  enviarPeloFormulario(evento: Event) {
    evento.preventDefault();
    this.enviar();
  }

  enviar() {
    const texto = this.fMsg.value.trim();
    const id = this.agenteId();
    if (
      !texto || !id || !this.agenteSel()?.ativo || this.erroAgentes() || this.enviando() ||
      this.carregandoMsgs() || this.erroMsgs() || this.execucao()?.execucao.status === 'aguardando_aprovacao'
    ) return;
    this.enviando.set(true);
    this.pertoDoFim.set(true);
    this.fMsg.reset();
    // Echo otimista: a pergunta aparece na hora, sem esperar a ida e volta.
    this.mensagens.update((ms) => [
      ...ms,
      {
        id: -Date.now(),
        idconversa: this.conversaId() ?? 0,
        papel: 'user',
        conteudo: texto,
        tool_call: null,
        tokens: null,
        criado_em: new Date().toISOString(),
      },
    ]);
    this.progresso.set('Conectando…');
    let finalizado = false;
    let erroStream: string | null = null;
    const recuperarRascunho = (mensagem: unknown) => {
      this.enviando.set(false);
      this.progresso.set(null);
      this.mensagens.update((ms) => ms.filter((m) => m.id > 0));
      if (!this.fMsg.value.trim()) this.fMsg.setValue(texto);
      this.notify.erro(mensagem);
    };
    this.api.iaExecutarStream(id, texto, this.conversaId() ?? undefined).subscribe({
      next: (ev) => {
        switch (ev.tipo) {
          case 'gerando':
            this.progresso.set('Pensando…');
            break;
          case 'tool_inicio':
            this.progresso.set(`Executando ${ev.nome}…`);
            break;
          case 'tool_fim':
            this.progresso.set('Pensando…');
            break;
          case 'final': {
            finalizado = true;
            const v = ev.view;
            this.enviando.set(false);
            this.progresso.set(null);
            this.execucao.set(v);
            const cv = v.execucao.idconversa;
            if (cv) {
              this.selecionarConversa(cv, true);
              this.recarregarConversas();
            }
            if (v.execucao.status === 'falhou') {
              this.notify.erro(v.execucao.erro ?? 'Execução falhou.');
            }
            break;
          }
          case 'erro':
            erroStream = ev.erro;
            break;
        }
      },
      error: (e: unknown) => {
        if (!finalizado) recuperarRascunho(e);
      },
      complete: () => {
        if (!finalizado) recuperarRascunho(erroStream ?? 'A resposta foi interrompida. Seu rascunho foi mantido.');
      },
    });
  }

  // ---- Aprovações ----------------------------------------------------------

  recarregarAprovacoes() {
    this.api.iaAprovacoes('pendente').subscribe({
      next: (a) => this.aprovacoes.set(a),
      error: () => {},
    });
  }

  decidir(id: number, aprovar: boolean) {
    if (this.decidindo() != null) return;
    this.decidindo.set(id);
    this.api.iaDecidir(id, { aprovar, motivo: this.fMotivo.value.trim() || undefined }).subscribe({
      next: (v) => {
        this.decidindo.set(null);
        this.fMotivo.reset();
        this.execucao.set(v);
        this.recarregarAprovacoes();
        const cv = v.execucao.idconversa;
        if (cv) this.selecionarConversa(cv, true);
        this.notify.ok(aprovar ? 'Ação aprovada e executada.' : 'Ação recusada.');
      },
      error: (e: HttpErrorResponse) => {
        this.decidindo.set(null);
        this.notify.erro(e);
      },
    });
  }

  // ---- Agentes -------------------------------------------------------------

  novoAgente() {
    this.criando.set(true);
    this.editando.set(null);
    this.form.reset({
      nome: '',
      descricao: '',
      objetivo: '',
      provedor: 'openai',
      modelo: '',
      instrucoes: '',
      politica_aprovacao: 'leitura_livre',
      ferramentas: [],
      max_passos: 12,
      max_tokens: 8000,
      custo_max_usd: 0.5,
      ativo: true,
    });
  }

  editar(a: M.IaAgente) {
    this.criando.set(false);
    this.editando.set(a);
    this.form.reset({
      nome: a.nome,
      descricao: a.descricao,
      objetivo: a.objetivo,
      provedor: a.provedor,
      modelo: a.modelo,
      instrucoes: a.instrucoes,
      politica_aprovacao: a.politica_aprovacao,
      ferramentas: [...a.ferramentas],
      max_passos: a.limites.max_passos ?? 12,
      max_tokens: a.limites.max_tokens ?? 8000,
      custo_max_usd: a.limites.custo_max_usd ?? 0.5,
      ativo: a.ativo,
    });
  }

  cancelarEdicao() {
    this.criando.set(false);
    this.editando.set(null);
  }

  alternarFerramenta(nome: string) {
    const cur = this.form.controls.ferramentas.value;
    this.form.controls.ferramentas.setValue(
      cur.includes(nome) ? cur.filter((t) => t !== nome) : [...cur, nome],
    );
  }

  salvarAgente() {
    if (this.form.invalid || this.salvando()) return;
    const v = this.form.getRawValue();
    const input: M.IaAgenteInput = {
      nome: v.nome,
      descricao: v.descricao,
      objetivo: v.objetivo,
      provedor: v.provedor,
      modelo: v.modelo,
      instrucoes: v.instrucoes,
      ferramentas: v.ferramentas,
      limites: {
        max_passos: v.max_passos,
        max_tokens: v.max_tokens,
        custo_max_usd: v.custo_max_usd,
      },
      politica_aprovacao: v.politica_aprovacao,
      ativo: v.ativo,
    };
    this.salvando.set(true);
    const alvo = this.editando();
    const req = alvo ? this.api.iaAgenteAtualizar(alvo.id, input) : this.api.iaAgenteCriar(input);
    req.subscribe({
      next: (a) => {
        this.salvando.set(false);
        this.agentes.update((l) => {
          const i = l.findIndex((x) => x.id === a.id);
          return i >= 0 ? l.map((x) => (x.id === a.id ? a : x)) : [a, ...l];
        });
        this.cancelarEdicao();
        this.notify.ok(alvo ? 'Agente atualizado.' : 'Agente criado.');
      },
      error: (e: HttpErrorResponse) => {
        this.salvando.set(false);
        this.notify.erro(e);
      },
    });
  }

  alternarAtivo(a: M.IaAgente) {
    this.api.iaAgenteAtivacao(a.id, !a.ativo).subscribe({
      next: (r) => {
        this.agentes.update((l) => l.map((x) => (x.id === r.id ? r : x)));
        this.notify.ok(r.ativo ? 'Agente habilitado.' : 'Agente desabilitado.');
      },
      error: (e: HttpErrorResponse) => this.notify.erro(e),
    });
  }

  // ---- Automações ----------------------------------------------------------

  novaAutomacao() {
    this.autCriando.set(true);
    this.autEditando.set(null);
    this.formAut.reset({
      nome: '',
      descricao: '',
      idagente: this.agentesAtivos()[0]?.id ?? 0,
      gatilho: 'manual',
      intervalo_min: 60,
      hora: '07:00',
      instrucao: '',
      notificar: true,
      ativo: false,
    });
  }

  editarAutomacao(a: M.IaAutomacao) {
    this.autCriando.set(false);
    this.autEditando.set(a);
    this.formAut.reset({
      nome: a.nome,
      descricao: a.descricao,
      idagente: a.idagente,
      gatilho: a.gatilho,
      intervalo_min: a.config.intervalo_min ?? 60,
      hora: a.config.hora ?? '07:00',
      instrucao: a.instrucao,
      notificar: a.notificar,
      ativo: a.ativo,
    });
  }

  cancelarAutomacao() {
    this.autCriando.set(false);
    this.autEditando.set(null);
  }

  private recarregarAutomacoes() {
    this.api.iaAutomacoes().subscribe({ next: (a) => this.automacoes.set(a) });
  }

  salvarAutomacao() {
    if (this.formAut.invalid || this.autSalvando()) return;
    const v = this.formAut.getRawValue();
    const config: Record<string, unknown> =
      v.gatilho === 'intervalo'
        ? { intervalo_min: v.intervalo_min }
        : v.gatilho === 'diaria'
          ? { hora: v.hora }
          : {};
    const input: M.IaAutomacaoInput = {
      nome: v.nome,
      descricao: v.descricao,
      idagente: v.idagente,
      gatilho: v.gatilho,
      config,
      instrucao: v.instrucao,
      notificar: v.notificar,
      ativo: v.ativo,
    };
    this.autSalvando.set(true);
    const alvo = this.autEditando();
    const req = alvo
      ? this.api.iaAutomacaoAtualizar(alvo.id, input)
      : this.api.iaAutomacaoCriar(input);
    req.subscribe({
      next: () => {
        this.autSalvando.set(false);
        this.cancelarAutomacao();
        this.recarregarAutomacoes();
        this.notify.ok(alvo ? 'Automação atualizada.' : 'Automação criada.');
      },
      error: (e: HttpErrorResponse) => {
        this.autSalvando.set(false);
        this.notify.erro(e);
      },
    });
  }

  alternarAutomacao(a: M.IaAutomacao) {
    this.api.iaAutomacaoAtivacao(a.id, !a.ativo).subscribe({
      next: () => {
        this.recarregarAutomacoes();
        this.notify.ok(a.ativo ? 'Automação desativada.' : 'Automação ativada.');
      },
      error: (e: HttpErrorResponse) => this.notify.erro(e),
    });
  }

  dispararAutomacao(a: M.IaAutomacao) {
    if (this.autDisparando() != null) return;
    this.autDisparando.set(a.id);
    this.api.iaAutomacaoDisparar(a.id).subscribe({
      next: (v) => {
        this.autDisparando.set(null);
        this.recarregarAutomacoes();
        this.execucao.set(v);
        this.notify.ok(`Disparada — ${this.rotuloStatus(v.execucao.status)}.`);
        if (this.autHistoricoDe() === a.id) this.historicoAutomacao(a);
      },
      error: (e: HttpErrorResponse) => {
        this.autDisparando.set(null);
        this.notify.erro(e);
      },
    });
  }

  historicoAutomacao(a: M.IaAutomacao) {
    this.autHistoricoDe.set(this.autHistoricoDe() === a.id ? null : a.id);
    if (this.autHistoricoDe() == null) {
      this.autHistorico.set([]);
      return;
    }
    this.api.iaExecucoes(undefined, a.id).subscribe({
      next: (e) => this.autHistorico.set(e),
      error: () => {},
    });
  }

  gatilhoDescricao(a: M.IaAutomacao): string {
    if (a.gatilho === 'intervalo') return `a cada ${a.config.intervalo_min ?? 60} min`;
    if (a.gatilho === 'diaria') return `diariamente às ${a.config.hora ?? '07:00'}`;
    return 'manual';
  }

  // ---- Conhecimento ----------------------------------------------------------

  private recarregarDocumentos() {
    this.api.iaDocumentos().subscribe({ next: (d) => this.documentos.set(d), error: () => {} });
  }

  novoDocumento() {
    this.docCriando.set(true);
    this.docEditando.set(null);
    this.formDoc.reset({ titulo: '', conteudo: '', ativo: true });
  }

  editarDocumento(d: M.IaDocumento) {
    this.docCriando.set(false);
    this.docEditando.set(d);
    this.formDoc.reset({ titulo: d.titulo, conteudo: d.conteudo, ativo: d.ativo });
  }

  cancelarDocumento() {
    this.docCriando.set(false);
    this.docEditando.set(null);
  }

  salvarDocumento() {
    if (this.formDoc.invalid || this.docSalvando()) return;
    const v = this.formDoc.getRawValue();
    const input: M.IaDocumentoInput = {
      titulo: v.titulo,
      conteudo: v.conteudo,
      ativo: v.ativo,
    };
    this.docSalvando.set(true);
    const alvo = this.docEditando();
    const req = alvo
      ? this.api.iaDocumentoAtualizar(alvo.id, input)
      : this.api.iaDocumentoCriar(input);
    req.subscribe({
      next: () => {
        this.docSalvando.set(false);
        this.cancelarDocumento();
        this.recarregarDocumentos();
        this.notify.ok(alvo ? 'Documento atualizado.' : 'Documento criado.');
      },
      error: (e: HttpErrorResponse) => {
        this.docSalvando.set(false);
        this.notify.erro(e);
      },
    });
  }

  alternarDocumento(d: M.IaDocumento) {
    this.api.iaDocumentoAtivacao(d.id, !d.ativo).subscribe({
      next: () => {
        this.recarregarDocumentos();
        this.notify.ok(d.ativo ? 'Removido da busca.' : 'Documento ativado.');
      },
      error: (e: HttpErrorResponse) => this.notify.erro(e),
    });
  }

  testarBusca() {
    const q = this.fDocBusca.value.trim();
    if (q.length < 2 || this.buscando()) return;
    this.buscando.set(true);
    this.api.iaConhecimentoBuscar(q).subscribe({
      next: (h) => {
        this.hits.set(h);
        this.buscando.set(false);
      },
      error: (e: HttpErrorResponse) => {
        this.buscando.set(false);
        this.notify.erro(e);
      },
    });
  }

  // ---- Helpers de template --------------------------------------------------

  rotuloStatus(s: string | null): string {
    return (
      {
        em_andamento: 'Em andamento',
        aguardando_aprovacao: 'Aguardando aprovação',
        concluida: 'Concluída',
        falhou: 'Falhou',
        cancelada: 'Cancelada',
        limite_atingido: 'Limite atingido',
      }[s ?? ''] ?? s ?? ''
    );
  }

  riscoLabel(r: string): string {
    return (
      {
        read_only: 'Leitura',
        low_risk_write: 'Escrita leve',
        sensitive_write: 'Escrita sensível',
        financial: 'Financeiro',
        destructive: 'Destrutivo',
        external_communication: 'Comunicação externa',
      }[r] ?? r
    );
  }

  json(v: unknown): string {
    return JSON.stringify(v, null, 2);
  }

}
