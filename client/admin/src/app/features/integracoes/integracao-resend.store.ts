// Lógica e estado de integracao-resend — separada da camada de UI
// (integracao-resend.component.ts). O componente herda os membros.
import { HttpErrorResponse } from '@angular/common/http';
import { OnInit, computed, effect, inject, input, signal, Directive } from '@angular/core';
import { FormBuilder, FormControl } from '@angular/forms';
import { IntegracoesApi } from '@core/api/integracoes.api';
import { NotifyService } from '@core/services/notify.service';
import { TourService } from '@core/services/tour.service';
import * as M from '@core/models';
import { colunasEventos } from './colunas-eventos';
import { CAMPOS_POR_PROVEDOR, ROTULO_EVENTO, CampoCredencial, estadoDe } from './integracoes.const';

/** `type` dos eventos de e-mail → rótulo amigável. */
export const ROTULO_EVENTO_RESEND: Record<string, string> = {
  'email.sent': 'Aceito pelo provedor',
  'email.delivered': 'Entregue',
  'email.delivery_delayed': 'Entrega atrasada',
  'email.bounced': 'Rejeitado (bounce)',
  'email.complained': 'Reclamação de spam',
  'email.opened': 'Aberto',
  'email.clicked': 'Clique registrado',
  'email.failed': 'Falha de envio',
  'email.suppressed': 'Suprimido pelo provedor',
};

/**
 * Detalhe Resend (Comunicação, só Produção) — e-mail transacional.
 * `api_key` é write-only; `webhook_secret` (svix) é capturado pelo botão
 * "Configurar webhook" — a Resend só o devolve na criação. Domínios
 * verificados e eventos do ciclo de vida fecham o ciclo na fila de envio.
 */
@Directive()
export abstract class IntegracaoResendStore implements OnInit {
  private readonly api = inject(IntegracoesApi);
  private readonly notify = inject(NotifyService);
  private readonly tour = inject(TourService);
  private readonly fb = inject(FormBuilder);

  readonly ambiente = input<M.AmbienteIntegracao>('producao');
  protected readonly i = signal<M.IntegracaoView | null>(null);
  protected readonly eventos = signal<M.EventoIntegracaoView[]>([]);
  protected readonly dominios = signal<M.ResendDominio[]>([]);
  protected readonly colsEventos = colunasEventos((t: string) => this.rotuloEvento(t));
  protected readonly carregando = signal(true);
  protected readonly falhou = signal(false);
  protected readonly carregandoEventos = signal(false);
  protected readonly carregandoDominios = signal(false);
  protected readonly salvando = signal(false);
  protected readonly alternando = signal(false);
  protected readonly testando = signal(false);
  protected readonly teste = signal<M.TesteIntegracao | null>(null);
  protected readonly definindo = signal(false);
  protected readonly configurandoWebhook = signal(false);
  protected readonly conflito = signal(false);
  protected readonly limpar = signal<Record<string, boolean>>({});

  protected readonly enviandoMsg = signal(false);
  protected readonly msgErro = signal<string | null>(null);
  protected readonly msgResultado = signal<M.ResendTesteResultado | null>(null);

  protected readonly campos = CAMPOS_POR_PROVEDOR['resend'];
  protected readonly estadoDe = estadoDe;

  protected readonly fNomeConta = this.fb.nonNullable.control('');
  protected readonly fRemetente = this.fb.nonNullable.control('');
  protected readonly fReplyTo = this.fb.nonNullable.control('');
  protected readonly fDestinatarios = this.fb.nonNullable.control('');
  protected readonly fEmail = this.fb.nonNullable.control('');
  private readonly controles: Record<string, FormControl<string>> = {};

  /** Webhook já registrado — URL + flag gravadas pela configuração remota. */
  protected readonly webhookRegistrado = computed(() => this.i()?.config?.['webhook_registrado'] === true);

  constructor() {
    effect(() => {
      // Resend só existe em produção — outro ambiente é rota inválida.
      if (this.ambiente() !== 'producao') {
        this.carregando.set(false);
        this.falhou.set(true);
        return;
      }
      this.carregar();
    });
  }

  ngOnInit(): void {
    for (const c of this.campos) {
      this.controles[c.nome] = this.fb.nonNullable.control('');
    }
  }

  protected controle(nome: string): FormControl<string> {
    return this.controles[nome] ?? (this.controles[nome] = this.fb.nonNullable.control(''));
  }

