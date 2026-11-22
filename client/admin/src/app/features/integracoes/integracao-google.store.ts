// Lógica e estado do Google Integration Hub — separada da camada de UI
// (integracao-google.component.ts). O componente herda os membros.
import { HttpErrorResponse } from '@angular/common/http';
import { computed, inject, signal, Directive } from '@angular/core';
import { FormBuilder, FormControl } from '@angular/forms';
import { ActivatedRoute } from '@angular/router';
import { IntegracoesApi } from '@core/api/integracoes.api';
import { ConfirmService } from '@core/services/confirm.service';
import { NotifyService } from '@core/services/notify.service';
import * as M from '@core/models';
import { estadoDe } from './integracoes.const';

export type AbaGoogle = 'marketing' | 'maps' | 'produtividade';

export const ABAS_GOOGLE: { id: AbaGoogle; rotulo: string }[] = [
  { id: 'marketing', rotulo: 'Marketing e SEO' },
  { id: 'maps', rotulo: 'Maps e localização' },
  { id: 'produtividade', rotulo: 'Produtividade e CRM' },
];

/** `motivo` devolvido pelo callback OAuth → texto amigável. */
const MOTIVOS: Record<string, string> = {
  negado: 'Permissão negada na tela do Google — nada foi conectado.',
  expirado: 'A autorização expirou (15 min) — inicie a conexão de novo.',
  state: 'Verificação de segurança falhou (state) — tente novamente.',
  credenciais: 'Client ID/Secret ausentes — salve as credenciais OAuth.',
  troca: 'O Google recusou a troca do código — tente novamente.',
  concorrencia: 'Conflito de gravação — recarregue e tente de novo.',
  provedor: 'O Google devolveu um erro — tente novamente.',
  config: 'Módulo de integrações indisponível no servidor.',
  interno: 'Erro interno ao concluir a conexão.',
};

/**
 * Google Integration Hub — catálogo dos 16 conectores em 3 abas,
 * credenciais OAuth (Client ID em config; secret/api_key write-only)
 * e o fluxo Authorization Code com consentimento incremental:
 * cada "Conectar" pede só os scopes daquele conector.
 */
@Directive()
export abstract class IntegracaoGoogleStore {
  private readonly api = inject(IntegracoesApi);
  private readonly notify = inject(NotifyService);
  private readonly confirm = inject(ConfirmService);
  private readonly fb = inject(FormBuilder);
  private readonly route = inject(ActivatedRoute);

  protected readonly i = signal<M.IntegracaoView | null>(null);
  protected readonly hub = signal<M.GoogleHubView | null>(null);
  protected readonly carregando = signal(true);
  protected readonly falhou = signal(false);
  protected readonly salvando = signal(false);
  protected readonly conectando = signal(false);
  protected readonly desconectando = signal(false);
  protected readonly alternando = signal(false);
  protected readonly conflito = signal(false);
  protected readonly limpar = signal<Record<string, boolean>>({});
  /** Banner do retorno OAuth — sucesso ou motivo da falha. */
  protected readonly oauthOk = signal(false);
  protected readonly oauthErro = signal<string | null>(null);

  protected readonly aba = signal<AbaGoogle>('marketing');
  protected readonly abas = ABAS_GOOGLE;

  protected readonly fNomeConta = this.fb.nonNullable.control('');
  protected readonly fClientId = this.fb.nonNullable.control('');
  protected readonly fClientSecret = this.fb.nonNullable.control('');
  protected readonly fApiKey = this.fb.nonNullable.control('');

  protected readonly estadoDe = estadoDe;

  protected readonly conectores = computed<M.GoogleConectorView[]>(() => {
    const g = this.aba();
    return (this.hub()?.conectores ?? []).filter((c) => c.grupo === g);
  });

  protected readonly autorizados = computed(
    () => (this.hub()?.conectores ?? []).filter((c) => c.autorizado).length,
  );

  /** Ids dos conectores OAuth (Maps não passa por consent). */
  private idsOAuth(): string[] {
    return (this.hub()?.conectores ?? []).filter((c) => c.scopes.length > 0).map((c) => c.id);
  }

  constructor() {
    // Retorno do callback OAuth — o banner consome e a URL é limpa.
    const q = this.route.snapshot.queryParamMap;
    if (q.get('google') === 'conectado') this.oauthOk.set(true);
    const motivo = q.get('motivo');
    if (q.get('google') === 'erro') {
      this.oauthErro.set(MOTIVOS[motivo ?? ''] ?? 'Falha ao conectar a conta Google.');
    }
    this.carregar();
  }

