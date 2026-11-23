// Lógica e estado da página /ia — separada da camada de UI (ia.component.ts).
// AI Hub fase 2: chat corporativo com seleção de agente, thread persistente,
// tool calls visíveis, central de aprovações e painel de agentes.
import { HttpErrorResponse } from '@angular/common/http';
import { computed, inject, signal, Directive } from '@angular/core';
import { FormBuilder, Validators } from '@angular/forms';
import { IntegracoesApi } from '@core/api/integracoes.api';
import { NotifyService } from '@core/services/notify.service';
import * as M from '@core/models';

type Aba = 'chat' | 'agentes' | 'aprovacoes';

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
  protected readonly carregandoMsgs = signal(false);
  protected readonly fMsg = this.fb.nonNullable.control('');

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

  constructor() {
    this.carregar();
  }

  carregar() {
    this.api.iaAgentes().subscribe({
      next: (a) => {
        this.agentes.set(a);
        if (!this.agenteId() && a.length) this.agenteId.set(a.find((x) => x.ativo)?.id ?? a[0].id);
      },
      error: (e: HttpErrorResponse) => this.notify.erro(e),
    });
    this.api.iaConversas().subscribe({
      next: (c) => this.conversas.set(c),
      error: () => {},
    });
    this.api.iaTools().subscribe({ next: (t) => this.tools.set(t), error: () => {} });
    this.recarregarAprovacoes();
  }

  // ---- Chat --------------------------------------------------------------

  selecionarConversa(id: number | null) {
    this.conversaId.set(id);
    this.execucao.set(null);
    if (id == null) {
      this.mensagens.set([]);
      return;
    }
    this.carregandoMsgs.set(true);
    this.api.iaMensagens(id).subscribe({
      next: (m) => {
        this.mensagens.set(m);
        this.carregandoMsgs.set(false);
      },
      error: (e: HttpErrorResponse) => {
        this.carregandoMsgs.set(false);
        this.notify.erro(e);
      },
    });
  }

  enterNoTexto(e: Event) {
    if (!(e instanceof KeyboardEvent) || e.shiftKey) return;
    e.preventDefault();
    this.enviar();
  }

  enviar() {
    const texto = this.fMsg.value.trim();
    const id = this.agenteId();
    if (!texto || !id || this.enviando()) return;
    this.enviando.set(true);
    this.fMsg.reset();
    this.api.iaExecutar(id, texto, this.conversaId() ?? undefined).subscribe({
      next: (v) => {
        this.enviando.set(false);
        this.execucao.set(v);
        const cv = v.execucao.idconversa;
        if (cv && cv !== this.conversaId()) {
          this.conversaId.set(cv);
          this.api.iaConversas().subscribe({ next: (c) => this.conversas.set(c) });
        }
        if (cv) this.selecionarConversa(cv);
        if (v.execucao.status === 'falhou') {
          this.notify.erro(v.execucao.erro ?? 'Execução falhou.');
        }
      },
      error: (e: HttpErrorResponse) => {
        this.enviando.set(false);
        this.notify.erro(e);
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
        if (cv) this.selecionarConversa(cv);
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

  // ---- Helpers de template --------------------------------------------------

  rotuloStatus(s: M.IaExecucaoStatus): string {
    return (
      {
        em_andamento: 'Em andamento',
        aguardando_aprovacao: 'Aguardando aprovação',
        concluida: 'Concluída',
        falhou: 'Falhou',
        cancelada: 'Cancelada',
        limite_atingido: 'Limite atingido',
      }[s] ?? s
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
