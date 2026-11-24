// Lógica e estado de orçamentos — proposta de hospedagem consultiva.
// Separação UI×lógica: o componente herda os membros deste store.
// Regra central: orçamento NUNCA bloqueia inventário — a verificação
// de vagas por categoria é leitura pura e o preço é snapshot.

import { OnInit, computed, inject, input, signal, Directive } from '@angular/core';
import { ActivatedRoute, Router } from '@angular/router';
import { AcomodacoesApi } from '@core/api/acomodacoes.api';
import { OrcamentosApi } from '@core/api/orcamentos.api';
import { NotifyService } from '../../core/services/notify.service';
import { TourService } from '@core/services/tour.service';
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
  private readonly tour = inject(TourService);
  private readonly route = inject(ActivatedRoute);
  private readonly router = inject(Router);

  /** Embutido na recepção (rota-filha recepcao/orcamento no drawer). */
  readonly emPainel = input(false);
  protected readonly emPainelEfetivo = computed(
    () => this.emPainel() || !!this.route.snapshot.data['emPainel'],
  );
  /** Rótulo usado pelo drawer da recepção (aria-label). */
  readonly painelTitulo = 'Orçamento de hospedagem';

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
        a.download = this.nomeArquivo(o);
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

  /** Fecha o painel embutido — sobe um nível (volta ao front desk). */
  fechar(): void {
    void this.router.navigate(['../'], { relativeTo: this.route });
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

  /** Pull-to-refresh / recarga manual da lista de recentes. */
  recarregar(): void {
    this.carregarLista();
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

  /** Tour guiado da tela (driver.js sob demanda — não pesa no bundle). */
  iniciarTour(): void {
    this.tour.iniciar([
      {
        popover: {
          title: 'Orçamentos de hospedagem',
          description:
            'Aqui você monta <b>propostas de hospedagem</b> — principalmente para grupos — ' +
            'consulta a disponibilidade real e gera um PDF profissional para enviar ao cliente. ' +
            'Orçamento é consultivo: <b>nunca bloqueia quartos</b> nem altera o inventário.',
        },
      },
      {
        element: '#tour-dados',
        popover: {
          title: 'Dados da proposta',
          description:
            'Título (aparece grande no PDF), o destinatário "Para:" (agência ou cliente), ' +
            'período de entrada e saída, localização livre (ex.: pavimento superior) ' +
            'e a validade da proposta.',
        },
      },
      {
        element: '#tour-acomodacoes',
        popover: {
          title: 'Acomodações do grupo',
          description:
            'Uma linha por combinação <b>categoria + ocupação</b>: quantos quartos e quantas ' +
            'pessoas em cada uma. É essa tabela que sai no PDF — igual à proposta de grupos.',
        },
      },
      {
        element: '#tour-verificar',
        popover: {
          title: 'Verificar disponibilidade',
          description:
            'Confere as vagas livres de cada categoria no período — <b>somente leitura</b>. ' +
            'Se faltar vaga o sistema avisa, mas a proposta pode ser salva mesmo assim.',
        },
      },
      {
        element: '#tour-preco',
        popover: {
          title: 'Preço e condições',
          description:
            'Cobrança <b>por pessoa/noite</b> (condição comercial de grupo) ou ' +
            '<b>por quarto/noite</b>. O valor fica congelado no orçamento — mudança ' +
            'de tarifa depois não altera a proposta emitida.',
        },
      },
      {
        element: '#tour-total',
        popover: {
          title: 'Total e emissão',
          description:
            'Total ao vivo conforme você edita. <b>Salvar e gerar PDF</b> grava o ' +
            'orçamento e já baixa a proposta pronta para mandar por WhatsApp.',
        },
      },
      {
        element: '#tour-recentes',
        popover: {
          title: 'Orçamentos recentes',
          description:
            'Histórico das propostas com status — enviado, aceito, expirado. ' +
            'Dá para baixar o PDF de novo ou marcar como aceito quando o cliente fechar.',
        },
      },
    ]);
  }

  /** "Orcamento - Destinatario - Titulo.pdf" (ASCII, padrão da proposta). */
  private nomeArquivo(o: Orcamento): string {
    const ascii = (s: string): string =>
      s
        .normalize('NFD')
        .replace(/[\u0300-\u036f]/g, '')
        .replace(/\//g, '-')
        .replace(/[^a-zA-Z0-9 \-_]/g, ' ')
        .replace(/\s+/g, ' ')
        .trim();
    const partes = ['Orcamento', o.destinatario, o.titulo].filter(Boolean);
    return `${ascii(partes.join(' - '))}.pdf`;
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
