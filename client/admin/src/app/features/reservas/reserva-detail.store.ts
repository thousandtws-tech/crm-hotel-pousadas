// Lógica e estado de reserva-detail — separada da camada de UI (reserva-detail.component.ts).
// O componente herda os membros; templates e comportamento não mudam.
import { inject, computed, effect } from '@angular/core';
import { FormBuilder } from '@angular/forms';
import { ActivatedRoute, Router } from '@angular/router';
import { Validators } from '@angular/forms';
import { EstabelecimentoApi } from '@core/api/estabelecimento.api';
import { FrigobaresApi } from '@core/api/frigobares.api';
import { ImpressorasApi } from '@core/api/impressoras.api';
import { PagamentosApi } from '@core/api/pagamentos.api';
import { RelatoriosApi } from '@core/api/relatorios.api';
import { ReservasApi } from '@core/api/reservas.api';
import { ComunicacaoApi } from '@core/api/comunicacao.api';
import { ItemFila } from '@core/models/comunicacao.models';
import { STATUS_RESERVA } from '@core/models/reservas.models';
import { num } from '@core/utils/num.utils';
import { linkPagamento, msgLinkPagamento, whatsappUrl } from '@core/utils/link-pagamento.utils';
import { TIPOS_DOCUMENTO, TipoDocumento } from '@core/models/clientes.models';
import { ItemFrigobarView } from '@core/models/frigobares.models';
import { FormaPagamento } from '@core/models/pagamentos.models';
import { Acompanhante, AdicionalConsumo, Fnrh, ItemConsumido, ReservaDetalhe } from '@core/models/reservas.models';
import { NotifyService } from '@core/services/notify.service';
import { RealtimeService } from '@core/services/realtime.service';
import { TourService } from '@core/services/tour.service';
import { AuthStore } from '@core/services/auth.store';
import { imprimirFnrh } from '@shared/utils/fnrh-print';
import { switchMap } from 'rxjs';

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
import { patchState, signalStore, withComputed, withHooks, withMethods, withProps, withState } from '@ngrx/signals';

