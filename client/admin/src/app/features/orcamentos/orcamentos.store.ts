// Lógica e estado de orçamentos — proposta de hospedagem consultiva.
// Separação UI×lógica: o componente herda os membros deste store.
// Regra central: orçamento NUNCA bloqueia inventário — a verificação
// de vagas por categoria é leitura pura e o preço é snapshot.

import { OnInit, computed, inject, signal, Directive } from '@angular/core';
import { AcomodacoesApi } from '@core/api/acomodacoes.api';
import { OrcamentosApi } from '@core/api/orcamentos.api';
import { NotifyService } from '../../core/services/notify.service';
import {
  DisponibilidadeCategoria,
  Orcamento,
  OrcamentoInput,
  OrcamentoItemInput,
  OrcamentoModoPreco,
  OrcamentoStatus,
  TipoAcomodacao,
} from '@core/models';

interface Linha {
  tipo_acomodacao_id: number | null;
  ocupacao: string;
  quantidade: number;
  pessoas: number;
}

export const STATUS_ROTULO: Record<OrcamentoStatus, string> = {
  rascunho: 'Rascunho',
  enviado: 'Enviado',
  aceito: 'Aceito',
  expirado: 'Expirado',
  cancelado: 'Cancelado',
};

const OCUPACOES = ['casal', 'duplo', 'triplo', 'quádruplo', 'quíntuplo'];

const CONDICAO_PADRAO =
  'Valor válido para o grupo na configuração apresentada, sem exclusividade da pousada. ' +
  'Forma de pagamento e condições de cancelamento a combinar.';

@Directive()
export abstract class OrcamentosStore implements OnInit {
  private readonly api = inject(OrcamentosApi);
  private readonly acomApi = inject(AcomodacoesApi);
  private readonly notify = inject(NotifyService);

  // ---------- Catálogo ----------
  readonly tipos = signal<TipoAcomodacao[]>([]);
  readonly ocupacoes = OCUPACOES;

  // ---------- Formulário ----------
  readonly titulo = signal('');
  readonly destinatario = signal('');
  readonly inicio = signal(this.iso(this.hoje(7)));
  readonly fim = signal(this.iso(this.hoje(12)));
  readonly pavimento = signal('');
  readonly validoAte = signal(this.iso(this.hoje(2)));
  readonly modoPreco = signal<OrcamentoModoPreco>('pessoa_noite');
  readonly valorUnitario = signal<number | null>(null);
  readonly incluiCafe = signal(true);
  readonly notaAcomodacoes = signal('');
  readonly condicoes = signal(CONDICAO_PADRAO);
  readonly linhas = signal<Linha[]>([this.linhaVazia()]);

  // ---------- Cotação (read-only) ----------
  readonly verificando = signal(false);
  readonly verificacao = signal<DisponibilidadeCategoria[]>([]);
  /** tipo_id → vagas livres no período (depois da última verificação). */
  readonly livres = signal<Record<number, number>>({});

  // ---------- Lista ----------
  readonly lista = signal<Orcamento[]>([]);
  readonly carregandoLista = signal(true);
  readonly salvando = signal(false);
  readonly baixandoId = signal(0);

  readonly rotulos = STATUS_ROTULO;

  // ---------- Derivados ----------
  readonly noites = computed(() => {
    const d = Date.parse(this.fim()) - Date.parse(this.inicio());
    return Number.isFinite(d) && d > 0 ? Math.round(d / 86_400_000) : 0;
  });
  readonly hospedesTotal = computed(() =>
    this.linhas().reduce((s, l) => s + (l.pessoas || 0), 0),
  );
  readonly quartosTotal = computed(() =>
    this.linhas().reduce((s, l) => s + (l.quantidade || 0), 0),
  );
  readonly total = computed(() => {
    const v = this.valorUnitario() ?? 0;
    const base =
      this.modoPreco() === 'quarto_noite' ? this.quartosTotal() : this.hospedesTotal();
    return v * this.noites() * base;
  });
  readonly linhasValidas = computed(() =>
    this.linhas().filter((l) => l.tipo_acomodacao_id && l.quantidade > 0 && l.pessoas > 0),
  );
  readonly podeSalvar = computed(
    () =>
      this.titulo().trim().length > 0 &&
      this.noites() > 0 &&
      this.linhasValidas().length > 0 &&
      (this.valorUnitario() ?? 0) > 0,
  );
  readonly faltamVagas = computed(() => this.verificacao().some((v) => !v.atende));

