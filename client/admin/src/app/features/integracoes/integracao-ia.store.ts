// Lógica e estado de integracao-ia — separada da camada de UI (integracao-ia.component.ts).
// AI Integration Hub: credencial api_key (write-only), config não-secreta
// (modelo_padrao/base_url), teste ao vivo via GET /models, Model Registry
// sincronizado e painel de consumo do provedor.
import { HttpErrorResponse } from '@angular/common/http';
import { computed, effect, inject, input, signal, Directive } from '@angular/core';
import { FormBuilder, FormControl } from '@angular/forms';
import type { ColDef } from 'ag-grid-community';
import { IntegracoesApi } from '@core/api/integracoes.api';
import { NotifyService } from '@core/services/notify.service';
import * as M from '@core/models';
import { CAMPOS_POR_PROVEDOR, CampoCredencial, estadoDe, rotuloProvedor } from './integracoes.const';

const PROVEDORES_IA = ['openai', 'anthropic', 'xai', 'muse'] as const;
type ProvedorIa = (typeof PROVEDORES_IA)[number];

/**
 * Página dedicada de um provedor de IA — uma rota por provedor com
 * `data.provedor` (`/integracoes/openai/producao` etc.). Ambiente é
 * sempre `producao`: os três provedores só expõem esse escopo.
 */
@Directive()
export abstract class IntegracaoIaStore {
  private readonly api = inject(IntegracoesApi);
  private readonly notify = inject(NotifyService);
  private readonly fb = inject(FormBuilder);

  /** `data.provedor` da rota — via withComponentInputBinding. */
  readonly provedor = input<ProvedorIa>('openai');
  protected readonly ambiente: M.AmbienteIntegracao = 'producao';

  protected readonly i = signal<M.IntegracaoView | null>(null);
  protected readonly modelos = signal<M.IaModelo[]>([]);
  protected readonly consumo = signal<M.IaUsoResumo | null>(null);
  protected readonly carregando = signal(true);
  protected readonly falhou = signal(false);
  protected readonly salvando = signal(false);
  protected readonly alternando = signal(false);
  protected readonly testando = signal(false);
  protected readonly teste = signal<M.TesteIntegracao | null>(null);
  protected readonly sincronizando = signal(false);
  protected readonly carregandoModelos = signal(false);
  protected readonly conflito = signal(false);
  protected readonly limpar = signal<Record<string, boolean>>({});

  protected readonly fNomeConta = this.fb.nonNullable.control('');
  protected readonly fApiKey = this.fb.nonNullable.control('');
  protected readonly fModeloPadrao = this.fb.nonNullable.control('');
  protected readonly fBaseUrl = this.fb.nonNullable.control('');
  private readonly controles: Record<string, FormControl<string>> = {};

  protected readonly campos = computed<CampoCredencial[]>(
    () => CAMPOS_POR_PROVEDOR[this.provedor()] ?? [],
  );
  protected readonly rotuloProvedor = rotuloProvedor;
  protected readonly estadoDe = estadoDe;

  protected readonly colsModelos: ColDef<M.IaModelo>[] = [
    { field: 'modelo', headerName: 'Modelo', flex: 2, minWidth: 200 },
    { field: 'nome', headerName: 'Nome', flex: 2, minWidth: 160, valueFormatter: (p) => p.value ?? '—' },
    {
      field: 'status',
      headerName: 'Status',
      width: 130,
      valueFormatter: (p) =>
        p.value === 'disponivel' ? 'Disponível' : p.value === 'deprecado' ? 'Deprecado' : 'Indisponível',
    },
    {
      headerName: 'USD / 1M entrada',
      width: 150,
      valueGetter: (p) => p.data?.custo_entrada_usd_1m,
      valueFormatter: (p) => (p.value ? `$ ${Number(p.value).toFixed(2)}` : '—'),
    },
    {
      headerName: 'USD / 1M saída',
      width: 150,
      valueGetter: (p) => p.data?.custo_saida_usd_1m,
      valueFormatter: (p) => (p.value ? `$ ${Number(p.value).toFixed(2)}` : '—'),
    },
    {
      headerName: 'Visto em',
      width: 130,
      valueGetter: (p) => p.data?.ultimo_visto_em,
      valueFormatter: (p) => (p.value ? new Date(p.value).toLocaleDateString('pt-BR') : '—'),
    },
  ];