  protected configurado(c: CampoCredencial): boolean {
    return this.i()?.segredos.campos[c.nome] === true;
  }

  protected alternarLimpar(nome: string): void {
    this.limpar.update((m) => ({ ...m, [nome]: !m[nome] }));
  }

  protected carregar(): void {
    this.carregando.set(true);
    this.falhou.set(false);
    this.conflito.set(false);
    this.teste.set(null);
    this.api.buscar('resend', this.ambiente()).subscribe({
      next: (i) => {
        this.i.set(i);
        this.preencheForm(i);
        this.carregando.set(false);
        this.carregarEventos();
        this.carregarDominios();
      },
      error: () => {
        this.carregando.set(false);
        this.falhou.set(true);
        this.notify.erroMsg('Falha ao carregar a integração.');
      },
    });
  }

  private preencheForm(i: M.IntegracaoView): void {
    this.fNomeConta.setValue(i.nome_conta ?? '');
    this.fRemetente.setValue((i.config?.['remetente'] as string) ?? '');
    this.fReplyTo.setValue((i.config?.['reply_to'] as string) ?? '');
    const lista = i.config?.['destinatarios_teste'];
    this.fDestinatarios.setValue(
      Array.isArray(lista) ? lista.filter((v): v is string => typeof v === 'string').join(', ') : '',
    );
    for (const k of Object.keys(this.controles)) this.controle(k).setValue('');
    this.limpar.set({});
  }

  private atualizarView(): void {
    this.api.buscar('resend', this.ambiente()).subscribe({
      next: (nova) => this.i.set(nova),
    });
  }

  private carregarEventos(): void {
    this.carregandoEventos.set(true);
    this.api.eventos('resend', this.ambiente()).subscribe({
      next: (l) => {
        this.eventos.set(l);
        this.carregandoEventos.set(false);
      },
      error: () => this.carregandoEventos.set(false),
    });
  }

  private carregarDominios(): void {
    this.carregandoDominios.set(true);
    this.api.resendDominios(this.ambiente()).subscribe({
      next: (r) => {
        this.dominios.set(r.dominios);
        this.carregandoDominios.set(false);
      },
      // Sem credencial (integração não configurada) a lista vem vazia —
      // não é erro de tela, só aparece o estado vazio.
      error: () => this.carregandoDominios.set(false),
    });
  }

  protected salvar(): void {
    const i = this.i();
    if (!i) return;
    const lim = this.limpar();
    const segredos: Record<string, string> = {};
    for (const c of this.campos) {
      const v = this.controle(c.nome).value.trim();
      if (lim[c.nome]) segredos[c.nome] = '';
      else if (v) segredos[c.nome] = v;
    }
    const destinatarios = this.fDestinatarios.value
      .split(',')
      .map((d) => d.trim().toLowerCase())
      .filter((d) => d.length > 0);
    const input: M.IntegracaoInput = {
      versao: i.versao,
      nome_conta: this.fNomeConta.value.trim(),
      config: {
        remetente: this.fRemetente.value.trim(),
        reply_to: this.fReplyTo.value.trim(),
        destinatarios_teste: destinatarios,
      },
    };
    if (Object.keys(segredos).length) input.segredos = segredos;

    this.salvando.set(true);
    this.api.salvar('resend', i.ambiente, input).subscribe({
      next: (nova) => {
        this.salvando.set(false);
        this.i.set(nova);
        for (const k of Object.keys(this.controles)) this.controle(k).setValue('');
        this.limpar.set({});
        this.notify.ok('Configuração salva.');
      },
      error: (e) => {
        this.salvando.set(false);
        if (e instanceof HttpErrorResponse && e.status === 409) {
          this.conflito.set(true);
          this.notify.aviso(
            'Esta integração foi alterada por outro administrador — recarregue antes de salvar.',
          );
        } else {
          this.notify.erro(e);
        }
      },
    });
  }

  protected testar(): void {
    const i = this.i();
    if (!i) return;
    this.testando.set(true);
    this.teste.set(null);
    this.api.testar('resend', i.ambiente).subscribe({
      next: (t) => {
        this.testando.set(false);
        this.teste.set(t);
        this.atualizarView();
        this.carregarDominios();
      },
      error: (e) => {
        this.testando.set(false);
        this.notify.erro(e);
      },
    });
  }