  ngOnInit(): void {
    this.acomApi.listarTipos(true).subscribe({
      next: (t) => this.tipos.set(t),
      error: (e) => this.notify.erro(e),
    });
    this.carregarLista();
  }

  // ---------- Linhas de acomodação ----------
  adicionarLinha(): void {
    this.linhas.update((ls) => [...ls, this.linhaVazia()]);
  }

  removerLinha(i: number): void {
    this.linhas.update((ls) => (ls.length > 1 ? ls.filter((_, x) => x !== i) : ls));
  }

  atualizarLinha(i: number, patch: Partial<Linha>): void {
    this.linhas.update((ls) => ls.map((l, x) => (x === i ? { ...l, ...patch } : l)));
  }

  /** Sugere pessoas pela ocupação escolhida (triplo→3) se ainda vazia. */
  ocupacaoMudou(i: number, ocupacao: string): void {
    const mapa: Record<string, number> = {
      casal: 2,
      duplo: 2,
      triplo: 3,
      'quádruplo': 4,
      'quíntuplo': 5,
    };
    const l = this.linhas()[i];
    const pessoas = l.pessoas > 0 ? l.pessoas : l.quantidade * (mapa[ocupacao] ?? 0);
    this.atualizarLinha(i, { ocupacao, pessoas });
  }

  nomeTipo(id: number | null): string {
    return this.tipos().find((t) => t.id === id)?.nome ?? '';
  }

  vagasLivres(id: number | null): number | null {
    if (id === null || !(id in this.livres())) return null;
    return this.livres()[id];
  }

  // ---------- Ações ----------
  /** Verificação de vagas — leitura pura, nunca reserva. */
  verificar(): void {
    if (this.noites() <= 0) {
      this.notify.aviso('Informe entrada e saída válidas.');
      return;
    }
    const itens = this.linhasValidas()
      .filter((l) => l.tipo_acomodacao_id !== null)
      .map((l) => ({ tipo_acomodacao_id: l.tipo_acomodacao_id!, quantidade: l.quantidade }));
    this.verificando.set(true);
    this.api.cotacao({ inicio: this.inicio(), fim: this.fim(), itens }).subscribe({
      next: (r) => {
        this.verificando.set(false);
        this.verificacao.set(r.verificacao);
        const mapa: Record<number, number> = {};
        for (const c of r.categorias_livres) mapa[c.tipo_acomodacao_id] = c.livres;
        this.livres.set(mapa);
        if (r.verificacao.length > 0) {
          const faltam = r.verificacao.filter((v) => !v.atende).length;
          if (faltam > 0) {
            this.notify.aviso(`${faltam} categoria(s) sem vagas suficientes no período.`);
          } else {
            this.notify.ok('Disponibilidade confirmada para o período.');
          }
        }
      },
      error: (e) => {
        this.verificando.set(false);
        this.notify.erro(e);
      },
    });
  }

  salvarEGerarPdf(): void {
    if (!this.podeSalvar() || this.salvando()) return;
    const input = this.montarInput();
    this.salvando.set(true);
    this.api.criar(input).subscribe({
      next: (o) => {
        this.salvando.set(false);
        this.notify.ok(`Orçamento Nº ${o.numero} criado.`);
        this.baixarPdf(o);
        this.novoOrcamento();
        this.carregarLista();
      },
      error: (e) => {
        this.salvando.set(false);
        this.notify.erro(e);
      },
    });
  }

