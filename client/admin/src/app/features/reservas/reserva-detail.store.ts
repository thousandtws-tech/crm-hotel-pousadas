// Lógica e estado de reserva-detail — separada da camada de UI (reserva-detail.component.ts).
// O componente herda os membros; templates e comportamento não mudam.
import { valorManual } from '@shared/utils/valor-manual';
import { ClientesApi } from '@core/api/clientes.api';
import { inject, signal, computed, input, output, OnInit, effect, Directive, DestroyRef } from '@angular/core';
import { takeUntilDestroyed, toObservable } from '@angular/core/rxjs-interop';
import { ActivatedRoute, Router } from '@angular/router';
import { FormBuilder, Validators } from '@angular/forms';
import { EstabelecimentoApi } from '@core/api/estabelecimento.api';
import { FinanceiroApi } from '@core/api/financeiro.api';
import { FrigobaresApi } from '@core/api/frigobares.api';
import { ImpressorasApi } from '@core/api/impressoras.api';
import { PagamentosApi } from '@core/api/pagamentos.api';
import { RelatoriosApi } from '@core/api/relatorios.api';
import { ReservasApi } from '@core/api/reservas.api';
import { ComunicacaoApi } from '@core/api/comunicacao.api';
import { ItemFila } from '@core/models/comunicacao.models';
import { PixEstabelecimento } from '@core/models/estabelecimento.models';
import { STATUS_RESERVA } from '@core/models/reservas.models';
import { CheckoutsConfirmadosService } from '@core/services/checkouts-confirmados.service';
import { num } from '@core/utils/num.utils';
import {
  linkPagamento,
  linkVoucher,
  msgLinkPagamento,
  msgVoucher,
  whatsappUrl,
} from '@core/utils/link-pagamento.utils';
import { TIPOS_DOCUMENTO, TipoDocumento } from '@core/models/clientes.models';
import { ItemFrigobarView } from '@core/models/frigobares.models';
import { FormaPagamento } from '@core/models/pagamentos.models';
import { BaixaView, ContaFinanceira } from '@core/models/financeiro.models';
import {
  Acompanhante,
  AdicionalConsumo,
  Fnrh,
  ItemConsumido,
  Reserva,
  ReservaDetalhe,
} from '@core/models/reservas.models';
import { NotifyService } from '@core/services/notify.service';
import { RealtimeService } from '@core/services/realtime.service';
import { TourService } from '@core/services/tour.service';
import { AuthStore } from '@core/services/auth.store';
import { imprimirFnrh } from '@shared/utils/fnrh-print';
import { IdentidadePousadaStore } from '@core/services/identidade-pousada.store';
import { forkJoin, timer, filter, exhaustMap, catchError, EMPTY, switchMap, debounceTime, distinctUntilChanged, map, of, Subscription, tap } from 'rxjs';

/** Datas do calendário da reserva, sem conversão para o fuso do dispositivo. */
export function noitesCobradas(entrada: string, saida: string): number {
  const dias = (Date.parse(saida.slice(0, 10)) - Date.parse(entrada.slice(0, 10))) / 86_400_000;
  return Number.isFinite(dias) ? Math.max(1, dias) : 0;
}

type PropostaCheckin = {
  entrada: string;
  entrada_prevista: string;
  saida_prevista: string;
  idacomodacao: number;
  acrescimo: string;
  valorLegivel: string;
  noites: number;
  entradaLegivel: string;
};

type Modal =
  'checkin' | 'checkout' | 'dados-checkin' | 'dados-checkout' | 'cancelar' | 'fnrh' | 'qr' | null;

/** Motivos de viagem do modelo oficial da FNRH. */
const MOTIVOS_VIAGEM = [
  'Turismo/lazer',
  'Negócios/trabalho',
  'Congresso/evento',
  'Visita a parentes',
  'Saúde/tratamento',
  'Trânsito/conexão',
  'Outro',
] as const;

const PARENTESCOS = [
  'Cônjuge/companheiro(a)',
  'Filho(a)',
  'Pai/mãe',
  'Irmão(ã)',
  'Neto(a)',
  'Amigo(a)',
  'Outro',
] as const;

const TIPOS_DOC = Object.entries(TIPOS_DOCUMENTO) as [TipoDocumento, string][];

interface AdicionalLinha {
  motivo: string;
  valor: number;
}

// -- página de detalhe --------------------------------------------------------------
// Espelha legado/app/reserva/visualizarReserva.php + include/header.php
// + include/mCheck-in.php, mCheck-out.php, mDadosCheckin.php, mDadosCheckout.php.

@Directive()
export abstract class ReservaDetailStore implements OnInit {
  private readonly rt = inject(RealtimeService);
  private readonly router = inject(Router);
  private leituraReserva?: Subscription;
  private leituraExtras?: Subscription;
  private leituraRecebimentos?: Subscription;
  private leituraPix?: Subscription;

  constructor() {
    let ultimo = -1;
    effect(() => {
      const v = this.rt.mudanca('reserva', 'consumo', 'item_consumido', 'adicional_consumo');
      if (ultimo < 0) {
        ultimo = v;
        return;
      }
      if (v !== ultimo) {
        ultimo = v;
        if (this.r() && !this.carregando()) this.carregarReservaAtual();
      }
    });
  }
  private readonly estabelecimentoApi = inject(EstabelecimentoApi);
  private readonly identidade = inject(IdentidadePousadaStore);
  private readonly destroyRef = inject(DestroyRef);
  private readonly financeiroApi = inject(FinanceiroApi);
  private readonly frigobaresApi = inject(FrigobaresApi);
  private readonly impressorasApi = inject(ImpressorasApi);
  private readonly pagamentosApi = inject(PagamentosApi);
  private readonly relatoriosApi = inject(RelatoriosApi);
  private readonly clientesVoucher = inject(ClientesApi);
  private readonly reservasApi = inject(ReservasApi);
  private readonly comunicacaoApi = inject(ComunicacaoApi);
  private readonly tour = inject(TourService);
  private readonly notify = inject(NotifyService);
  private readonly route = inject(ActivatedRoute);
  protected readonly auth = inject(AuthStore);
  private readonly checkoutsConfirmados = inject(CheckoutsConfirmadosService);
  private readonly fb = inject(FormBuilder);

  /** Id injetado quando embutido em painel (ex.: lista de reservas) —
   *  quando presente anula o parâmetro `id` da rota. */
  readonly idres = input<number | null>(null);
  private readonly idEmbutido$ = toObservable(this.idres);
  /** Painel embutido — o botão voltar fecha o painel em vez de navegar. */
  readonly emPainel = input(false);
  /** Fechamento do painel — o host decide o que fazer (desmontar/recarregar). */
  readonly fechou = output<void>();
  /** Embutido por input (lista) ou por rota-filha com `data.emPainel` (recepção). */
  protected readonly emPainelEfetivo = computed(
    () => this.emPainel() || !!this.route.snapshot.data['emPainel'],
  );

  protected readonly id = signal(0);
  protected readonly r = signal<ReservaDetalhe | null>(null);

  /** Soft-lock: colegas com esta mesma reserva aberta (presença por tela). */
  protected readonly colegasVendo = computed(() => {
    const meu = String(this.auth.user()?.id ?? '');
    const rota = this.router.url.split('?')[0];
    return this.rt
      .presentes()
      .filter((p) => p.id !== meu && p.tela === rota)
      .map((p) => p.nome);
  });
  protected readonly comConsumo = computed(() => {
    const reserva = this.r();
    if (!reserva || reserva.status === 'c') return false;
    if (reserva.consumo_lancado !== undefined) return reserva.consumo_lancado;
    const c = reserva.consumo;
    return !!c && (c.status === 'pendente' || c.status === 'concluido') &&
      (num(c.valor_itens) > 0 || num(c.valor_adicional) > 0);
  });
  protected readonly itens = signal<ItemConsumido[]>([]);
  protected readonly estadoItens = signal<'carregando' | 'pronto' | 'erro'>('carregando');
  private leituraItens?: Subscription;
  protected readonly adicionaisList = signal<AdicionalConsumo[]>([]);
  protected readonly itensFrigobar = signal<ItemFrigobarView[]>([]);
  protected readonly carregando = signal(true);
  protected readonly erroReserva = signal(false);
  protected readonly atualizandoReserva = signal(false);
  protected readonly recebimentosProntos = signal(false);
  protected readonly erroRecebimentos = signal(false);
  protected readonly num = num;