  /** Registra o webhook na conta — o segredo svix vai direto pro cofre. */
  protected configurarWebhook(): void {
    this.configurandoWebhook.set(true);
    this.api.resendConfigurarWebhook(this.ambiente()).subscribe({
      next: (r) => {
        this.configurandoWebhook.set(false);
        this.atualizarView();
        this.notify.ok(`Webhook registrado — ${r.webhook_url}`);
      },
      error: (e) => {
        this.configurandoWebhook.set(false);
        this.notify.erro(e);
      },
    });
  }

  protected enviarTeste(): void {
    const email = this.fEmail.value.trim().toLowerCase();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
      this.msgErro.set('Informe um e-mail válido.');
      return;
    }
    this.msgErro.set(null);
    this.msgResultado.set(null);
    this.enviandoMsg.set(true);
    this.api.resendTeste(this.ambiente(), { email }).subscribe({
      next: (r) => {
        this.enviandoMsg.set(false);
        this.msgResultado.set(r);
        this.notify.ok(r.enviado ? 'E-mail de teste enviado.' : 'E-mail aceito pelo provedor.');
      },
      error: (e) => {
        this.enviandoMsg.set(false);
        this.notify.erro(e);
      },
    });
  }

  protected alternarHabilitado(i: M.IntegracaoView): void {
    this.alternando.set(true);
    this.api.habilitacao(i.provedor, i.ambiente, !i.habilitado).subscribe({
      next: (nova) => {
        this.alternando.set(false);
        this.i.set(nova);
        this.notify.ok(nova.habilitado ? 'Integração habilitada.' : 'Integração desabilitada.');
      },
      error: (e) => {
        this.alternando.set(false);
        this.notify.erro(e);
      },
    });
  }

  protected definirPadrao(): void {
    const i = this.i();
    if (!i) return;
    this.definindo.set(true);
    this.api.definirPadrao(i.provedor, i.ambiente).subscribe({
      next: () => {
        this.definindo.set(false);
        this.i.update((v) => (v ? { ...v, padrao_site: true } : v));
        this.notify.ok('Conta definida como padrão do canal e-mail.');
      },
      error: (e) => {
        this.definindo.set(false);
        this.notify.erro(e);
      },
    });
  }

  protected copiar(texto: string): void {
    navigator.clipboard
      .writeText(texto)
      .then(() => this.notify.ok('URL copiada.'))
      .catch(() => this.notify.erroMsg('Não foi possível copiar.'));
  }

  protected rotuloEvento(tipo: string): string {
    return ROTULO_EVENTO_RESEND[tipo] ?? tipo;
  }

  protected rotuloStatusEvento(status: string): string {
    return ROTULO_EVENTO[status]?.rotulo ?? status;
  }

  protected pillEvento(status: string): string {
    return ROTULO_EVENTO[status]?.pill ?? 'pill-off';
  }

  /** Status DNS do domínio → variante de pill semântica. */
  protected pillDominio(status: string): string {
    switch (status) {
      case 'verified':
        return 'pill-ok';
      case 'pending':
      case 'not_started':
        return 'pill-warn';
      case 'failed':
      case 'temporary_failure':
        return 'pill-erro';
      default:
        return 'pill-off';
    }
  }

  protected rotuloDominio(status: string): string {
    switch (status) {
      case 'verified':
        return 'Verificado';
      case 'pending':
        return 'Pendente';
      case 'not_started':
        return 'Não iniciado';
      case 'failed':
        return 'Falha na verificação';
      case 'temporary_failure':
        return 'Falha temporária';
      default:
        return status;
    }
  }

  iniciarTour(): void {
    this.tour.iniciar([
      {
        popover: {
          title: 'Resend — e-mail transacional',
          description:
            'Confirmações de reserva, pré-check-in e avisos saem por este ' +
            'canal. A fila usa a conta configurada aqui — sem integração ' +
            'persistida, vale a credencial do ambiente.',
        },
      },
      {
        element: '#tour-cab',
        popover: {
          title: 'Credenciais e estado',
          description:
            'A API key fica cifrada no servidor; "Testar conexão" lista os ' +
            'domínios da conta e confirma o remetente verificado.',
          side: 'bottom',
        },
      },
      {
        element: '#tour-webhook',
        popover: {
          title: 'Webhook assinado',
          description:
            'Um clique registra o endpoint na Resend e guarda o segredo ' +
            'svix no cofre — entregas, bounces e reclamações atualizam a ' +
            'fila de envio automaticamente.',
          side: 'top',
        },
      },
    ]);
  }
}
