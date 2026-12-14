import { computed, DestroyRef, Directive, inject, OnInit, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { finalize, map, Observable, Subscription } from 'rxjs';
import { ContabilidadeApi, NotasContabeis } from '@core/api/contabilidade.api';
import { Dre, FluxoCaixa } from '@core/models/financeiro.models';
import { AuthStore } from '@core/services/auth.store';
import { baixar, ExportacaoService, RelatorioCfg } from '@core/services/exportacao.service';
import { NotifyService } from '@core/services/notify.service';
import { num } from '@core/utils/num.utils';

type Visao = 'dre' | 'fluxo' | 'notas';
type Linha = { rotulo: string; valores: number[] };
type Resultado =
  | { tipo: 'dre'; dados: Dre }
  | { tipo: 'fluxo'; dados: FluxoCaixa }
  | { tipo: 'notas'; dados: NotasContabeis };

const titulos = {
  dre: 'Resultado do exercício (DRE)',
  fluxo: 'Fluxo de caixa',
  notas: 'Notas fiscais de serviço',
} satisfies Record<Visao, string>;

const camposDre = [
  ['Receita bruta', 'receita_bruta'],
  ['Deduções', 'deducoes'],
  ['Receita líquida', 'receita_liquida'],
  ['Custos', 'custos'],
  ['Despesas operacionais', 'despesas_operacionais'],
  ['Lucro operacional', 'lucro_operacional'],
  ['Resultado financeiro', 'resultado_financeiro'],
  ['Outras receitas e despesas', 'outras'],
  ['Resultado líquido', 'resultado_liquido'],
] as const;

function dataIso(d: Date): string {
  return [d.getFullYear(), d.getMonth() + 1, d.getDate()]
    .map((v) => String(v).padStart(2, '0'))
    .join('-');
}

function dataBr(iso: string): string {
  return iso.split('-').reverse().join('/');
}

@Directive()
export abstract class ContabilidadeStore implements OnInit {
  private readonly api = inject(ContabilidadeApi);
  private readonly download = inject(ExportacaoService);
  private readonly notify = inject(NotifyService);
  private readonly destroy = inject(DestroyRef);
  protected readonly auth = inject(AuthStore);

  private readonly hoje = new Date();
  protected readonly de = signal(
    dataIso(new Date(this.hoje.getFullYear(), this.hoje.getMonth(), 1)),
  );
  protected readonly ate = signal(
    dataIso(new Date(this.hoje.getFullYear(), this.hoje.getMonth() + 1, 0)),
  );
  protected readonly periodo = signal({ de: this.de(), ate: this.ate() });
  protected readonly visao = signal<Visao>('dre');
  protected readonly titulos = titulos;
  protected readonly pagina = signal(1);
  protected readonly canceladas = signal(false);
  protected readonly dados = signal<Resultado | null>(null);
  protected readonly carregando = signal(false);
  protected readonly erro = signal(false);
  protected readonly baixando = signal(false);
  private requisicao?: Subscription;

  protected readonly intervaloValido = computed(() => {
    const dias = (Date.parse(this.ate()) - Date.parse(this.de())) / 86_400_000;
    return dias >= 0 && dias <= 365;
  });

  protected readonly notas = computed(() => {
    const resultado = this.dados();
    return resultado?.tipo === 'notas' ? resultado.dados : null;
  });

  protected readonly painel = computed(() => {
    const resultado = this.dados();
    if (!resultado || resultado.tipo === 'notas') return null;
    if (resultado.tipo === 'dre') {
      const d = resultado.dados;
      return {
        colunas: ['Conta', 'Valor'],
        totais: [
          { rotulo: 'Receita líquida', valor: num(d.receita_liquida) },
          { rotulo: 'Lucro operacional', valor: num(d.lucro_operacional) },
          { rotulo: 'Resultado líquido', valor: num(d.resultado_liquido) },
        ],
        linhas: camposDre.map(([rotulo, campo]): Linha => ({ rotulo, valores: [num(d[campo])] })),
      };
    }
    const f = resultado.dados;
    return {
      colunas: ['Data', 'Entradas', 'Saídas', 'Saldo do dia', 'Acumulado', 'A receber', 'A pagar'],
      totais: [
        { rotulo: 'Saldo de abertura', valor: num(f.saldo_abertura) },
        { rotulo: 'Entradas realizadas', valor: num(f.total_entradas) },
        { rotulo: 'Saídas realizadas', valor: num(f.total_saidas) },
        { rotulo: 'Saldo final previsto', valor: num(f.saldo_final_previsto) },
      ],
      linhas: f.dias.map((d): Linha => ({
        rotulo: dataBr(d.data),
        valores: [d.entradas, d.saidas, d.saldo, d.acumulado, d.prev_entradas, d.prev_saidas].map(
          num,
        ),
      })),
    };
  });

  ngOnInit(): void {
    this.carregar();
  }

  aplicar(): void {
    if (!this.intervaloValido()) return;
    this.periodo.set({ de: this.de(), ate: this.ate() });
    this.pagina.set(1);
    this.carregar();
  }

  selecionar(visao: Visao): void {
    if (this.visao() === visao) return;
    this.visao.set(visao);
    this.pagina.set(1);
    this.carregar();
  }

  filtrarNotas(canceladas: boolean): void {
    if (this.canceladas() === canceladas) return;
    this.canceladas.set(canceladas);
    this.pagina.set(1);
    this.carregar();
  }

  paginar(deslocamento: number): void {
    this.pagina.update((valor) => valor + deslocamento);
    this.carregar();
  }

  carregar(): void {
    this.requisicao?.unsubscribe();
    this.carregando.set(true);
    this.dados.set(null);
    this.erro.set(false);
    const { de, ate } = this.periodo();
    const visao = this.visao();
    const req: Observable<Resultado> =
      visao === 'dre'
        ? this.api.dre(de, ate).pipe(map((dados) => ({ tipo: 'dre', dados })))
        : visao === 'fluxo'
          ? this.api.fluxo(de, ate).pipe(map((dados) => ({ tipo: 'fluxo', dados })))
          : this.api
              .notas(de, ate, this.pagina(), this.canceladas())
              .pipe(map((dados) => ({ tipo: 'notas', dados })));
    this.requisicao = req
      .pipe(
        takeUntilDestroyed(this.destroy),
        finalize(() => this.carregando.set(false)),
      )
      .subscribe({
        next: (dados) => this.dados.set(dados),
        error: () => this.erro.set(true),
      });
  }

  async exportar(formato: 'excel' | 'pdf'): Promise<void> {
    const painel = this.painel();
    if (!painel || this.baixando()) return;
    const visao = this.visao();
    const { de, ate } = this.periodo();
    const moeda = new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' });
    const cfg: RelatorioCfg = {
      titulo: titulos[visao],
      subtitulo: `${dataBr(de)} a ${dataBr(ate)}`,
      nomeArquivo: `${visao === 'dre' ? 'dre' : 'fluxo-de-caixa'}-${de}-${ate}`,
      colunas: painel.colunas,
      linhas: painel.linhas.map(({ rotulo, valores }) => [
        rotulo,
        ...valores.map((v) => (formato === 'excel' ? v : moeda.format(v))),
      ]),
      resumo: painel.totais.map(({ rotulo, valor }) => ({ rotulo, valor: moeda.format(valor) })),
    };
    this.baixando.set(true);
    try {
      await this.download[formato](cfg);
    } catch {
      this.notify.erroMsg('Não foi possível gerar o arquivo.');
    } finally {
      this.baixando.set(false);
    }
  }

  baixarNota(id: number, formato: 'pdf' | 'xml'): void {
    if (this.baixando()) return;
    this.baixando.set(true);
    this.api
      .arquivo(id, formato)
      .pipe(
        takeUntilDestroyed(this.destroy),
        finalize(() => this.baixando.set(false)),
      )
      .subscribe({
        next: (blob) => baixar(`nfse-${id}.${formato}`, blob),
        error: () => this.notify.erroMsg('Não foi possível baixar esta nota fiscal.'),
      });
  }
}