  // modais
  protected readonly modal = signal<Modal>(null);
  protected readonly enviando = signal(false);
  protected readonly propostaAntecipacao = signal<PropostaCheckin | null>(null);
  protected readonly erroCheckin = signal<string | null>(null);
  /** ECA — check-in bloqueado aguardando autorização de menor. */
  protected readonly ecaBloqueio = signal(false);
  protected readonly realizador = signal<string | null>(null);
  protected readonly pagamentos = signal<FormaPagamento[]>([]);
  protected readonly custosAdicionais = signal(false);
  protected readonly adicionaisCheckout = signal<AdicionalLinha[]>([]);
  protected readonly cancelarAdmin = signal(false);

  // recebimentos manuais — Pix direto ao dono, dinheiro, transferência
  protected readonly recebimentos = signal<BaixaView[]>([]);
  protected readonly contas = signal<ContaFinanceira[]>([]);
  protected readonly estadoContas = signal<'pendente' | 'carregando' | 'pronto' | 'erro'>('pendente');
  private readonly estadoFormas = signal<'pendente' | 'carregando' | 'pronto' | 'erro'>('pendente');
  protected readonly erroOpcoesRecebimento = computed(
    () => this.estadoContas() === 'erro' || this.estadoFormas() === 'erro',
  );
  protected readonly formularioRecebimentoPronto = computed(() =>
    this.recebimentosProntos() && !this.atualizandoReserva() && !this.erroReserva() &&
    this.estadoContas() === 'pronto' && this.estadoFormas() === 'pronto' && this.contas().length > 0,
  );
  protected readonly recebArquivo = signal<File | null>(null);
  protected readonly edicao = this.fb.nonNullable.group({
    idacomodacao: [0, Validators.min(1)],
    entradaprevista: ['', Validators.required],
    saidaprevista: ['', Validators.required],
    quantidade_hospedes: [1, [Validators.required, Validators.min(1), Validators.pattern(/^[0-9]+$/)]],
    obs: [''],
  });
  protected readonly editando = signal(false);
  protected readonly opcoesEdicao = signal<{id:number; nome:string; numero:number}[]>([]);
  protected readonly consultaEdicao = signal('');
  private buscaEdicao?: Subscription;

  protected abrirEdicao(): void {
    const r = this.r();
    if (!r || r.status !== 'p' || this.enviando()) return;
    this.edicao.reset({
      idacomodacao: r.idacomodacao, entradaprevista: r.entradaprevista,
      saidaprevista: r.saidaprevista, quantidade_hospedes: r.quantidade_hospedes,
      obs: r.obs ?? '',
    });
    this.editando.set(true);
    this.invalidarQuartos();
  }

  protected invalidarQuartos(): void {
    this.buscaEdicao?.unsubscribe();
    this.opcoesEdicao.set([]);
    this.consultaEdicao.set('');
    this.edicao.controls.idacomodacao.setValue(this.r()?.idacomodacao ?? 0);
  }

  protected periodoInvalido(): boolean {
    const v = this.edicao.getRawValue();
    return v.saidaprevista <= v.entradaprevista;
  }

  protected buscarQuartos(): void {
    if (this.edicao.invalid || this.periodoInvalido()) return;
    this.invalidarQuartos();
    const v = this.edicao.getRawValue();
    this.consultaEdicao.set('Consultando…');
    this.buscaEdicao = this.reservasApi.disponibilidade(v.entradaprevista, v.saidaprevista, undefined, v.quantidade_hospedes)
      .pipe(takeUntilDestroyed(this.destroyRef)).subscribe({
        next: d => {
          const opcoes = d.acomodacoes.filter(q => q.id !== v.idacomodacao);
          this.opcoesEdicao.set(opcoes);
          this.consultaEdicao.set(opcoes.length ? 'Escolha o quarto na lista.' : 'Nenhum outro quarto disponível.');
        },
        error: () => this.consultaEdicao.set('Não foi possível consultar os quartos. Tente novamente.'),
      });
  }

  protected salvarEdicao(): void {
    const r = this.r();
    if (!this.editando() || !r || r.status !== 'p' || this.enviando() || this.edicao.invalid || this.periodoInvalido()) return;
    const v = this.edicao.getRawValue();
    this.enviando.set(true);
    this.reservasApi.remanejar(r.id, v).pipe(takeUntilDestroyed(this.destroyRef)).subscribe({
      next: salva => {
        if (this.id() !== r.id) return;
        this.enviando.set(false);
        if (salva.quantidade_hospedes !== v.quantidade_hospedes || (salva.obs ?? '').trim() !== v.obs.trim()) {
          this.notify.aviso('Confira a reserva. Nem todos os campos foram atualizados.');
        } else {
          this.notify.ok('Reserva atualizada.');
        }
        this.editando.set(false);
        this.recarregar();
      },
      error: e => {
        if (this.id() !== r.id) return;
        this.enviando.set(false);
        this.notify.erro(e);
      },
    });
  }

  protected readonly recebForm = this.fb.group({
    valor: [null as number | null, [Validators.required, Validators.min(0.01)]],
    idconta_financeira: [0, [Validators.required, Validators.min(1)]],
    idforma_pagamento: [null as number | null],
    observacao: [''],
  });

  // registro de hóspedes
  protected readonly acompanhantes = signal<Acompanhante[]>([]);
  protected readonly fichas = signal<Fnrh[]>([]);
  protected readonly comunicacoes = signal<ItemFila[]>([]);
  protected readonly retencaoAnos = signal(5);
  protected sneIni = '';
  protected sneFim = '';
  protected readonly motivosViagem = MOTIVOS_VIAGEM;
  protected readonly parentescos = PARENTESCOS;
  protected readonly tiposDoc = TIPOS_DOC;

  protected readonly itemForm = this.fb.nonNullable.group({
    iditem_frigobar: [0, Validators.min(1)],
    quantidade: [1, [Validators.required, Validators.min(1)]],
  });
  protected readonly adicionalForm = this.fb.nonNullable.group({
    motivo: ['', Validators.required],
    valor: [0, [Validators.required, Validators.min(0.01)]],
  });
  protected readonly checkinForm = this.fb.nonNullable.group({
    modo: ['auto' as 'auto' | 'manual'],
    data: [''],
    hora: [''],
    autorizacao: [''],
    motivoAntecipacao: [''],
  });
  protected readonly checkoutForm = this.fb.nonNullable.group({
    idforma_pagamento: [0, Validators.min(1)],
    desconto: [0, Validators.min(0)],
    registrar_saldo: [false],
    idconta_financeira: [0],
  });
  protected readonly adminForm = this.fb.nonNullable.group({
    login_admin: ['', Validators.required],
    senha_admin: ['', Validators.required],
  });
  protected readonly acompForm = this.fb.nonNullable.group({
    nome: ['', Validators.required],
    data_nascimento: [''],
    parentesco: [''],
    doc_tipo: [''],
    doc_numero: [''],
  });
  protected readonly fnrhForm = this.fb.nonNullable.group({
    motivo_viagem: [''],
    placa_veiculo: [''],
  });

  /** Valor unitário do item do frigobar selecionado (exibição no form). */
  protected valorItem(): number {
    const id = Number(this.itemForm.value.iditem_frigobar ?? 0);
    const it = this.itensFrigobar().find((i) => i.id === id);
    return it ? num(it.valor_unitario) : 0;
  }