  protected configurado(campo: string): boolean {
    return this.i()?.segredos.campos[campo] === true;
  }

  protected alternarLimpar(nome: string): void {
    this.limpar.update((m) => ({ ...m, [nome]: !m[nome] }));
  }

  protected carregar(): void {
    this.carregando.set(true);
    this.falhou.set(false);
    this.conflito.set(false);
    this.api.buscar('google', 'producao').subscribe({
      next: (i) => {
        this.i.set(i);
        this.fNomeConta.setValue(i.nome_conta ?? '');
        const cid = i.config['client_id'];
        this.fClientId.setValue(typeof cid === 'string' ? cid : '');
        this.fClientSecret.setValue('');
        this.fApiKey.setValue('');
        this.limpar.set({});
      },
      // Par ainda não persistido — credenciais serão criadas no 1º save.
      error: () => this.i.set(null),
    });
    this.api.googleConectores().subscribe({
      next: (h) => {
        this.hub.set(h);
        this.carregando.set(false);
      },
      error: () => {
        this.carregando.set(false);
        this.falhou.set(true);
        this.notify.erroMsg('Falha ao carregar o Hub Google.');
      },
    });
  }

  /** Credenciais OAuth — client_id é config pública; secret/api_key selados. */
  protected salvarCredenciais(): void {
    const i = this.i();
    if (!i) return;
    const lim = this.limpar();
    const segredos: Record<string, string> = {};
    for (const [campo, ctrl] of [
      ['client_secret', this.fClientSecret],
      ['api_key', this.fApiKey],
    ] as const) {
      const v = ctrl.value.trim();
      if (lim[campo]) segredos[campo] = '';
      else if (v) segredos[campo] = v;
    }
    const input: M.IntegracaoInput = {
      versao: i.versao,
      nome_conta: this.fNomeConta.value.trim(),
      config: { client_id: this.fClientId.value.trim() },
    };
    if (Object.keys(segredos).length) input.segredos = segredos;

    this.salvando.set(true);
    this.api.salvar('google', 'producao', input).subscribe({
      next: (nova) => {
        this.salvando.set(false);
        this.i.set(nova);
        this.fClientSecret.setValue('');
        this.fApiKey.setValue('');
        this.limpar.set({});
        this.notify.ok('Credenciais salvas.');
        this.api.googleConectores().subscribe({ next: (h) => this.hub.set(h) });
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

  /** Consentimento incremental — `ids` = só os scopes pedidos agora. */
  protected conectar(ids: string[]): void {
    if (this.conectando()) return;
    this.conectando.set(true);
    const retorno = window.location.origin + window.location.pathname;
    this.api.googleOauthIniciar({ conectores: ids, retorno }).subscribe({
      next: ({ url }) => {
        window.location.href = url; // consent do Google — volta ao callback
      },
      error: (e) => {
        this.conectando.set(false);
        this.notify.erro(e);
      },
    });
  }

  /** Conectar a conta pedindo os scopes de TODOS os conectores OAuth. */
  protected conectarConta(): void {
    this.conectar(this.idsOAuth());
  }

  protected async desconectar(): Promise<void> {
    const ok = await this.confirm.perguntar(
      'Revogar o acesso no Google e remover os tokens do cofre? ' +
        'Os conectores param de funcionar até uma nova conexão.',
      { titulo: 'Desconectar conta Google', confirmar: 'Desconectar' },
    );
    if (!ok) return;
    this.desconectando.set(true);
    this.api.googleDesconectar().subscribe({
      next: () => {
        this.desconectando.set(false);
        this.notify.ok('Conta Google desconectada.');
        this.carregar();
      },
      error: (e) => {
        this.desconectando.set(false);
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

  /** Pill do card: autorizado → conectado; implementado → disponível. */
  protected statusConector(c: M.GoogleConectorView): { rotulo: string; pill: string } {
    if (c.autorizado) return { rotulo: 'Autorizado', pill: 'pill-ok' };
    if (!c.implementado) return { rotulo: 'Em implantação', pill: 'pill-off' };
    return { rotulo: 'Disponível', pill: 'pill-info' };
  }

  protected segredoCampo(campo: string): FormControl<string> {
    return campo === 'api_key' ? this.fApiKey : this.fClientSecret;
  }
}
