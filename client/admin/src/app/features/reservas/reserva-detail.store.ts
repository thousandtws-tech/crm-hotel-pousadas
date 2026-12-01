// Lógica e estado de reserva-detail — separada da camada de UI (reserva-detail.component.ts).
// O componente herda os membros; templates e comportamento não mudam.
import { inject, signal, computed, input, output, OnInit, effect, Directive, DestroyRef } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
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
  ReservaDetalhe,
} from '@core/models/reservas.models';
import { NotifyService } from '@core/services/notify.service';
import { RealtimeService } from '@core/services/realtime.service';
import { TourService } from '@core/services/tour.service';
import { AuthStore } from '@core/services/auth.store';
import { imprimirFnrh } from '@shared/utils/fnrh-print';
import { switchMap, debounceTime } from 'rxjs';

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
        const id = this.id();
        if (id > 0) {
          this.reservasApi.buscarReserva(id).subscribe({
            next: (r) => {
              this.r.set(r);
              this.carregarExtras(r);
            },
            error: () => undefined,
          });
        }
      }
    });
  }
  private readonly estabelecimentoApi = inject(EstabelecimentoApi);
  private readonly destroyRef = inject(DestroyRef);
  private readonly financeiroApi = inject(FinanceiroApi);
  private readonly frigobaresApi = inject(FrigobaresApi);
  private readonly impressorasApi = inject(ImpressorasApi);
  private readonly pagamentosApi = inject(PagamentosApi);
  private readonly relatoriosApi = inject(RelatoriosApi);
  private readonly reservasApi = inject(ReservasApi);
  private readonly comunicacaoApi = inject(ComunicacaoApi);
  private readonly tour = inject(TourService);
  private readonly notify = inject(NotifyService);
  private readonly route = inject(ActivatedRoute);
  protected readonly auth = inject(AuthStore);
  private readonly fb = inject(FormBuilder);

  /** Id injetado quando embutido em painel (ex.: lista de reservas) —
   *  quando presente anula o parâmetro `id` da rota. */
  readonly idres = input<number | null>(null);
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
  protected readonly itens = signal<ItemConsumido[]>([]);
  protected readonly adicionaisList = signal<AdicionalConsumo[]>([]);
  protected readonly itensFrigobar = signal<ItemFrigobarView[]>([]);
  protected readonly carregando = signal(true);
  protected readonly num = num;

  // modais
  protected readonly modal = signal<Modal>(null);
  protected readonly enviando = signal(false);
  protected readonly checkinFake = signal(false);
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
  private contasCarregadas = false;
  private pagamentosCarregados = false;
  protected readonly recebArquivo = signal<File | null>(null);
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
  });
  protected readonly checkoutForm = this.fb.nonNullable.group({
    idforma_pagamento: [0, Validators.min(1)],
    desconto: [0, Validators.min(0)],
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

  /** Check-in só liberado a partir da data de entrada prevista (legado). */
  podeCheckin(res: ReservaDetalhe): boolean {
    return this.hoje() >= res.entradaprevista.slice(0, 10);
  }

  hoje(): string {
    return new Date().toISOString().slice(0, 10);
  }
  hojeMenosUm(): string {
    return new Date(Date.now() - 86400000).toISOString().slice(0, 10);
  }

  /** Diárias efetivas: check-in → hoje, mínimo 1 (regra do mCheck-out.php). */
  diarias(): number {
    const cin = this.r()?.checkin_em;
    if (!cin) return 1;
    const diff = Math.floor(
      (new Date(this.hoje()).getTime() - new Date(cin.slice(0, 10)).getTime()) / 86400000,
    );
    return Math.max(1, diff);
  }

  /** Total do check-out — mesma fórmula do backend (estadia + itens +
   *  adicionais já lançados + adicionais do modal - desconto). */
  totalFinal(): number {
    const c = this.r()?.consumo;
    if (!c) return 0;
    const novos = this.adicionaisCheckout().reduce((s, a) => s + (a.valor || 0), 0);
    const t =
      num(c.valor_estadia) +
      num(c.valor_itens) +
      num(c.valor_adicional) +
      novos -
      (this.checkoutForm.value.desconto || 0);
    return Math.max(0, t);
  }

  ngOnInit(): void {
    const embutido = this.idres();
    const fonte =
      embutido != null
        ? this.reservasApi.buscarReserva(embutido)
        : this.route.paramMap.pipe(
            switchMap((p) => this.reservasApi.buscarReserva(Number(p.get('id')))),
          );
    fonte.subscribe({
      next: (r) => {
        this.id.set(r.id);
        this.r.set(r);
        this.carregarExtras(r);
        this.carregarPix();
      },
      error: (e) => {
        this.carregando.set(false);
        this.notify.erro(e);
      },
    });
    this.recebForm.controls.valor.valueChanges
      .pipe(debounceTime(500), takeUntilDestroyed(this.destroyRef))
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
      void this.router.navigate(['../'], { relativeTo: this.route });
      return;
    }
    void this.router.navigate(['/reservas']);
  }

  private carregarExtras(res: ReservaDetalhe): void {
    this.carregando.set(true);
    this.reservasApi.itensConsumidos(res.id).subscribe({
      next: (i) => this.itens.set(i),
      error: () => undefined,
    });
    this.reservasApi.adicionais(res.id).subscribe({
      next: (a) => this.adicionaisList.set(a),
      error: () => undefined,
    });
    this.reservasApi.listarAcompanhantes(res.id).subscribe({
      next: (a) => this.acompanhantes.set(a),
      error: () => undefined,
    });
    this.reservasApi.fnrhReserva(res.id).subscribe({
      next: (f) => this.fichas.set(f),
      error: () => undefined,
    });
    this.recarregarRecebimentos();
    if (!this.contasCarregadas) {
      this.contasCarregadas = true;
      this.financeiroApi.listarContasFinanceiras(false).subscribe({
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
        },
        error: () => {
          this.contasCarregadas = false;
        },
      });
    }
    if (!this.pagamentosCarregados) {
      this.pagamentosCarregados = true;
      this.pagamentosApi.listarPagamentos(true).subscribe({
        next: (p) => {
          this.pagamentos.set(p);
          // O QR Pix ao lado é o trilho dominante do recebimento manual —
          // pré-seleciona Pix; a recepção troca quando for dinheiro/outra via.
          if (!this.recebForm.controls.idforma_pagamento.value) {
            const pix = p.find((x) => x.nome.trim().toLowerCase() === 'pix');
            if (pix) this.recebForm.controls.idforma_pagamento.setValue(pix.id);
          }
        },
        error: () => {
          this.pagamentosCarregados = false;
        },
      });
    }
    this.comunicacaoApi.comunicacoesReserva(res.id).subscribe({
      next: (c) => this.comunicacoes.set(c),
      error: () => undefined,
    });
    this.estabelecimentoApi.obterEstabelecimento().subscribe({
      next: (e) => this.retencaoAnos.set(e?.retencao_dados_anos ?? 5),
      error: () => undefined,
    });
    if (res.status === 'i') {
      this.frigobaresApi.listarFrigobares().subscribe({
        next: (fs) => {
          const f = fs.find((x) => x.idacomodacao === res.idacomodacao && x.ativo);
          if (f) {
            this.frigobaresApi.itensFrigobar(f.id).subscribe({
              next: (its) => this.itensFrigobar.set(its.filter((i) => i.ativo && i.quantidade > 0)),
              error: () => undefined,
            });
          }
        },
        error: () => undefined,
      });
    }
    this.carregando.set(false);
  }

  /** Preenche o valor com o saldo restante (total − já recebido) — o caso
   *  comum é quitar ou receber o sinal exato; a recepção ajusta se divergir.
   *  Só preenche se o campo estiver vazio para não atropelar digitação. */
  private preencherValorSugerido(): void {
    if (this.recebForm.controls.valor.value) return;
    const r = this.r();
    if (!r) return;
    const total =
      Number(r.consumo?.valor_estadia ?? (r as { valor_total?: string }).valor_total ?? 0) || 0;
    const recebido = this.recebimentos().reduce((s, b) => s + Number(b.valor), 0);
    const saldo = Math.max(0, Math.round((total - recebido) * 100) / 100);
    if (saldo > 0) this.recebForm.controls.valor.setValue(saldo);
  }

  private recarregarRecebimentos(): void {
    this.reservasApi.listarRecebimentos(this.id()).subscribe({
      next: (b) => {
        this.recebimentos.set(b);
        this.preencherValorSugerido();
      },
      error: () => undefined,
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
    if (this.recebForm.invalid || this.enviando()) return;
    this.enviando.set(true);
    const arquivo = this.recebArquivo();
    const lancar = (comprovante: string | null) => {
      const v = this.recebForm.getRawValue();
      this.reservasApi
        .registrarRecebimento(this.id(), {
          idconta_financeira: Number(v.idconta_financeira),
          valor: Number(v.valor),
          idforma_pagamento: v.idforma_pagamento || null,
          observacao: v.observacao?.trim() || null,
          comprovante,
        })
        .subscribe({
          next: () => {
            this.notify.ok('Recebimento registrado — já consta no financeiro.');
            const contaAtual = this.recebForm.controls.idconta_financeira.value || 0;
            const formaAtual = this.recebForm.controls.idforma_pagamento.value ?? null;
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
      this.reservasApi.uploadComprovanteRecebimento(this.id(), arquivo).subscribe({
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
    this.reservasApi.buscarReserva(this.id()).subscribe({
      next: (r) => {
        this.r.set(r);
        this.carregarExtras(r);
      },
      error: (e) => this.notify.erro(e),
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
    const centavos = Math.round(valor * 100);
    this.estabelecimentoApi
      .pix(centavos > 0 ? centavos : undefined, `RES${res.id}`)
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
      this.ecaBloqueio.set(false);
      this.checkinForm.reset({ modo: 'auto', data: this.hoje(), hora: '', autorizacao: '' });
    }
    this.modal.set(m);
  }

  fecharModal(): void {
    this.modal.set(null);
    this.enviando.set(false);
  }

  mostrarCheckinFake(): void {
    this.checkinFake.set(true);
    setTimeout(() => this.checkinFake.set(false), 4000);
  }

  // -- check-in (mCheck-in.php: automático ou manual ±1 dia) ----------------------

  confirmarCheckin(): void {
    const v = this.checkinForm.getRawValue();
    let data: string | null = null;
    let hora: string | null = null;
    if (v.modo === 'manual') {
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
    this.reservasApi.checkin(this.id(), data, hora).subscribe({
      next: () => {
        this.notify.ok('Check-in realizado.');
        this.ecaBloqueio.set(false);
        this.fecharModal();
        this.recarregar();
      },
      error: (e) => {
        this.enviando.set(false);
        // ECA art. 82 — menor desacompanhado pede autorização documentada.
        const msg = String(e?.error?.erro?.mensagem ?? e?.message ?? '');
        if (/menor|ECA|autoriza/i.test(msg)) {
          this.ecaBloqueio.set(true);
        } else {
          this.notify.erro(e);
        }
      },
    });
  }

  /** Registra a autorização dos pais (ECA) e refaz o check-in. */
  registrarAutorizacao(): void {
    const doc = this.checkinForm.value.autorizacao?.trim();
    if (!doc) return;
    this.enviando.set(true);
    this.reservasApi.autorizacaoMenor(this.id(), doc).subscribe({
      next: () => this.confirmarCheckin(),
      error: (e) => {
        this.enviando.set(false);
        this.notify.erro(e);
      },
    });
  }

  // -- check-out (mCheck-out.php) --------------------------------------------------

  abrirCheckout(): void {
    this.pagamentosApi.listarPagamentos(true).subscribe({
      next: (p) => {
        this.pagamentos.set(p);
        this.custosAdicionais.set(false);
        this.adicionaisCheckout.set([]);
        this.checkoutForm.reset({ idforma_pagamento: 0, desconto: 0 });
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
    const v = this.checkoutForm.getRawValue();
    this.enviando.set(true);
    this.reservasApi
      .checkout(this.id(), {
        idforma_pagamento: v.idforma_pagamento,
        total_desconto: v.desconto || null,
        adicionais: this.adicionaisCheckout().filter((a) => a.motivo.trim() && a.valor > 0),
      })
      .subscribe({
        next: () => {
          this.notify.ok('Check-out concluído.');
          this.fecharModal();
          this.recarregar();
        },
        error: (e) => {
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
          imprimirFnrh(f);
        },
        error: (e) => {
          this.enviando.set(false);
          this.notify.erro(e);
        },
      });
  }

  imprimirFnrh(f: Fnrh): void {
    imprimirFnrh(f);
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