function fmtTs (iso: string | null | undefined): string {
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

interface ReservaDetailState {
  id: number;
  r: ReservaDetalhe | null;
  itens: ItemConsumido[];
  adicionaisList: AdicionalConsumo[];
  itensFrigobar: ItemFrigobarView[];
  carregando: boolean;
  modal: Modal;
  enviando: boolean;
  checkinFake: boolean;
  ecaBloqueio: boolean;
  realizador: string | null;
  pagamentos: FormaPagamento[];
  custosAdicionais: boolean;
  adicionaisCheckout: AdicionalLinha[];
  cancelarAdmin: boolean;
  acompanhantes: Acompanhante[];
  fichas: Fnrh[];
  comunicacoes: ItemFila[];
  retencaoAnos: number;
  verFicha: boolean;
  qrFnrh: { url: string; qr_svg: string } | null;
}

export const ReservaDetailStore = signalStore(
  withState<ReservaDetailState>({
    id: 0,
    r: null,
    itens: [],
    adicionaisList: [],
    itensFrigobar: [],
    carregando: true,
    modal: null,
    enviando: false,
    checkinFake: false,
    ecaBloqueio: false,
    realizador: null,
    pagamentos: [],
    custosAdicionais: false,
    adicionaisCheckout: [],
    cancelarAdmin: false,
    acompanhantes: [],
    fichas: [],
    comunicacoes: [],
    retencaoAnos: 5,
    verFicha: false,
    qrFnrh: null,
  }),
  withProps(() => {
      const fb = inject(FormBuilder);
    return {
      num: num,
      sneIni: '',
      sneFim: '',
      motivosViagem: MOTIVOS_VIAGEM,
      parentescos: PARENTESCOS,
      tiposDoc: TIPOS_DOC,
      itemForm: fb.nonNullable.group({
    iditem_frigobar: [0, Validators.min(1)],
    quantidade: [1, [Validators.required, Validators.min(1)]],
  }),
      adicionalForm: fb.nonNullable.group({
    motivo: ['', Validators.required],
    valor: [0, [Validators.required, Validators.min(0.01)]],
  }),
      checkinForm: fb.nonNullable.group({
    modo: ['auto' as 'auto' | 'manual'],
    data: [''],
    hora: [''],
    autorizacao: [''],
  }),
      checkoutForm: fb.nonNullable.group({
    idforma_pagamento: [0, Validators.min(1)],
    desconto: [0, Validators.min(0)],
  }),
      adminForm: fb.nonNullable.group({
    login_admin: ['', Validators.required],
    senha_admin: ['', Validators.required],
  }),
      acompForm: fb.nonNullable.group({
    nome: ['', Validators.required],
    data_nascimento: [''],
    parentesco: [''],
    doc_tipo: [''],
    doc_numero: [''],
  }),
      fnrhForm: fb.nonNullable.group({
    motivo_viagem: [''],
    placa_veiculo: [''],
  }),
      fichaCampos: <[string, string][]>[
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
  ],
    };
  }),
  withComputed((store) => ({
    colegasVendo: computed(() => {
      const auth = inject(AuthStore);
      const router = inject(Router);
      const rt = inject(RealtimeService);
    const meu = String(auth.user()?.id ?? '');
    const rota = router.url.split('?')[0];
    return rt
      .presentes()
      .filter((p) => p.id !== meu && p.tela === rota)
      .map((p) => p.nome);
  }),
  })),
  withComputed((store) => ({
    qrSrc: computed(() => {
    const svg = store.qrFnrh()?.qr_svg;
    return svg ? `data:image/svg+xml;utf8,${encodeURIComponent(svg)}` : '';
  }),
  })),
  withComputed((store) => ({
    linkPag: computed(() => {
    const res = store.r();
    return res?.token_publico ? linkPagamento(res.token_publico) : '';
  }),
  })),
  withMethods(
    (store,
      rt = inject(RealtimeService),
      router = inject(Router),
      estabelecimentoApi = inject(EstabelecimentoApi),
      frigobaresApi = inject(FrigobaresApi),
      impressorasApi = inject(ImpressorasApi),
      pagamentosApi = inject(PagamentosApi),
      relatoriosApi = inject(RelatoriosApi),
      reservasApi = inject(ReservasApi),
      comunicacaoApi = inject(ComunicacaoApi),
      tour = inject(TourService),
      notify = inject(NotifyService),
      route = inject(ActivatedRoute),
      auth = inject(AuthStore),
      fb = inject(FormBuilder),
    ) => {
      return {
        alternarVerFicha(): void {
                patchState(store, { verFicha: !store.verFicha() });
              },

        /** Valor unitário do item do frigobar selecionado (exibição no form). */
        valorItem(): number {
            const id = Number(store.itemForm.value.iditem_frigobar ?? 0);
            const it = store.itensFrigobar().find((i) => i.id === id);
            return it ? num(it.valor_unitario) : 0;
          },
        /** Check-in só liberado a partir da data de entrada prevista (legado). */
        podeCheckin(res: ReservaDetalhe): boolean {
            return this.hoje() >= res.entradaprevista.slice(0, 10);
          },
        hoje(): string {
            return new Date().toISOString().slice(0, 10);
          },
        hojeMenosUm(): string {
            return new Date(Date.now() - 86400000).toISOString().slice(0, 10);
          },
        /** Diárias efetivas: check-in → hoje, mínimo 1 (regra do mCheck-out.php). */
        diarias(): number {
            const cin = store.r()?.checkin_em;
            if (!cin) return 1;
            const diff = Math.floor(
              (new Date(this.hoje()).getTime() - new Date(cin.slice(0, 10)).getTime()) / 86400000,
            );
            return Math.max(1, diff);
          },
        /** Total do check-out — mesma fórmula do backend (estadia + itens +
           *  adicionais já lançados + adicionais do modal - desconto). */
        totalFinal(): number {
            const c = store.r()?.consumo;
            if (!c) return 0;
            const novos = store.adicionaisCheckout().reduce((s, a) => s + (a.valor || 0), 0);
            const t =
              num(c.valor_estadia) +
              num(c.valor_itens) +
              num(c.valor_adicional) +
              novos -
              (store.checkoutForm.value.desconto || 0);
            return Math.max(0, t);
          },
        carregarExtras(res: ReservaDetalhe): void {
            patchState(store, { carregando: true });
            reservasApi.itensConsumidos(res.id).subscribe({
              next: (i) => patchState(store, { itens: i }),
              error: () => undefined,
            });
            reservasApi.adicionais(res.id).subscribe({
              next: (a) => patchState(store, { adicionaisList: a }),
              error: () => undefined,
            });
            reservasApi.listarAcompanhantes(res.id).subscribe({
              next: (a) => patchState(store, { acompanhantes: a }),
              error: () => undefined,
            });
            reservasApi.fnrhReserva(res.id).subscribe({
              next: (f) => patchState(store, { fichas: f }),
              error: () => undefined,
            });
            comunicacaoApi.comunicacoesReserva(res.id).subscribe({
              next: (c) => patchState(store, { comunicacoes: c }),
              error: () => undefined,
            });
            estabelecimentoApi.obterEstabelecimento().subscribe({
              next: (e) => patchState(store, { retencaoAnos: e.retencao_dados_anos ?? 5 }),
              error: () => undefined,
            });
            if (res.status === 'i') {
              frigobaresApi.listarFrigobares().subscribe({
                next: (fs) => {
                  const f = fs.find((x) => x.idacomodacao === res.idacomodacao && x.ativo);
                  if (f) {
                    frigobaresApi.itensFrigobar(f.id).subscribe({
                      next: (its) => patchState(store, { itensFrigobar: its.filter((i) => i.ativo && i.quantidade > 0) }),
                      error: () => undefined,
                    });
                  }
                },
                error: () => undefined,
              });
            }
            patchState(store, { carregando: false });
          },
        recarregar(): void {
            reservasApi.buscarReserva(store.id()).subscribe({
              next: (r) => {
                patchState(store, { r: r });
                this.carregarExtras(r);
              },
              error: (e) => notify.erro(e),
            });
          },
        abrirQrFnrh(): void {
            const res = store.r();
            if (!res || store.enviando()) return;
            patchState(store, { enviando: true });
            reservasApi.fnrhQr(res.id).subscribe({
              next: (qr) => {
                patchState(store, { enviando: false });
                patchState(store, { qrFnrh: qr });
                patchState(store, { modal: 'qr' });
              },
              error: (e) => {
                patchState(store, { enviando: false });
                notify.erro(e);
              },
            });
          },
        /** Envia (ou reenvia) o link da pré-ficha ao hóspede — e-mail sempre,
           * WhatsApp quando há consentimento transacional. */
        enviarPreCheckin(): void {
            const res = store.r();
            if (!res || store.enviando()) return;
            patchState(store, { enviando: true });
            reservasApi.enviarPreCheckin(res.id).subscribe({
              next: () => {
                patchState(store, { enviando: false });
                notify.ok('Link de pré-check-in enviado ao hóspede.');
              },
              error: (e) => {
                patchState(store, { enviando: false });
                notify.erro(e);
              },
            });
          },
        async copiarLinkPagamento(): Promise<void> {
            const url = store.linkPag();
            if (!url) return;
            try {
              await navigator.clipboard.writeText(url);
              notify.ok('Link de pagamento copiado.');
            } catch {
              notify.aviso('Não foi possível copiar — selecione e copie manualmente.');
            }
          },
        /** WhatsApp com a mensagem pronta — direto ao hóspede quando há telefone. */
        whatsappPagamento(): void {
            const res = store.r();
            const url = store.linkPag();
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
          },
        /** Abre a foto do documento em nova aba (blob autenticado). */
        verDocumento(): void {
            const res = store.r();
            if (!res) return;
            reservasApi.fnrhDocumento(res.id).subscribe({
              next: (b) => window.open(URL.createObjectURL(b), '_blank'),
              error: (e) => notify.erro(e),
            });
          },
        /** Linhas da pré-ficha só com os campos preenchidos. */
        fichaLinhas(ficha: Record<string, string>): [string, string][] {
            return store.fichaCampos.filter(([k]: [string, string]) => (ficha[k] ?? '').trim() !== '');
          },
        reenviarComunicacao(iditem: number): void {
            const id = store.id();
            if (id <= 0) return;
            patchState(store, { enviando: true });
            comunicacaoApi.reenviarComunicacao(id, iditem).subscribe({
              next: () => {
                patchState(store, { enviando: false });
                notify.ok('Mensagem reenfileirada para envio.');
                this.carregarExtras(store.r()!);
              },
              error: (e) => {
                patchState(store, { enviando: false });
                notify.erro(e);
              },
            });
          },
        rotuloCanal(canal: ItemFila['canal']): string {
            return {
              email: 'E-mail',
              whatsapp: 'WhatsApp',
              sms: 'SMS',
              push: 'Push',
              inbox: 'Interna',
            }[canal];
          },
        statusTone(status: ItemFila['status']): 'ok' | 'warn' | 'erro' | 'mut' {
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
          },
        /** Marco mais avançado da entrega — rótulo + horário para o stepper. */
        marcoFinal(c: ItemFila): string {
            if (c.lido_em) {
              return `Lido ${fmtTs(c.lido_em)}`;
            }
            if (c.entregue_em) {
              return `Entregue ${fmtTs(c.entregue_em)}`;
            }
            if (c.enviado_em) {
              return `Enviado ${fmtTs(c.enviado_em)}`;
            }
            return '—';
          },
        /** Descrição acessível do stepper (screen readers). */
        progressoDesc(c: ItemFila): string {
            return (
              `enviado ${fmtTs(c.enviado_em)}, ` +
              `entregue ${fmtTs(c.entregue_em)}, lido ${fmtTs(c.lido_em)}`
            );
          },
        rotuloStatus(status: ItemFila['status']): string {
            return {
              pendente: 'Na fila',
              enviando: 'Enviando',
              enviado: 'Enviado',
              falhou: 'Falhou',
              cancelado: 'Cancelado',
              suprimido: 'Suprimido',
              desconhecido: 'Resultado incerto',
            }[status];
          },
        rotuloTemplate(template: string): string {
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
          },
        // -- modais --------------------------------------------------------------------
        abrirModal(m: Exclude<Modal, null>): void {
            if (m === 'cancelar') {
              patchState(store, { cancelarAdmin: false });
              store.adminForm.reset({ login_admin: '', senha_admin: '' });
            }
            if (m === 'checkin') {
              patchState(store, { ecaBloqueio: false });
              store.checkinForm.reset({ modo: 'auto', data: this.hoje(), hora: '', autorizacao: '' });
            }
            patchState(store, { modal: m });
          },
        fecharModal(): void {
            patchState(store, { modal: null });
            patchState(store, { enviando: false });
          },
        mostrarCheckinFake(): void {
            patchState(store, { checkinFake: true });
            setTimeout(() => patchState(store, { checkinFake: false }), 4000);
          },
        // -- check-in (mCheck-in.php: automático ou manual ±1 dia) ----------------------
        confirmarCheckin(): void {
            const v = store.checkinForm.getRawValue();
            let data: string | null = null;
            let hora: string | null = null;
            if (v.modo === 'manual') {
              if (!v.data || !v.hora) {
                notify.erro(new Error('Informe a data e a hora do check-in.'));
                return;
              }
              const diff = Math.abs(new Date(v.data).getTime() - new Date(this.hoje()).getTime());
              if (diff > 86400000) {
                notify.erro(new Error('Check-in manual permite no máximo 1 dia de diferença.'));
                return;
              }
              data = v.data;
              hora = v.hora;
            }
            patchState(store, { enviando: true });
            reservasApi.checkin(store.id(), data, hora).subscribe({
              next: () => {
                notify.ok('Check-in realizado.');
                patchState(store, { ecaBloqueio: false });
                this.fecharModal();
                this.recarregar();
              },
              error: (e) => {
                patchState(store, { enviando: false });
                // ECA art. 82 — menor desacompanhado pede autorização documentada.
                const msg = String(e?.error?.erro?.mensagem ?? e?.message ?? '');
                if (/menor|ECA|autoriza/i.test(msg)) {
                  patchState(store, { ecaBloqueio: true });
                } else {
                  notify.erro(e);
                }
              },
            });
          },
        /** Registra a autorização dos pais (ECA) e refaz o check-in. */
        registrarAutorizacao(): void {
            const doc = store.checkinForm.value.autorizacao?.trim();
            if (!doc) return;
            patchState(store, { enviando: true });
            reservasApi.autorizacaoMenor(store.id(), doc).subscribe({
              next: () => this.confirmarCheckin(),
              error: (e) => {
                patchState(store, { enviando: false });
                notify.erro(e);
              },
            });
          },
        // -- check-out (mCheck-out.php) --------------------------------------------------
        abrirCheckout(): void {
            pagamentosApi.listarPagamentos(true).subscribe({
              next: (p) => {
                patchState(store, { pagamentos: p });
                patchState(store, { custosAdicionais: false });
                patchState(store, { adicionaisCheckout: [] });
                store.checkoutForm.reset({ idforma_pagamento: 0, desconto: 0 });
                patchState(store, { modal: 'checkout' });
              },
              error: (e) => notify.erro(e),
            });
          },
        toggleCustos(): void {
            const on = !store.custosAdicionais();
            patchState(store, { custosAdicionais: on });
            patchState(store, { adicionaisCheckout: on ? [{ motivo: '', valor: 0 }] : [] });
          },
        addAdicional(): void {
            patchState(store, { adicionaisCheckout: ((xs) => [...xs, { motivo: '', valor: 0 }])(store.adicionaisCheckout()) });
          },
        removerAdicional(i: number): void {
            patchState(store, { adicionaisCheckout: ((xs) => xs.filter((_, j) => j !== i))(store.adicionaisCheckout()) });
          },
        editAdMotivo(i: number, e: Event): void {
            const v = (e.target as HTMLInputElement).value;
            patchState(store, { adicionaisCheckout: ((xs) => xs.map((a, j) => (j === i ? { ...a, motivo: v } : a)))(store.adicionaisCheckout()) });
          },
        editAdValor(i: number, e: Event): void {
            const v = Number((e.target as HTMLInputElement).value) || 0;
            patchState(store, { adicionaisCheckout: ((xs) => xs.map((a, j) => (j === i ? { ...a, valor: v } : a)))(store.adicionaisCheckout()) });
          },
        confirmarCheckout(): void {
            const v = store.checkoutForm.getRawValue();
            patchState(store, { enviando: true });
            reservasApi
              .checkout(store.id(), {
                idforma_pagamento: v.idforma_pagamento,
                total_desconto: v.desconto || null,
                adicionais: store.adicionaisCheckout().filter((a) => a.motivo.trim() && a.valor > 0),
              })
              .subscribe({
                next: () => {
                  notify.ok('Check-out concluído.');
                  this.fecharModal();
                  this.recarregar();
                },
                error: (e) => {
                  patchState(store, { enviando: false });
                  notify.erro(e);
                },
              });
          },
        // -- dados do check-in / check-out (mDadosCheckin/mDadosCheckout) ----------------
        /** Busca no log de auditoria quem executou a ação nesta reserva. */
        abrirDados(acao: 'checkin' | 'checkout'): void {
            patchState(store, { realizador: null });
            patchState(store, { modal: acao === 'checkin' ? 'dados-checkin' : 'dados-checkout' });
            relatoriosApi
              .logs({ tabela: 'reserva', acao, idtabela: store.id(), porPagina: 1 })
              .subscribe({
                next: (p) => patchState(store, { realizador: p.items[0]?.funcionario_nome ?? null }),
                error: () => undefined,
              });
          },
        baixarComprovante(): void {
            const res = store.r();
            if (!res) return;
            pagamentosApi.comprovanteTexto(res.id).subscribe({
              next: (texto) => {
                const nome = res.consumo?.comprovante ?? `comprovante_${res.id}.txt`;
                const url = URL.createObjectURL(new Blob([texto], { type: 'text/plain' }));
                const a = document.createElement('a');
                a.href = url;
                a.download = nome;
                a.click();
                URL.revokeObjectURL(url);
              },
              error: (e) => notify.erro(e),
            });
          },
        // -- cancelar (mCancelarReserva / mCancelarReservaAdministrador) ------------------
        /** SIM — se em estadia sem ser admin, revela o form de credenciais (legado). */
        simCancelar(): void {
            const res = store.r();
            const precisaAdmin = !!res?.checkin_em && !res?.checkout_em && !auth.isAdmin();
            if (precisaAdmin) {
              patchState(store, { cancelarAdmin: true });
            } else {
              this.confirmarCancelar();
            }
          },
        confirmarCancelar(): void {
            const v = store.adminForm.getRawValue();
            patchState(store, { enviando: true });
            reservasApi
              .cancelarReserva(store.id(), {
                login_admin: store.cancelarAdmin() ? v.login_admin : null,
                senha_admin: store.cancelarAdmin() ? v.senha_admin : null,
              })
              .subscribe({
                next: () => {
                  notify.ok('Reserva cancelada.');
                  this.fecharModal();
                  this.recarregar();
                },
                error: (e) => {
                  patchState(store, { enviando: false });
                  notify.erro(e);
                },
              });
          },
        // -- consumo ----------------------------------------------------------------------
        registrarItem(): void {
            if (store.itemForm.invalid) return;
            const v = store.itemForm.getRawValue();
            reservasApi.registrarItemConsumido(store.id(), v.iditem_frigobar, v.quantidade).subscribe({
              next: () => {
                notify.ok('Consumo lançado.');
                store.itemForm.reset({ iditem_frigobar: 0, quantidade: 1 });
                this.recarregar();
              },
              error: (e) => notify.erro(e),
            });
          },
        /** Lançamento avulso na conta durante a estadia (consumo adicional). */
        lancarAdicional(): void {
            const v = store.adicionalForm.getRawValue();
            reservasApi.lancarAdicional(store.id(), v.motivo, v.valor).subscribe({
              next: () => {
                notify.ok('Adicional lançado.');
                store.adicionalForm.reset({ motivo: '', valor: 0 });
                this.recarregar();
              },
              error: (e) => notify.erro(e),
            });
          },
        /** Reimprime os tickets de produção — um por impressora de setor. */
        reimprimirProducao(): void {
            impressorasApi.imprimirProducao(store.id()).subscribe({
              next: (r) => notify.ok(r.mensagem),
              error: (e) => notify.erro(e),
            });
          },
        // -- registro de hóspedes (acompanhantes + FNRH) ------------------------------
        adicionarAcompanhante(): void {
            if (store.acompForm.invalid) return;
            const v = store.acompForm.getRawValue();
            reservasApi
              .adicionarAcompanhante(store.id(), {
                nome: v.nome.trim(),
                data_nascimento: v.data_nascimento || null,
                parentesco: v.parentesco || null,
                doc_tipo: v.doc_tipo || null,
                doc_numero: v.doc_numero || null,
              })
              .subscribe({
                next: (a) => {
                  patchState(store, { acompanhantes: ((xs) => [...xs, a])(store.acompanhantes()) });
                  store.acompForm.reset({
                    nome: '',
                    data_nascimento: '',
                    parentesco: '',
                    doc_tipo: '',
                    doc_numero: '',
                  });
                  notify.ok('Acompanhante adicionado.');
                },
                error: (e) => notify.erro(e),
              });
          },
        removerAcompanhante(a: Acompanhante): void {
            reservasApi.removerAcompanhante(a.id).subscribe({
              next: () => {
                patchState(store, { acompanhantes: ((xs) => xs.filter((x) => x.id !== a.id))(store.acompanhantes()) });
                notify.ok('Acompanhante removido.');
              },
              error: (e) => notify.erro(e),
            });
          },
        abrirFnrh(): void {
            store.fnrhForm.reset({ motivo_viagem: '', placa_veiculo: '' });
            patchState(store, { modal: 'fnrh' });
          },
        /** Emite a ficha (snapshot imutável no servidor) e já abre a impressão. */
        emitirFnrh(): void {
            const v = store.fnrhForm.getRawValue();
            patchState(store, { enviando: true });
            reservasApi
              .emitirFnrh(store.id(), {
                motivo_viagem: v.motivo_viagem || null,
                placa_veiculo: v.placa_veiculo || null,
              })
              .subscribe({
                next: (f) => {
                  patchState(store, { fichas: ((xs) => [f, ...xs])(store.fichas()) });
                  notify.ok('Ficha FNRH emitida.');
                  this.fecharModal();
                  imprimirFnrh(f);
                },
                error: (e) => {
                  patchState(store, { enviando: false });
                  notify.erro(e);
                },
              });
          },
        imprimirFnrh(f: Fnrh): void {
            imprimirFnrh(f);
          },
        retencaoAte(emitidaEm: string): string {
            const d = new Date(emitidaEm);
            d.setFullYear(d.getFullYear() + store.retencaoAnos());
            return d.toLocaleDateString('pt-BR');
          },
        exportarSne(): void {
            if (!store.sneIni || !store.sneFim) return;
            reservasApi.exportarFnrh(store.sneIni, store.sneFim).subscribe({
              next: (csv) => {
                const url = URL.createObjectURL(new Blob([csv], { type: 'text/csv' }));
                const a = document.createElement('a');
                a.href = url;
                a.download = `fnrh-sne-${store.sneIni}_${store.sneFim}.csv`;
                a.click();
                URL.revokeObjectURL(url);
              },
              error: (e) => notify.erro(e),
            });
          },
        rotuloDoc(t: string): string {
            return TIPOS_DOCUMENTO[t as TipoDocumento] ?? t;
          },
        rotulo(s: string): string {
            return STATUS_RESERVA[s as keyof typeof STATUS_RESERVA]?.rotulo ?? s;
          },
        iniciarTour(): void {
            tour.iniciar([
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
          },
      };
    },
  ),
  withHooks({
    onInit(store,
        rt = inject(RealtimeService),
        reservasApi = inject(ReservasApi),
        notify = inject(NotifyService),
        route = inject(ActivatedRoute)) {
      
      let ultimo = -1;
          effect(() => {
            const v = rt.mudanca('reserva', 'consumo', 'item_consumido', 'adicional_consumo');
            if (ultimo < 0) {
              ultimo = v;
              return;
            }
            if (v !== ultimo) {
              ultimo = v;
              const id = store.id();
              if (id > 0) {
                reservasApi.buscarReserva(id).subscribe({
                  next: (r) => {
                    patchState(store, { r: r });
                    store.carregarExtras(r);
                  },
                  error: () => undefined,
                });
              }
            }
          });
      route.paramMap
            .pipe(switchMap((p) => reservasApi.buscarReserva(Number(p.get('id')))))
            .subscribe({
              next: (r) => {
                patchState(store, { id: r.id });
                patchState(store, { r: r });
                store.carregarExtras(r);
              },
              error: (e) => {
                patchState(store, { carregando: false });
                notify.erro(e);
              },
            });    },
  }),
);
export type ReservaDetailStore = InstanceType<typeof ReservaDetailStore>;