  /** Check-in comum não altera a data contratada. */
  podeCheckin(res: ReservaDetalhe): boolean {
    return this.hoje() >= res.entradaprevista.slice(0, 10);
  }

  private calcularPropostaCheckin(entrada: string): PropostaCheckin | null {
    const res = this.r();
    if (!res || res.status !== 'p' || !entrada || entrada >= res.entradaprevista.slice(0, 10)) {
      return null;
    }
    const entradaPrevista = res.entradaprevista.slice(0, 10);
    const noites = (Date.parse(entradaPrevista) - Date.parse(entrada)) / 86_400_000;
    const centavos = Math.round(num(res.valordiaria) * 100) * noites;
    return {
      entrada,
      entrada_prevista: entradaPrevista,
      saida_prevista: res.saidaprevista.slice(0, 10),
      idacomodacao: res.idacomodacao,
      acrescimo: (centavos / 100).toFixed(2),
      valorLegivel: new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' }).format(centavos / 100),
      noites,
      entradaLegivel: entrada.split('-').reverse().join('/'),
    };
  }

  hoje(): string {
    return new Intl.DateTimeFormat('sv-SE', { timeZone: 'America/Sao_Paulo' }).format(new Date());
  }
  hojeMenosUm(): string {
    return new Date(Date.parse(this.hoje()) - 86_400_000).toISOString().slice(0, 10);
  }

  /** Usa o período tarifado da reserva, não o tempo decorrido até o check-out. */
  diarias(): number {
    const reserva = this.r();
    return reserva ? noitesCobradas(reserva.entradaprevista, reserva.saidaprevista) : 0;
  }

  /** Total do check-out — mesma fórmula do backend (estadia + itens +
   *  adicionais já lançados + adicionais do modal - desconto). */
  totalFinal(): number {
    const c = this.r()?.consumo;
    if (!c) return 0;
    const novos = this.adicionaisCheckout().filter(a => a.motivo.trim() && a.valor > 0)
      .reduce((s, a) => s + a.valor, 0);
    const t =
      num(c.valor_estadia) +
      num(c.valor_itens) +
      num(c.valor_adicional) +
      novos -
      (this.checkoutForm.value.desconto || 0);
    return Math.max(0, t);
  }

  ngOnInit(): void {
    timer(30000, 30000).pipe(
      filter(() => !document.hidden && this.recebimentosProntos() && !this.enviando()),
      exhaustMap(() => {
        const token = this.r()?.token_publico;
        if (!token) return EMPTY;
        const leitura = this.leituraRecebimentos;
        return this.reservasApi.valoresVoucher(token).pipe(
          filter(() => leitura === this.leituraRecebimentos && token === this.r()?.token_publico),
          catchError(() => EMPTY),
        );
      }),
      takeUntilDestroyed(this.destroyRef),
    ).subscribe(({valores}) => {
      const atual = this.resumoPagamento();
      if (atual.total !== Number(valores.total_reserva) || atual.pago !== Number(valores.total_pago)) {
        this.recarregarRecebimentos();
      }
    });
    this.idEmbutido$.pipe(
      switchMap(id => id != null ? of(id) : this.route.paramMap.pipe(map(p => Number(p.get('id'))))),
      distinctUntilChanged(),
      takeUntilDestroyed(this.destroyRef),
    ).subscribe(id => this.selecionarReserva(id));
    this.recebForm.controls.valor.valueChanges
      .pipe(tap(() => {
        this.leituraPix?.unsubscribe();
        this.pixDados.set(null);
      }), debounceTime(500), takeUntilDestroyed(this.destroyRef))
      .subscribe(() => this.carregarPix());
  }

  /** Volta: embutido por input emite `fechou`; embutido por rota-filha sobe um
   *  nível (fecha o painel na recepção); na página retorna à lista. */
  voltar(): void {
    if (this.idres() != null) {
      this.fechou.emit();
      return;
    }
    if (this.emPainelEfetivo()) {
      void this.router.navigate(['/recepcao'], { replaceUrl: true });
      return;
    }
    void this.router.navigate(['/reservas']);
  }

  private selecionarReserva(id: number): void {
    this.leituraReserva?.unsubscribe();
    this.leituraExtras?.unsubscribe();
    this.leituraRecebimentos?.unsubscribe();
    this.leituraPix?.unsubscribe();
    this.id.set(id);
    this.r.set(null);
    this.editando.set(false);
    this.buscaEdicao?.unsubscribe();
    this.modal.set(null);
    this.enviando.set(false);
    this.leituraItens?.unsubscribe();
    this.itens.set([]);
    this.estadoItens.set('carregando');
    this.adicionaisList.set([]);
    this.itensFrigobar.set([]);
    this.fecharCopia();
    this.acompanhantes.set([]);
    this.fichas.set([]);
    this.comunicacoes.set([]);
    this.valoresVoucher.set(null);
    this.recebimentos.set([]);
    this.recebimentosProntos.set(false);
    this.erroRecebimentos.set(false);
    this.recebArquivo.set(null);
    this.verFicha.set(false);
    this.qrFnrh.set(null);
    this.pixDados.set(null);
    this.manual.set(null);
    this.recebForm.reset({
      valor: null,
      idconta_financeira: this.recebForm.controls.idconta_financeira.value ?? 0,
      idforma_pagamento: this.recebForm.controls.idforma_pagamento.value,
      observacao: '',
    }, { emitEvent: false });
    this.carregarReservaAtual(true);
  }

  protected carregarReservaAtual(primeiraLeitura = false): void {
    const id = this.id();
    if (!Number.isSafeInteger(id) || id <= 0) {
      this.erroReserva.set(true);
      this.carregando.set(false);
      this.atualizandoReserva.set(false);
      return;
    }
    this.leituraReserva?.unsubscribe();
    this.erroReserva.set(false);
    this.carregando.set(!this.r());
    this.atualizandoReserva.set(Boolean(this.r()));
    this.leituraReserva = this.reservasApi.buscarReserva(id).pipe(
      takeUntilDestroyed(this.destroyRef),
    ).subscribe({
      next: r => {
        if (this.id() !== id) return;
        if (r.id !== id) {
          this.erroReserva.set(true);
          this.carregando.set(false);
          this.atualizandoReserva.set(false);
          return;
        }
        this.r.set(r);
        this.carregarExtras(r);
        this.carregando.set(false);
        this.atualizandoReserva.set(false);
        if (primeiraLeitura) {
          this.carregarPix();
          if (r.status === 'i' && this.emPainelEfetivo() &&
              this.route.snapshot.queryParamMap.get('acao') === 'checkout') {
            this.abrirCheckout();
          }
        }
      },
      error: e => {
        if (this.id() !== id) return;
        this.erroReserva.set(true);
        this.carregando.set(false);
        this.atualizandoReserva.set(false);
        if (!this.r()) this.notify.erro(e);
      },
    });
  }

  private carregarExtras(res: ReservaDetalhe): void {
    this.leituraExtras?.unsubscribe();
    const extras = this.leituraExtras = new Subscription();
    this.carregarItensConsumidos();
    extras.add(this.reservasApi.adicionais(res.id).pipe(takeUntilDestroyed(this.destroyRef)).subscribe({
      next: (a) => this.adicionaisList.set(a),
      error: () => undefined,
    }));
    extras.add(this.reservasApi.listarAcompanhantes(res.id).pipe(takeUntilDestroyed(this.destroyRef)).subscribe({
      next: (a) => this.acompanhantes.set(a),
      error: () => undefined,
    }));
    extras.add(this.reservasApi.fnrhReserva(res.id).pipe(takeUntilDestroyed(this.destroyRef)).subscribe({
      next: (f) => this.fichas.set(f),
      error: () => undefined,
    }));
    this.recarregarRecebimentos();
    this.carregarOpcoesRecebimento();
    this.carregarDemaisExtras(res, extras);
  }

