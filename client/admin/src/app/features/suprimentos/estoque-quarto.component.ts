import { DatePipe } from '@angular/common';
import { HttpErrorResponse } from '@angular/common/http';
import { afterNextRender, Component, computed, ElementRef, inject, Injector, signal } from '@angular/core';
import { MatIconModule } from '@angular/material/icon';
import { FormControl, FormGroup, ReactiveFormsModule, Validators } from '@angular/forms';
import { firstValueFrom, forkJoin, timeout } from 'rxjs';
import { EstoqueQuartoApi } from '../../core/api/estoque-quarto.api';
import {
  EntradaEstoqueQuarto, EstoqueQuarto, EstoqueQuartoItem, EstoqueQuartoMovimento, TipoEstoqueQuarto,
} from '../../core/models/estoque-quarto.models';

@Component({
  selector: 'app-estoque-quarto',
  imports: [DatePipe, MatIconModule, ReactiveFormsModule],
  templateUrl: './estoque-quarto.component.html',
  styleUrl: './estoque-quarto.component.css',
})
export class EstoqueQuartoComponent {
  private readonly api = inject(EstoqueQuartoApi);
  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef);
  private readonly injector = inject(Injector);
  protected readonly quartos = signal<EstoqueQuarto[]>([]);
  protected readonly quarto = signal<number | null>(null);
  protected readonly itens = signal<EstoqueQuartoItem[]>([]);
  protected readonly historico = signal<EstoqueQuartoMovimento[]>([]);
  protected readonly configurados = computed(() => this.itens().filter(i => i.saldo !== null));
  protected readonly busca = signal('');
  protected readonly apenasPendencias = signal(false);
  protected readonly painel = signal<'movimento' | 'configuracao' | null>(null);
  protected readonly ultimaLeitura = signal<Date | null>(null);
  protected readonly detalheCarregado = signal(false);
  protected readonly quartoAtual = computed(() => this.quartos().find(q => q.id === this.quarto()));
  protected readonly quartosComPendencias = computed(() => this.quartos().filter(q => q.faltando > 0).length);
  protected readonly itensARepor = computed(() => this.quartos().reduce((total, q) => total + q.faltando, 0));
  protected readonly quartosFiltrados = computed(() => {
    const termos = normalizar(this.busca().trim()).split(/\s+/);
    return this.quartos().filter(q => {
      const descricao = normalizar(`${q.numero} ${q.nome}`);
      return (!this.apenasPendencias() || q.faltando > 0) && termos.every(termo => descricao.includes(termo));
    });
  });
  protected readonly saldosOrdenados = computed(() =>
    [...this.configurados()].sort((a, b) => Number(this.faltam(b) > 0) - Number(this.faltam(a) > 0)),
  );
  protected readonly ocupada = signal(false);
  protected readonly erro = signal('');
  protected readonly mensagem = signal('');
  protected readonly pendente = signal<EntradaEstoqueQuarto | null>(null);
  protected readonly destinoVisivel = signal(false);
  protected readonly conferencia = signal(false);
  protected readonly tipos: Record<TipoEstoqueQuarto, string> = {
    reposicao: 'Reposição', consumo: 'Consumo', perda: 'Perda',
    transferencia: 'Transferência', conferencia: 'Conferência',
  };

  protected readonly configuracao = new FormGroup({
    item: new FormControl('', { nonNullable: true, validators: Validators.required }),
    meta: new FormControl<number | null>(null, [Validators.required, Validators.min(0)]),
  });

  protected readonly movimento = new FormGroup({
    iditem: new FormControl('', { nonNullable: true, validators: Validators.required }),
    tipo: new FormControl<TipoEstoqueQuarto>('reposicao', { nonNullable: true }),
    quantidade: new FormControl<number | null>(null, [Validators.required, Validators.min(0)]),
    iddestino: new FormControl('', { nonNullable: true }),
    motivo: new FormControl('', { nonNullable: true, validators: [Validators.maxLength(500)] }),
  });

  constructor() { void this.carregar(); }

  protected faltam(item: EstoqueQuartoItem): number {
    return Math.max(0, (item.meta ?? 0) - (item.saldo ?? 0));
  }

  protected abrirAcao(acao: 'movimento' | 'configuracao', item?: EstoqueQuartoItem): void {
    if (this.ocupada() || this.pendente()) return;
    this.erro.set('');
    this.mensagem.set('');
    if (item && acao === 'movimento') {
      this.movimento.controls.iditem.setValue(String(item.id));
      this.movimento.controls.tipo.setValue('reposicao');
      this.movimento.controls.quantidade.setValue(this.faltam(item) || null);
      this.atualizarTipo();
    }
    this.painel.set(acao);
    afterNextRender(() => {
      const seletor = acao === 'movimento' ? '#estoque-quarto-item-movimento' : '#estoque-quarto-item-meta';
      this.host.nativeElement.querySelector<HTMLSelectElement>(seletor)?.focus();
    }, { injector: this.injector });
  }

  protected async carregar(id = this.quarto()): Promise<void> {
    this.ocupada.set(true);
    this.erro.set('');
    this.detalheCarregado.set(false);
    try {
      const quartos = await firstValueFrom(this.api.quartos());
      this.quartos.set(quartos);
      const selecionado = quartos.find(q => q.id === id)?.id ?? quartos[0]?.id ?? null;
      this.quarto.set(selecionado);
      if (selecionado !== null) {
        const res = await firstValueFrom(forkJoin({
          itens: this.api.itens(selecionado), historico: this.api.historico(selecionado),
        }));
        this.itens.set(res.itens);
        this.historico.set(res.historico);
        this.detalheCarregado.set(true);
      }
      this.ultimaLeitura.set(new Date());
    } catch (e) {
      this.itens.set([]);
      this.historico.set([]);
      this.erro.set(this.detalhe(e, 'Não foi possível carregar o estoque.'));
    } finally { this.ocupada.set(false); }
  }

  protected async escolherQuarto(id: number): Promise<void> {
    if (this.pendente() || this.ocupada() || id === this.quarto()) return;
    this.configuracao.reset();
    this.movimento.reset();
    this.painel.set(null);
    this.atualizarTipo();
    this.mensagem.set('');
    this.itens.set([]);
    this.historico.set([]);
    await this.carregar(id);
    if (this.detalheCarregado() && this.quarto() === id && matchMedia('(max-width: 795px)').matches) {
      afterNextRender(() => {
        const titulo = this.host.nativeElement.querySelector<HTMLElement>('#saldo-quarto');
        titulo?.focus({ preventScroll: true });
        titulo?.scrollIntoView({ block: 'start' });
      }, { injector: this.injector });
    }
  }

  protected escolherItem(): void {
    const item = this.itens().find(i => i.id === Number(this.configuracao.controls.item.value));
    this.configuracao.controls.meta.setValue(item?.meta ?? null);
  }

  protected atualizarTipo(): void {
    const tipo = this.movimento.controls.tipo.value;
    this.destinoVisivel.set(tipo === 'transferencia');
    this.conferencia.set(tipo === 'conferencia');
  }

  protected async configurar(): Promise<void> {
    const id = this.quarto();
    const { item, meta } = this.configuracao.getRawValue();
    if (id === null || this.ocupada() || this.pendente()) return;
    if (!item || meta === null || this.configuracao.invalid || !Number.isInteger(meta) || meta > 2147483647) {
      this.erro.set('Selecione o item e informe uma quantidade esperada válida.');
      return;
    }
    this.ocupada.set(true);
    this.mensagem.set('');
    try {
      await firstValueFrom(this.api.configurar(id, Number(item), meta));
      await this.carregar(id);
      this.mensagem.set('Quantidade esperada atualizada.');
    } catch (e) {
      this.erro.set(this.detalhe(e, 'Não foi possível configurar o item.'));
    } finally { this.ocupada.set(false); }
  }

  protected async registrar(): Promise<void> {
    const id = this.quarto();
    if (id === null || this.ocupada()) return;
    const { iditem, tipo, quantidade, iddestino, motivo } = this.movimento.getRawValue();
    let entrada = this.pendente();
    if (!entrada) {
      if (this.movimento.invalid || !iditem || quantidade === null ||
          !Number.isInteger(quantidade) || quantidade > 2147483647 ||
          (tipo !== 'conferencia' && quantidade === 0) ||
          (tipo === 'conferencia' && !motivo.trim()) ||
          (tipo === 'transferencia' && (!iddestino || Number(iddestino) === id))) {
        this.erro.set('Confira o item, a quantidade, o destino e o motivo da movimentação.');
        return;
      }
      entrada = { operacao: crypto.randomUUID(), iditem: Number(iditem), tipo, quantidade,
        iddestino: tipo === 'transferencia' ? Number(iddestino) : null, motivo: motivo.trim() };
      this.pendente.set(entrada);
    }
    this.ocupada.set(true);
    this.erro.set('');
    this.mensagem.set('');
    try {
      await firstValueFrom(this.api.movimentar(id, entrada).pipe(timeout(15000)));
      this.pendente.set(null);
      this.movimento.controls.quantidade.reset(null);
      this.movimento.controls.motivo.reset('');
      await this.carregar(id);
      this.mensagem.set('Movimentação registrada.');
    } catch (e) {
      if (e instanceof HttpErrorResponse && [400, 403, 404, 409, 422].includes(e.status)) {
        this.pendente.set(null);
        this.erro.set(this.detalhe(e, 'Movimentação recusada.'));
      } else {
        this.erro.set('Sem confirmação do servidor. Clique em Tentar novamente para consultar a mesma operação, sem duplicá-la.');
      }
    } finally { this.ocupada.set(false); }
  }

  private detalhe(error: unknown, padrao: string): string {
    if (error instanceof HttpErrorResponse) {
      const mensagem: unknown = error.error?.erro?.mensagem;
      if (typeof mensagem === 'string') return mensagem;
    }
    return padrao;
  }
}

function normalizar(termo: string): string {
  return termo.normalize('NFD').replace(/\p{Diacritic}/gu, '').toLocaleLowerCase('pt-BR');
}