  baixarPdf(o: Orcamento): void {
    if (this.baixandoId()) return;
    this.baixandoId.set(o.id);
    this.api.pdf(o.id).subscribe({
      next: (blob) => {
        this.baixandoId.set(0);
        const url = URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = url;
        a.download = `orcamento-${o.numero}-${this.slug(o.titulo)}.pdf`;
        a.click();
        setTimeout(() => URL.revokeObjectURL(url), 60_000);
      },
      error: (e) => {
        this.baixandoId.set(0);
        this.notify.erro(e);
      },
    });
  }

  marcarStatus(o: Orcamento, status: OrcamentoStatus): void {
    this.api.status(o.id, status).subscribe({
      next: () => {
        this.notify.ok(`Orçamento Nº ${o.numero} → ${STATUS_ROTULO[status]}.`);
        this.carregarLista();
      },
      error: (e) => this.notify.erro(e),
    });
  }

  novoOrcamento(): void {
    this.titulo.set('');
    this.destinatario.set('');
    this.pavimento.set('');
    this.valorUnitario.set(null);
    this.notaAcomodacoes.set('');
    this.condicoes.set(CONDICAO_PADRAO);
    this.linhas.set([this.linhaVazia()]);
    this.verificacao.set([]);
  }

  // ---------- Helpers ----------
  fmtBrl(v: number | string): string {
    const n = typeof v === 'string' ? parseFloat(v) : v;
    return new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' }).format(
      Number.isFinite(n) ? n : 0,
    );
  }

  fmtData(iso: string): string {
    const d = new Date(iso + 'T12:00:00');
    return Number.isNaN(d.getTime()) ? iso : d.toLocaleDateString('pt-BR');
  }

  fmtDataHora(iso: string): string {
    return new Date(iso).toLocaleString('pt-BR', { dateStyle: 'short', timeStyle: 'short' });
  }

  onValor(ev: Event): void {
    const v = parseFloat((ev.target as HTMLInputElement).value.replace(',', '.'));
    this.valorUnitario.set(Number.isFinite(v) ? v : null);
  }

  private montarInput(): OrcamentoInput {
    return {
      titulo: this.titulo().trim(),
      destinatario: this.destinatario().trim() || null,
      inicio: this.inicio(),
      fim: this.fim(),
      pavimento: this.pavimento().trim() || null,
      modo_preco: this.modoPreco(),
      valor_unitario: this.valorUnitario() ?? 0,
      total: null,
      inclui_cafe: this.incluiCafe(),
      condicoes: this.condicoes().trim() || null,
      nota_acomodacoes: this.notaAcomodacoes().trim() || null,
      valido_ate: this.validoAte() || null,
      itens: this.linhasValidas().map(
        (l): OrcamentoItemInput => ({
          tipo_acomodacao_id: l.tipo_acomodacao_id,
          categoria: this.nomeTipo(l.tipo_acomodacao_id),
          ocupacao: l.ocupacao || null,
          quantidade: l.quantidade,
          pessoas: l.pessoas,
        }),
      ),
    };
  }

  private carregarLista(): void {
    this.carregandoLista.set(true);
    this.api.listar(1, 15).subscribe({
      next: (p) => {
        this.lista.set(p.items);
        this.carregandoLista.set(false);
      },
      error: (e) => {
        this.carregandoLista.set(false);
        this.notify.erro(e);
      },
    });
  }

  private linhaVazia(): Linha {
    return { tipo_acomodacao_id: null, ocupacao: 'triplo', quantidade: 1, pessoas: 3 };
  }

  private slug(s: string): string {
    return s
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '')
      .slice(0, 40);
  }

  private hoje(dias: number): Date {
    const d = new Date();
    d.setDate(d.getDate() + dias);
    return d;
  }

  private iso(d: Date): string {
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(
      d.getDate(),
    ).padStart(2, '0')}`;
  }
}