  protected carregarItensConsumidos(): void {
    const id = this.id();
    this.leituraItens?.unsubscribe();
    this.estadoItens.set('carregando');
    this.leituraItens = this.reservasApi.itensConsumidos(id).pipe(takeUntilDestroyed(this.destroyRef)).subscribe({
      next: itens => {
        if (this.id() !== id) return;
        this.itens.set(itens);
        this.estadoItens.set('pronto');
      },
      error: () => { if (this.id() === id) this.estadoItens.set('erro'); },
    });
  }

  protected carregarOpcoesRecebimento(): void {
    if (this.estadoContas() === 'pendente' || this.estadoContas() === 'erro') {
      this.estadoContas.set('carregando');
      this.financeiroApi.listarContasFinanceiras(false).pipe(takeUntilDestroyed(this.destroyRef)).subscribe({
        next: (c) => {
          this.contas.set(c);
          // Pix cai no banco — pré-seleciona a conta bancária (recepção só
          // confirma); sem bancária cadastrada, cai na primeira conta.
          if (!this.recebForm.controls.idconta_financeira.value && c.length) {
            const banco =
              c.find((x) => String(x.tipo).includes('banc')) ??
              c.find((x) => /banc/i.test(x.nome)) ??
              c[0];
            this.recebForm.controls.idconta_financeira.setValue(banco.id);
          }
          this.estadoContas.set('pronto');
        },
        error: () => this.estadoContas.set('erro'),
      });
    }
    if (this.estadoFormas() === 'pendente' || this.estadoFormas() === 'erro') {
      this.estadoFormas.set('carregando');
      this.pagamentosApi.listarPagamentos(true).pipe(takeUntilDestroyed(this.destroyRef)).subscribe({
        next: (p) => {
          this.pagamentos.set(p);
          // O QR Pix ao lado é o trilho dominante do recebimento manual —
          // pré-seleciona Pix; a recepção troca quando for dinheiro/outra via.
          if (!this.recebForm.controls.idforma_pagamento.value) {
            const pix = p.find((x) => x.nome.trim().toLowerCase() === 'pix');
            if (pix) this.recebForm.controls.idforma_pagamento.setValue(pix.id);
          }
          this.estadoFormas.set('pronto');
        },
        error: () => this.estadoFormas.set('erro'),
      });
    }
  }

  private carregarDemaisExtras(res: ReservaDetalhe, extras: Subscription): void {
    extras.add(this.comunicacaoApi.comunicacoesReserva(res.id).pipe(takeUntilDestroyed(this.destroyRef)).subscribe({
      next: (c) => this.comunicacoes.set(c),
      error: () => undefined,
    }));
    this.estabelecimentoApi.obterEstabelecimento().subscribe({
      next: (e) => this.retencaoAnos.set(e?.retencao_dados_anos ?? 5),
      error: () => undefined,
    });
    if (res.status === 'i') {
      extras.add(this.frigobaresApi.listarFrigobares().pipe(takeUntilDestroyed(this.destroyRef)).subscribe({
        next: (fs) => {
          const f = fs.find((x) => x.idacomodacao === res.idacomodacao && x.ativo);
          if (f) {
            extras.add(this.frigobaresApi.itensFrigobar(f.id).pipe(takeUntilDestroyed(this.destroyRef)).subscribe({
              next: (its) => this.itensFrigobar.set(its.filter((i) => i.ativo && i.quantidade > 0)),
              error: () => undefined,
            }));
          }
        },
        error: () => undefined,
      }));
    }
  }

  /** Preenche o valor com o saldo restante (total − já recebido) — o caso
   *  comum é quitar ou receber o sinal exato; a recepção ajusta se divergir.
   *  Só preenche se o campo estiver vazio para não atropelar digitação. */
  private preencherValorSugerido(): void {
    if (this.recebForm.controls.valor.dirty) return;
    const r = this.r();
    if (!r) return;
    const { saldo } = this.resumoPagamento();
    const valor = saldo > 0 ? saldo : null;
    if (this.recebForm.controls.valor.value !== valor) this.recebForm.controls.valor.setValue(valor);
  }

  private readonly valoresVoucher = signal<{total_reserva: number | string; total_pago: number | string} | null>(null);

  protected readonly resumoPagamento = computed(() => {
    const v = this.valoresVoucher();
    const r = this.r();
    const c = r?.consumo;
    const estimativa = c
      ? (c.valor_final != null ? num(c.valor_final) : num(c.valor_estadia) + num(c.valor_itens) + num(c.valor_adicional) - num(c.total_desconto))
      : r?.valordiaria ? num(r.valordiaria) * this.diarias() : num(r?.acomodacao_valor ?? 0);
    const total = Math.round(100 * (v ? Number(v.total_reserva) : estimativa));
    const pago = v ? Math.round(Number(v.total_pago) * 100)
      : this.recebimentos().reduce((s, b) => s + Math.round(num(b.valor) * 100), 0);
    const saldo = Math.max(0, total - pago);
    const percentual = total > 0 && saldo ? Math.min(99.99, Math.floor(pago * 10000 / total) / 100) : 100;
    return {total: total / 100, pago: pago / 100, saldo: saldo / 100, percentual,
      metade: Math.max(0, Math.ceil(total / 2) - pago) / 100};
  });

  protected readonly manual = signal<string | null>(null);

  protected informarManual(texto: string): void {
    this.manual.set(texto);
    const campo = this.recebForm.controls.valor;
    campo.markAsDirty();
    campo.setValue(valorManual(texto));
  }

  protected sugerirRecebimento(valor: number): void {
    this.manual.set(null);
    const campo = this.recebForm.controls.valor;
    campo.setValue(valor);
    campo.markAsDirty();
  }

  protected recarregarRecebimentos(): void {
    this.leituraRecebimentos?.unsubscribe();
    this.recebimentosProntos.set(false);
    this.erroRecebimentos.set(false);
    const token = this.r()?.token_publico;
    this.leituraRecebimentos = forkJoin({
      baixas: this.reservasApi.listarRecebimentos(this.id()),
      voucher: token ? this.reservasApi.valoresVoucher(token) : of(null),
    }).pipe(
      takeUntilDestroyed(this.destroyRef),
    ).subscribe({
      next: ({ baixas, voucher }) => {
        this.valoresVoucher.set(voucher?.valores ?? null);
        this.recebimentos.set(baixas);
        this.preencherValorSugerido();
        this.recebimentosProntos.set(true);
      },
      error: () => this.erroRecebimentos.set(true),
    });
  }

  protected recebArquivoSelecionado(ev: Event): void {
    const f = (ev.target as HTMLInputElement).files?.[0] ?? null;
    this.recebArquivo.set(f);
  }

  /** Registra o recebimento manual: sobe o comprovante (se houver) e
   *  baixa o valor no título 'receber' da reserva — cai no financeiro
   *  como qualquer outro recebimento (fluxo, DRE, conciliação). */
  protected registrarRecebimento(): void {
    if (this.recebForm.invalid || this.enviando() || !this.formularioRecebimentoPronto()) return;
    const recebido = Number(this.recebForm.controls.valor.value);
    if (!(recebido > 0) || recebido > this.resumoPagamento().saldo || Number(recebido.toFixed(2)) !== recebido) return;
    this.enviando.set(true);
    const id = this.id();
    const arquivo = this.recebArquivo();
    const v = this.recebForm.getRawValue();
    const lancar = (comprovante: string | null) => {
      if (this.id() !== id) return;
      this.reservasApi
        .registrarRecebimento(id, {
          idconta_financeira: Number(v.idconta_financeira),
          valor: Number(v.valor),
          idforma_pagamento: v.idforma_pagamento || null,
          observacao: v.observacao?.trim() || null,
          comprovante,
        })
        .subscribe({
          next: () => {
            if (this.id() !== id) return;
            this.notify.ok('Recebimento registrado — já consta no financeiro.');
            const contaAtual = this.recebForm.controls.idconta_financeira.value || 0;
            const formaAtual = this.recebForm.controls.idforma_pagamento.value ?? null;
            this.manual.set(null);
            this.recebForm.reset({
              valor: null,
              idconta_financeira: contaAtual,
              idforma_pagamento: formaAtual,
              observacao: '',
            });
            this.recebArquivo.set(null);
            this.recarregarRecebimentos();
            this.enviando.set(false);
          },
          error: (e) => {
            this.notify.erro(e);
            this.enviando.set(false);
          },
        });
    };
    if (arquivo) {
      this.reservasApi.uploadComprovanteRecebimento(id, arquivo).subscribe({
        next: (u) => lancar(u.comprovante),
        error: (e) => {
          this.notify.erro(e);
          this.enviando.set(false);
        },
      });
    } else {
      lancar(null);
    }
  }