  constructor() {
    effect(() => {
      const p = this.provedor();
      if (!PROVEDORES_IA.includes(p)) {
        this.carregando.set(false);
        this.falhou.set(true);
        return;
      }
      for (const c of this.campos()) {
        this.controles[c.nome] = this.fb.nonNullable.control('');
      }
      this.carregar();
    });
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
    this.api.buscar(this.provedor(), this.ambiente).subscribe({
      next: (i) => {
        this.i.set(i);
        this.fNomeConta.setValue(i.nome_conta ?? '');
        this.fModeloPadrao.setValue((i.config?.['modelo_padrao'] as string) ?? (this.provedor() === 'muse' ? 'muse-spark-1.3' : ''));
        this.fBaseUrl.setValue((i.config?.['base_url'] as string) ?? '');
        for (const k of Object.keys(this.controles)) this.controle(k).setValue('');
        this.limpar.set({});
        this.carregando.set(false);
        this.carregarModelos();
        this.carregarConsumo();
      },
      error: () => {
        this.carregando.set(false);
        this.falhou.set(true);
        this.notify.erroMsg('Falha ao carregar a integração.');
      },
    });
  }

  private carregarModelos(): void {
    this.carregandoModelos.set(true);
    this.api.iaModelos(this.provedor()).subscribe({
      next: (l) => {
        this.modelos.set(l);
        this.carregandoModelos.set(false);
      },
      error: () => this.carregandoModelos.set(false),
    });
  }

  private carregarConsumo(): void {
    this.api.iaResumo(30).subscribe({
      next: (rows) => {
        this.consumo.set(rows.find((r) => r.provedor === this.provedor()) ?? null);
      },
      error: () => this.consumo.set(null),
    });
  }

  protected salvar(): void {
    const i = this.i();
    if (!i) return;
    const lim = this.limpar();
    const segredos: Record<string, string> = {};
    for (const c of this.campos()) {
      const v = this.controle(c.nome).value.trim();
      if (lim[c.nome]) segredos[c.nome] = '';
      else if (v) segredos[c.nome] = v;
    }
    const config: Record<string, unknown> = {};
    const mp = this.fModeloPadrao.value.trim();
    const bu = this.fBaseUrl.value.trim();
    config['modelo_padrao'] = mp || null;
    if (this.provedor() !== 'muse') config['base_url'] = bu || null;

    const input: M.IntegracaoInput = {
      versao: i.versao,
      nome_conta: this.fNomeConta.value.trim(),
      config,
    };
    if (Object.keys(segredos).length) input.segredos = segredos;

    this.salvando.set(true);
    this.api.salvar(i.provedor, i.ambiente, input).subscribe({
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
          this.notify.aviso('Integração alterada por outro admin — recarregue antes de salvar.');
        } else {
          this.notify.erro(e);
        }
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

  protected testar(): void {
    const i = this.i();
    if (!i) return;
    this.testando.set(true);
    this.teste.set(null);
    this.api.testar(i.provedor, i.ambiente).subscribe({
      next: (t) => {
        this.testando.set(false);
        this.teste.set(t);
        this.api.buscar(i.provedor, i.ambiente).subscribe({ next: (nova) => this.i.set(nova) });
      },
      error: (e) => {
        this.testando.set(false);
        this.notify.erro(e);
      },
    });
  }

  protected sincronizar(): void {
    this.sincronizando.set(true);
    this.api.iaSincronizar(this.provedor()).subscribe({
      next: (r) => {
        this.sincronizando.set(false);
        this.notify.ok(`${r.sincronizados} modelos sincronizados no registry.`);
        this.carregarModelos();
      },
      error: (e) => {
        this.sincronizando.set(false);
        this.notify.erro(e);
      },
    });
  }
}