  /** Abre o comprovante anexado — blob autenticado em nova aba. */
  protected abrirComprovante(b: BaixaView): void {
    if (!b.comprovante) return;
    this.reservasApi.comprovanteRecebimento(b.id).subscribe({
      next: (blob) => {
        const url = URL.createObjectURL(blob);
        window.open(url, '_blank');
        setTimeout(() => URL.revokeObjectURL(url), 60_000);
      },
      error: (e) => this.notify.erro(e),
    });
  }

  private recarregar(): void {
    this.carregarReservaAtual();
  }

  /** Usa o estado confirmado pelo servidor enquanto o detalhe é consultado novamente. */
  private atualizarReservaConfirmada(reserva?: Reserva, consumo?: ReservaDetalhe['consumo']): void {
    const atual = this.r();
    if (!atual || !reserva || reserva.id !== atual.id) return;
    const { status, entradaprevista, saidaprevista, checkin_em, checkout_em } = reserva;
    this.r.set({
      ...atual, status, entradaprevista, saidaprevista, checkin_em, checkout_em,
      consumo: consumo ?? atual.consumo,
    });
  }

  /** Expande os dados da pré-ficha enviada pelo hóspede. */
  protected readonly verFicha = signal(false);

  /** QR da pré-ficha — recepção exibe pro hóspede escanear no celular. */
  protected readonly qrFnrh = signal<{ url: string; qr_svg: string } | null>(null);
  protected readonly qrSrc = computed(() => {
    const svg = this.qrFnrh()?.qr_svg;
    return svg ? `data:image/svg+xml;utf8,${encodeURIComponent(svg)}` : '';
  });

  /** Pix direto da pousada no recebimento manual — copia-e-cola/QR com o
   *  valor digitado; sem chave configurada o bloco some silenciosamente. */
  protected readonly pixDados = signal<PixEstabelecimento | null>(null);
  protected readonly pixSrc = computed(() => {
    const svg = this.pixDados()?.qr_svg;
    return svg ? `data:image/svg+xml;utf8,${encodeURIComponent(svg)}` : '';
  });
  protected readonly pixCopiado = signal(false);

  /** Recarrega o copia-e-cola/QR — o valor digitado no form entra no payload,
   *  então o hóspede não precisa digitar nada no app do banco. */
  carregarPix(): void {
    const res = this.r();
    if (!res) return;
    const valor = Number(this.recebForm.controls.valor.value) || 0;
    if (valor > this.resumoPagamento().saldo || (this.manual() !== null && !valor)) return;
    const centavos = Math.round(valor * 100);
    this.leituraPix?.unsubscribe();
    this.pixDados.set(null);
    this.leituraPix = this.estabelecimentoApi
      .pix(centavos > 0 ? centavos : undefined, `RES${res.id}`)
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: (d) => this.pixDados.set(d),
        error: () => this.pixDados.set(null),
      });
  }

  copiarPixCopiaCola(): void {
    const copia = this.pixDados()?.copia_cola;
    if (!copia) return;
    void navigator.clipboard.writeText(copia).then(() => {
      this.pixCopiado.set(true);
      setTimeout(() => this.pixCopiado.set(false), 2000);
    });
  }

  abrirQrFnrh(): void {
    const res = this.r();
    if (!res || this.enviando()) return;
    this.enviando.set(true);
    this.reservasApi.fnrhQr(res.id).subscribe({
      next: (qr) => {
        if (this.id() !== res.id) return;
        this.enviando.set(false);
        this.qrFnrh.set(qr);
        this.modal.set('qr');
      },
      error: (e) => {
        this.enviando.set(false);
        this.notify.erro(e);
      },
    });
  }

  /** Envia (ou reenvia) o link da pré-ficha ao hóspede — e-mail sempre,
   * WhatsApp quando há consentimento transacional. */
  enviarPreCheckin(): void {
    const res = this.r();
    if (!res || this.enviando()) return;
    this.enviando.set(true);
    this.reservasApi.enviarPreCheckin(res.id).subscribe({
      next: () => {
        this.enviando.set(false);
        this.notify.ok('Link de pré-check-in enviado ao hóspede.');
      },
      error: (e) => {
        this.enviando.set(false);
        this.notify.erro(e);
      },
    });
  }

  /** Link público de pagamento da reserva — hóspede garante com cartão/Pix;
   *  a confirmação entra pelo webhook (visível em Pagamentos/financeiro). */
  protected readonly linkPag = computed(() => {
    const res = this.r();
    return res?.token_publico ? linkPagamento(res.token_publico) : '';
  });

  async copiarLinkPagamento(): Promise<void> {
    const url = this.linkPag();
    if (!url) return;
    try {
      await navigator.clipboard.writeText(url);
      this.notify.ok('Link de pagamento copiado.');
    } catch {
      this.notify.aviso('Não foi possível copiar — selecione e copie manualmente.');
    }
  }

  /** WhatsApp com a mensagem pronta — direto ao hóspede quando há telefone. */
  whatsappPagamento(): void {
    const res = this.r();
    const url = this.linkPag();
    if (!res || !url) return;
    const wa = whatsappUrl(
      res.cliente_telefone,
      msgLinkPagamento({
        hospede: res.cliente_nome,
        acomodacao: `${res.acomodacao_nome} Nº${res.acomodacao_numero}`,
        entrada: res.entradaprevista,
        saida: res.saidaprevista,
        url,
      }),
    );
    window.open(wa, '_blank', 'noopener');
  }

  /** Link público do voucher — documento da reserva para o hóspede. */
  protected readonly linkVoucher = computed(() => {
    const res = this.r();
    return res?.token_publico ? linkVoucher(res.token_publico) : '';
  });

  async copiarLinkVoucher(): Promise<void> {
    const url = this.linkVoucher();
    if (!url) return;
    try {
      await navigator.clipboard.writeText(url);
      this.notify.ok('Link do voucher copiado.');
    } catch {
      this.notify.aviso('Não foi possível copiar — selecione e copie manualmente.');
    }
  }

  protected readonly copiaAberta = signal(false);
  protected readonly destinatario = signal<Acompanhante | null>(null);
  protected readonly telefoneCopia = signal('');
  protected readonly consultandoCopia = signal(false);
  private consultaCopia = 0;
  protected readonly numeroCopia = computed(() => {
    const valor = this.telefoneCopia().trim();
    if (!/^\+?[\d ().-]+$/.test(valor)) return '';
    const n = valor.replace(/\D/g, '');
    if (valor.startsWith('+') && !n.startsWith('55')) return /^[1-9]\d{7,14}$/.test(n) ? n : '';
    const local = n.length > 11 && n.startsWith('55') ? n.slice(2) : n;
    return /^[1-9]\d(?:9\d{8}|[2-5]\d{7})$/.test(local) ? '55' + local : '';
  });

  protected fecharCopia(): void {
    this.copiaAberta.set(false);
    this.selecionarCopia(0);
  }

  protected selecionarCopia(id: number): void {
    const req = ++this.consultaCopia;
    const a = this.acompanhantes().find(x => x.id === id && x.idreserva === this.r()?.id);
    this.destinatario.set(a ?? null);
    this.telefoneCopia.set('');
    this.consultandoCopia.set(false);
    const cpf = a?.doc_numero?.replace(/\D/g, '');
    if (!a || a.doc_tipo !== 'cpf' || cpf?.length !== 11) return;
    this.consultandoCopia.set(true);
    this.clientesVoucher.listarClientes(cpf, 1, 2, true).pipe(takeUntilDestroyed(this.destroyRef)).subscribe({
      next: pagina => {
        if (req !== this.consultaCopia) return;
        this.consultandoCopia.set(false);
        const cliente = pagina.items[0];
        if (pagina.total === 1 && cliente && cliente.id !== this.r()?.idcliente &&
            cliente.cpf?.replace(/\D/g, '') === cpf &&
            cliente.nome.trim().toLowerCase() === a.nome.trim().toLowerCase()) {
          this.telefoneCopia.set(cliente.telefone ?? '');
        }
      },
      error: () => {
        if (req === this.consultaCopia) this.consultandoCopia.set(false);
      },
    });
  }

  protected abrirCopia(): void {
    const a = this.destinatario();
    const res = this.r();
    const numero = this.numeroCopia();
    const url = this.linkVoucher();
    if (!a || !res || !numero || !url || this.consultandoCopia() ||
        a.idreserva !== res.id || !this.acompanhantes().includes(a)) return;
    const texto = `Olá, ${a.nome.trim().split(/\s+/)[0]}! Segue uma cópia do voucher da reserva nº ${res.id} na Pousada Espírito do Mar. ${url}`;
    window.open('https://wa.me/' + numero + '?text=' + encodeURIComponent(texto), '_blank', 'noopener,noreferrer');
    this.fecharCopia();
  }

  whatsappVoucher(): void {
    const res = this.r();
    const url = this.linkVoucher();
    if (!res || !url) return;
    const wa = whatsappUrl(
      res.cliente_telefone,
      msgVoucher({
        hospede: res.cliente_nome,
        acomodacao: `${res.acomodacao_nome} Nº${res.acomodacao_numero}`,
        entrada: res.entradaprevista,
        saida: res.saidaprevista,
        url,
      }),
    );
    window.open(wa, '_blank', 'noopener');
  }

  /** Abre a foto do documento em nova aba (blob autenticado). */
  verDocumento(): void {
    const res = this.r();
    if (!res) return;
    this.reservasApi.fnrhDocumento(res.id).subscribe({
      next: (b) => window.open(URL.createObjectURL(b), '_blank'),
      error: (e) => this.notify.erro(e),
    });
  }

  /** Campos da pré-ficha exibidos no card (ordem + rótulo). */
  protected readonly fichaCampos: [string, string][] = [
    ['nome', 'Nome completo'],
    ['nascimento', 'Nascimento'],
    ['nacionalidade', 'Nacionalidade'],
    ['profissao', 'Profissão'],
    ['doc_tipo', 'Documento'],
    ['doc_numero', 'Nº documento'],
    ['doc_orgao', 'Órgão emissor'],
    ['cpf', 'CPF'],
    ['telefone', 'Telefone'],
    ['email', 'E-mail'],
    ['logradouro', 'Logradouro'],
    ['numero', 'Número'],
    ['complemento', 'Complemento'],
    ['bairro', 'Bairro'],
    ['cep', 'CEP'],
    ['cidade', 'Cidade'],
    ['uf', 'UF'],
    ['motivo', 'Motivo da viagem'],
    ['transporte', 'Transporte'],
    ['acompanhantes', 'Acompanhantes'],
    ['observacoes', 'Observações'],
  ];

  /** Linhas da pré-ficha só com os campos preenchidos. */
  fichaLinhas(ficha: Record<string, string>): [string, string][] {
    return this.fichaCampos.filter(([k]) => (ficha[k] ?? '').trim() !== '');
  }

  protected reenviarComunicacao(iditem: number): void {
    const id = this.id();
    if (id <= 0) return;
    this.enviando.set(true);
    this.comunicacaoApi.reenviarComunicacao(id, iditem).subscribe({
      next: () => {
        this.enviando.set(false);
        this.notify.ok('Mensagem reenfileirada para envio.');
        this.carregarExtras(this.r()!);
      },
      error: (e) => {
        this.enviando.set(false);
        this.notify.erro(e);
      },
    });
  }

  protected rotuloCanal(canal: ItemFila['canal']): string {
    return {
      email: 'E-mail',
      whatsapp: 'WhatsApp',
      sms: 'SMS',
      push: 'Push',
      inbox: 'Interna',
    }[canal];
  }

  protected statusTone(status: ItemFila['status']): 'ok' | 'warn' | 'erro' | 'mut' {
    switch (status) {
      case 'enviado':
        return 'ok';
      case 'pendente':
      case 'enviando':
        return 'warn';
      case 'falhou':
      case 'desconhecido':
      case 'cancelado':
        return 'erro';
      default:
        return 'mut';
    }
  }

  private fmtTs(iso: string | null | undefined): string {
    if (!iso) {
      return '—';
    }
    return new Intl.DateTimeFormat('pt-BR', {
      day: '2-digit',
      month: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
    }).format(new Date(iso));
  }

  /** Marco mais avançado da entrega — rótulo + horário para o stepper. */
  protected marcoFinal(c: ItemFila): string {
    if (c.lido_em) {
      return `Lido ${this.fmtTs(c.lido_em)}`;
    }
    if (c.entregue_em) {
      return `Entregue ${this.fmtTs(c.entregue_em)}`;
    }
    if (c.enviado_em) {
      return `Enviado ${this.fmtTs(c.enviado_em)}`;
    }
    return '—';
  }

  /** Descrição acessível do stepper (screen readers). */
  protected progressoDesc(c: ItemFila): string {
    return (
      `enviado ${this.fmtTs(c.enviado_em)}, ` +
      `entregue ${this.fmtTs(c.entregue_em)}, lido ${this.fmtTs(c.lido_em)}`
    );
  }

  protected rotuloStatus(status: ItemFila['status']): string {
    return {
      pendente: 'Na fila',
      enviando: 'Enviando',
      enviado: 'Enviado',
      falhou: 'Falhou',
      cancelado: 'Cancelado',
      suprimido: 'Suprimido',
      desconhecido: 'Resultado incerto',
    }[status];
  }

  protected rotuloTemplate(template: string): string {
    const mapa: Record<string, string> = {
      reserva_confirmada: 'Reserva confirmada',
      reserva_pagamento: 'Pagamento confirmado',
      reserva_cancelada: 'Reserva cancelada',
      reserva_expirada: 'Reserva expirada',
      lembrete_checkin: 'Lembrete de check-in',
      fnrh_link: 'Pré-check-in (FNRH)',
      checkout_link: 'Check-out online',
      pesquisa_satisfacao: 'Pesquisa de satisfação',
      pesquisa_lembrete: 'Lembrete de pesquisa',
      cobranca: 'Cobrança',
    };
    return mapa[template] ?? template;
  }

  // -- modais --------------------------------------------------------------------

  abrirModal(m: Exclude<Modal, null>): void {
    if (m === 'cancelar') {
      this.cancelarAdmin.set(false);
      this.adminForm.reset({ login_admin: '', senha_admin: '' });
    }
    if (m === 'checkin') {
      const reserva = this.r();
      if (!reserva || reserva.status !== 'p' || this.atualizandoReserva() || this.erroReserva() ||
          (!this.podeCheckin(reserva) && !this.auth.isAdmin())) return;
      this.erroCheckin.set(null);
      this.ecaBloqueio.set(false);
      const dia = this.hoje();
      this.propostaAntecipacao.set(this.calcularPropostaCheckin(dia));
      this.checkinForm.reset({
        modo: 'auto', data: dia, hora: '', autorizacao: '', motivoAntecipacao: '',
      });
    }
    this.modal.set(m);
  }

  fecharModal(): void {
    if (this.modal() === 'checkin' && this.enviando()) return;
    this.modal.set(null);
    this.enviando.set(false);
  }

  // -- check-in (mCheck-in.php: automático ou manual ±1 dia) ----------------------

  confirmarCheckin(): void {
    if (this.enviando() || this.modal() !== 'checkin') return;
    const id = this.id();
    this.erroCheckin.set(null);
    const v = this.checkinForm.getRawValue();
    let data: string | null = null;
    let hora: string | null = null;
    const proposta = this.propostaAntecipacao();
    const motivo = v.motivoAntecipacao.trim();
    if (proposta && (!this.auth.isAdmin() || motivo.length < 3 || motivo.length > 200)) {
      this.notify.erro(new Error('A antecipação exige um administrador e um motivo de 3 a 200 caracteres.'));
      return;
    }
    if (proposta && proposta.entrada !== this.hoje()) {
      this.notify.erro(new Error('A data passou da meia-noite. Reabra o check-in para conferir o acréscimo.'));
      return;
    }
    if (!proposta && v.modo === 'manual') {
      if (!v.data || !v.hora) {
        this.notify.erro(new Error('Informe a data e a hora do check-in.'));
        return;
      }
      const diff = Math.abs(new Date(v.data).getTime() - new Date(this.hoje()).getTime());
      if (diff > 86400000) {
        this.notify.erro(new Error('Check-in manual permite no máximo 1 dia de diferença.'));
        return;
      }
      data = v.data;
      hora = v.hora;
    }
    this.enviando.set(true);
    const antecipacao = proposta ? {
      entrada: proposta.entrada,
      entrada_prevista: proposta.entrada_prevista,
      saida_prevista: proposta.saida_prevista,
      idacomodacao: proposta.idacomodacao,
      acrescimo: proposta.acrescimo,
      motivo,
    } : undefined;
    this.reservasApi.checkin(id, data, hora, antecipacao).pipe(takeUntilDestroyed(this.destroyRef)).subscribe({
      next: reserva => {
        if (this.id() !== id) return;
        this.atualizarReservaConfirmada(reserva);
        this.enviando.set(false);
        this.notify.ok(proposta ? 'Check-in antecipado concluído na mesma reserva.' : 'Check-in realizado.');
        this.ecaBloqueio.set(false);
        this.fecharModal();
        this.recarregar();
      },
      error: (e) => {
        if (this.id() !== id) return;
        this.enviando.set(false);
        // ECA art. 82 — menor desacompanhado pede autorização documentada.
        const msg = String(e?.error?.erro?.mensagem ?? e?.message ?? '');
        if (/menor|ECA/i.test(msg)) {
          this.ecaBloqueio.set(true);
        } else {
          this.erroCheckin.set(msg || 'Não foi possível realizar o check-in. Tente novamente.');
        }
      },
    });
  }

  /** Registra a autorização dos pais (ECA) e refaz o check-in. */
  registrarAutorizacao(): void {
    const doc = this.checkinForm.value.autorizacao?.trim();
    if (!doc) return;
    this.enviando.set(true);
    const id = this.id();
    this.reservasApi.autorizacaoMenor(id, doc).pipe(takeUntilDestroyed(this.destroyRef)).subscribe({
      next: () => {
        if (this.id() !== id) return;
        this.enviando.set(false);
        this.confirmarCheckin();
      },
      error: (e) => {
        this.enviando.set(false);
        this.notify.erro(e);
      },
    });
  }

  // -- check-out (mCheck-out.php) --------------------------------------------------

  protected podeReceberNoCheckout(): boolean {
    const nivel = this.auth.user()?.nivel;
    return nivel === 1 || nivel === 2;
  }

  protected saldoCheckout(): number {
    const recebido = this.resumoPagamento().pago;
    return Math.max(0, Math.round((this.totalFinal() - recebido) * 100) / 100);
  }

  protected checkoutBloqueado(): boolean {
    const v = this.checkoutForm.getRawValue();
    return this.enviando() || this.checkoutForm.invalid || this.atualizandoReserva() || this.erroReserva() ||
      (v.registrar_saldo && (!this.recebimentosProntos() || !v.idconta_financeira || this.saldoCheckout() <= 0));
  }

  abrirCheckout(): void {
    const id = this.id();
    this.recarregarRecebimentos();
    this.pagamentosApi.listarPagamentos(true).pipe(takeUntilDestroyed(this.destroyRef)).subscribe({
      next: (p) => {
        if (this.id() !== id) return;
        this.pagamentos.set(p);
        this.custosAdicionais.set(false);
        this.adicionaisCheckout.set([]);
        this.checkoutForm.reset({ idforma_pagamento: 0, desconto: 0, registrar_saldo: false, idconta_financeira: 0 });
        this.modal.set('checkout');
      },
      error: (e) => this.notify.erro(e),
    });
  }

  toggleCustos(): void {
    const on = !this.custosAdicionais();
    this.custosAdicionais.set(on);
    this.adicionaisCheckout.set(on ? [{ motivo: '', valor: 0 }] : []);
  }
  addAdicional(): void {
    this.adicionaisCheckout.update((xs) => [...xs, { motivo: '', valor: 0 }]);
  }
  removerAdicional(i: number): void {
    this.adicionaisCheckout.update((xs) => xs.filter((_, j) => j !== i));
  }
  editAdMotivo(i: number, e: Event): void {
    const v = (e.target as HTMLInputElement).value;
    this.adicionaisCheckout.update((xs) => xs.map((a, j) => (j === i ? { ...a, motivo: v } : a)));
  }
  editAdValor(i: number, e: Event): void {
    const v = Number((e.target as HTMLInputElement).value) || 0;
    this.adicionaisCheckout.update((xs) => xs.map((a, j) => (j === i ? { ...a, valor: v } : a)));
  }

  confirmarCheckout(): void {
    if (this.checkoutBloqueado()) return;
    const id = this.id();
    const v = this.checkoutForm.getRawValue();
    const usuario = this.auth.user()?.id;
    this.enviando.set(true);
    this.reservasApi
      .checkout(id, {
        idforma_pagamento: v.idforma_pagamento,
        total_desconto: v.desconto || null,
        ...(v.registrar_saldo ? { recebimento: {
          idconta_financeira: v.idconta_financeira,
          saldo_confirmado: this.saldoCheckout().toFixed(2),
        } } : {}),
        adicionais: this.adicionaisCheckout().filter((a) => a.motivo.trim() && a.valor > 0),
      })
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: resultado => {
          this.checkoutsConfirmados.confirmar(resultado?.reserva, id, usuario);
          if (this.id() !== id) return;
          this.atualizarReservaConfirmada(resultado?.reserva, resultado?.consumo);
          this.notify.ok('Check-out concluído.');
          this.fecharModal();
          this.recarregar();
        },
        error: (e) => {
          if (this.id() !== id) return;
          this.enviando.set(false);
          this.notify.erro(e);
        },
      });
  }

  // -- dados do check-in / check-out (mDadosCheckin/mDadosCheckout) ----------------

  /** Busca no log de auditoria quem executou a ação nesta reserva. */
  abrirDados(acao: 'checkin' | 'checkout'): void {
    this.realizador.set(null);
    this.modal.set(acao === 'checkin' ? 'dados-checkin' : 'dados-checkout');
    this.relatoriosApi
      .logs({ tabela: 'reserva', acao, idtabela: this.id(), porPagina: 1 })
      .subscribe({
        next: (p) => this.realizador.set(p.items[0]?.funcionario_nome ?? null),
        error: () => undefined,
      });
  }

  baixarComprovante(): void {
    const res = this.r();
    if (!res) return;
    this.pagamentosApi.comprovanteTexto(res.id).subscribe({
      next: (texto) => {
        const nome = res.consumo?.comprovante ?? `comprovante_${res.id}.txt`;
        const url = URL.createObjectURL(new Blob([texto], { type: 'text/plain' }));
        const a = document.createElement('a');
        a.href = url;
        a.download = nome;
        a.click();
        URL.revokeObjectURL(url);
      },
      error: (e) => this.notify.erro(e),
    });
  }

  // -- cancelar (mCancelarReserva / mCancelarReservaAdministrador) ------------------

  /** SIM — se em estadia sem ser admin, revela o form de credenciais (legado). */
  simCancelar(): void {
    const res = this.r();
    const precisaAdmin = !!res?.checkin_em && !res?.checkout_em && !this.auth.isAdmin();
    if (precisaAdmin) {
      this.cancelarAdmin.set(true);
    } else {
      this.confirmarCancelar();
    }
  }

  confirmarCancelar(): void {
    const v = this.adminForm.getRawValue();
    this.enviando.set(true);
    this.reservasApi
      .cancelarReserva(this.id(), {
        login_admin: this.cancelarAdmin() ? v.login_admin : null,
        senha_admin: this.cancelarAdmin() ? v.senha_admin : null,
      })
      .subscribe({
        next: () => {
          this.notify.ok('Reserva cancelada.');
          this.fecharModal();
          this.recarregar();
        },
        error: (e) => {
          this.enviando.set(false);
          this.notify.erro(e);
        },
      });
  }

  // -- consumo ----------------------------------------------------------------------

  registrarItem(): void {
    if (this.itemForm.invalid) return;
    const v = this.itemForm.getRawValue();
    this.reservasApi.registrarItemConsumido(this.id(), v.iditem_frigobar, v.quantidade).subscribe({
      next: () => {
        this.notify.ok('Consumo lançado.');
        this.itemForm.reset({ iditem_frigobar: 0, quantidade: 1 });
        this.recarregar();
      },
      error: (e) => this.notify.erro(e),
    });
  }

  /** Lançamento avulso na conta durante a estadia (consumo adicional). */
  lancarAdicional(): void {
    const v = this.adicionalForm.getRawValue();
    this.reservasApi.lancarAdicional(this.id(), v.motivo, v.valor).subscribe({
      next: () => {
        this.notify.ok('Adicional lançado.');
        this.adicionalForm.reset({ motivo: '', valor: 0 });
        this.recarregar();
      },
      error: (e) => this.notify.erro(e),
    });
  }

  /** Reimprime os tickets de produção — um por impressora de setor. */
  reimprimirProducao(): void {
    this.impressorasApi.imprimirProducao(this.id()).subscribe({
      next: (r) => this.notify.ok(r.mensagem),
      error: (e) => this.notify.erro(e),
    });
  }

  // -- registro de hóspedes (acompanhantes + FNRH) ------------------------------

  adicionarAcompanhante(): void {
    if (this.acompForm.invalid) return;
    const v = this.acompForm.getRawValue();
    this.reservasApi
      .adicionarAcompanhante(this.id(), {
        nome: v.nome.trim(),
        data_nascimento: v.data_nascimento || null,
        parentesco: v.parentesco || null,
        doc_tipo: v.doc_tipo || null,
        doc_numero: v.doc_numero || null,
      })
      .subscribe({
        next: (a) => {
          this.acompanhantes.update((xs) => [...xs, a]);
          this.acompForm.reset({
            nome: '',
            data_nascimento: '',
            parentesco: '',
            doc_tipo: '',
            doc_numero: '',
          });
          this.notify.ok('Acompanhante adicionado.');
        },
        error: (e) => this.notify.erro(e),
      });
  }

  removerAcompanhante(a: Acompanhante): void {
    this.reservasApi.removerAcompanhante(a.id).subscribe({
      next: () => {
        if (this.destinatario()?.id === a.id) this.fecharCopia();
        this.acompanhantes.update((xs) => xs.filter((x) => x.id !== a.id));
        this.notify.ok('Acompanhante removido.');
      },
      error: (e) => this.notify.erro(e),
    });
  }

  abrirFnrh(): void {
    this.fnrhForm.reset({ motivo_viagem: '', placa_veiculo: '' });
    this.modal.set('fnrh');
  }

  /** Emite a ficha (snapshot imutável no servidor) e já abre a impressão. */
  emitirFnrh(): void {
    const v = this.fnrhForm.getRawValue();
    this.enviando.set(true);
    this.reservasApi
      .emitirFnrh(this.id(), {
        motivo_viagem: v.motivo_viagem || null,
        placa_veiculo: v.placa_veiculo || null,
      })
      .subscribe({
        next: (f) => {
          this.fichas.update((xs) => [f, ...xs]);
          this.notify.ok('Ficha FNRH emitida.');
          this.fecharModal();
          imprimirFnrh(f, this.identidade);
        },
        error: (e) => {
          this.enviando.set(false);
          this.notify.erro(e);
        },
      });
  }

  imprimirFnrh(f: Fnrh): void {
    imprimirFnrh(f, this.identidade);
  }

  retencaoAte(emitidaEm: string): string {
    const d = new Date(emitidaEm);
    d.setFullYear(d.getFullYear() + this.retencaoAnos());
    return d.toLocaleDateString('pt-BR');
  }

  exportarSne(): void {
    if (!this.sneIni || !this.sneFim) return;
    this.reservasApi.exportarFnrh(this.sneIni, this.sneFim).subscribe({
      next: (csv) => {
        const url = URL.createObjectURL(new Blob([csv], { type: 'text/csv' }));
        const a = document.createElement('a');
        a.href = url;
        a.download = `fnrh-sne-${this.sneIni}_${this.sneFim}.csv`;
        a.click();
        URL.revokeObjectURL(url);
      },
      error: (e) => this.notify.erro(e),
    });
  }

  rotuloDoc(t: string): string {
    return TIPOS_DOCUMENTO[t as TipoDocumento] ?? t;
  }

  rotulo(s: string): string {
    return STATUS_RESERVA[s as keyof typeof STATUS_RESERVA]?.rotulo ?? s;
  }

  iniciarTour(): void {
    this.tour.iniciar([
      {
        popover: {
          title: 'Ficha da reserva',
          description:
            'Aqui você resolve <b>toda a vida da reserva</b> numa só tela: ' +
            'check-in, pagamento, hóspedes, consumo e comunicação.',
        },
      },
      {
        element: '#tour-acoes',
        popover: {
          title: 'Ações do status',
          description:
            'Os botões mudam conforme a reserva anda: <b>Check-in</b> quando ' +
            'chega, <b>Check-out</b> na saída e <b>Cancelar</b> enquanto estiver ' +
            'ativa.',
          side: 'bottom',
        },
      },
      {
        element: '#tour-pagamento',
        popover: {
          title: 'Cobrança online',
          description:
            'Gere o <b>link de pagamento</b> (Stripe/Pix), envie por WhatsApp ' +
            'e acompanhe tentativas e confirmações — o status atualiza ' +
            'sozinho pelo webhook.',
          side: 'top',
        },
      },
      {
        element: '#tour-hospedes',
        popover: {
          title: 'Registro de hóspedes (FNRH)',
          description:
            'Envie o <b>link ou QR de pré-check-in</b> — o hóspede preenche ' +
            'documentos e foto antes de chegar. Quando estiver tudo certo, ' +
            '<b>emitir FNRH</b> transmite ao SERPRO.',
          side: 'top',
        },
      },
      {
        element: '#tour-consumo',
        popover: {
          title: 'Conta do hóspede',
          description:
            'Frigobar, lavanderia e consumos lançados no quarto entram aqui — ' +
            'e fecham a conta no check-out junto com as diárias.',
          side: 'top',
        },
      },
    ]);
  }
}
