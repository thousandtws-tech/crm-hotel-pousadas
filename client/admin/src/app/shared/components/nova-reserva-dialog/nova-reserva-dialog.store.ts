// Lógica e estado de nova-reserva-dialog — separada da camada de UI (nova-reserva-dialog.component.ts).
// O componente herda os membros; templates e comportamento não mudam.
import { DestroyRef, inject, signal, OnInit, Directive } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { HttpErrorResponse } from '@angular/common/http';
import { FormBuilder, Validators } from '@angular/forms';
import { Router } from '@angular/router';
import { ClientesApi } from '@core/api/clientes.api';
import { ReservasApi } from '@core/api/reservas.api';
import { num } from '@core/utils/num.utils';
import { marcarCpfJaCadastrado } from '@core/utils/cpf-cadastro-erro';
import { Cliente } from '@core/models/clientes.models';
import {
  AcomodacaoDisponivel,
  DisponibilidadeResponse,
  ReservaInput,
} from '@core/models/reservas.models';
import { NotifyService } from '@core/services/notify.service';
import {
  linkPagamento,
  msgLinkPagamento,
  whatsappUrl,
} from '@core/utils/link-pagamento.utils';
import { catchError, concat, distinctUntilChanged, map, merge, of, Subject, switchMap, timer } from 'rxjs';
import type { InputSignal, OutputEmitterRef } from '@angular/core';

type EstadoBuscaCliente =
  | { status: 'inativa' | 'buscando' | 'erro' }
  | { status: 'pronta'; items: Cliente[] };

/** Drawer lateral de nova reserva — fluxo: hóspede → período → disponibilidade → detalhes. */
@Directive()
export abstract class NovaReservaDialogStore implements OnInit {
  declare protected readonly fechar: OutputEmitterRef<void>;
  declare protected readonly criada: OutputEmitterRef<void>;
  declare protected readonly clienteInicial: InputSignal<Cliente | null>;
  /** Pré-seleção do mapa de ocupação (walk-in): acomodação + datas já vêm
   * preenchidas e a disponibilidade é verificada na abertura. */
  declare protected readonly preseed: InputSignal<{
    idacomodacao: number;
    entrada: string;
    saida: string;
  } | null>;

  private readonly clientesApi = inject(ClientesApi);
  private readonly reservasApi = inject(ReservasApi);
  private readonly notify = inject(NotifyService);
  private readonly fb = inject(FormBuilder);
  private readonly router = inject(Router, { optional: true });

  private readonly destroyRef = inject(DestroyRef);
  private readonly repetirBusca = new Subject<void>();
  protected readonly buscaEstado = signal<EstadoBuscaCliente>({ status: 'inativa' });
  protected readonly clienteSel = signal<Cliente | null>(null);
  protected readonly disp = signal<DisponibilidadeResponse | null>(null);
  protected readonly idAcom = signal(0);
  protected readonly salvando = signal(false);
  protected readonly erroReserva = signal('');
  protected readonly verificando = signal(false);
  /** Reserva recém-criada com o link de pagamento pronto para enviar. */
  protected readonly linkGerado = signal<{ url: string; wa: string } | null>(null);
  protected readonly reservaComFichaPendente = signal<number | null>(null);
  protected readonly buscaFoco = signal(false);
  protected readonly num = num;

  protected readonly buscaCliente = this.fb.nonNullable.control('');
  /** Cadastro rápido de hóspede (walk-in) — sem sair do drawer. */
  protected readonly novoCli = signal(false);
  protected readonly salvandoCli = signal(false);
  protected readonly formCli = this.fb.nonNullable.group({
    nome: ['', Validators.required],
    cpf: ['', [Validators.required, Validators.minLength(14)]],
    data_nascimento: ['', Validators.required],
    telefone: [''],
  });
  protected readonly form = this.fb.nonNullable.group({
    entrada: ['', Validators.required],
    saida: ['', Validators.required],
    hospedes: [1, [Validators.required, Validators.min(1)]],
    valordiaria: [null as number | null],
    pacote: [false],
    early_checkin: [false],
    late_checkout: [false],
    obs: [''],
  });

  ngOnInit(): void {
    const normalizar = (v: string) => v.trim().replace(/\s+/g, ' ');
    merge(
      this.buscaCliente.valueChanges.pipe(map(normalizar), distinctUntilChanged()),
      this.repetirBusca.pipe(map(() => normalizar(this.buscaCliente.value))),
    )
      .pipe(
        // Cancela a consulta anterior já ao digitar, não só no fim do debounce.
        switchMap((busca) =>
          busca.length < 2
            ? of<EstadoBuscaCliente>({ status: 'inativa' })
            : concat(
                of<EstadoBuscaCliente>({ status: 'buscando' }),
                timer(300).pipe(
                  switchMap(() => this.clientesApi.listarClientes(busca, 1, 8, true)),
                  map((p): EstadoBuscaCliente => ({ status: 'pronta', items: p.items })),
                  catchError(() => of<EstadoBuscaCliente>({ status: 'erro' })),
                ),
              ),
        ),
        takeUntilDestroyed(this.destroyRef),
      )
      .subscribe((estado) => this.buscaEstado.set(estado));

    // Datas e ocupação são parte da cotação; não reutilize preço de outro cenário.
    merge(
      this.form.controls.entrada.valueChanges,
      this.form.controls.saida.valueChanges,
      this.form.controls.hospedes.valueChanges,
    ).pipe(takeUntilDestroyed(this.destroyRef)).subscribe(() => this.limparDisp());

    const cliente = this.clienteInicial();
    if (cliente) this.selecionarCliente(cliente);

    const seed = this.preseed();
    if (seed) {
      this.form.patchValue(
        { entrada: seed.entrada, saida: seed.saida },
        { emitEvent: false },
      );
      this.seedPendente = seed.idacomodacao;
      this.verificar();
    }
  }

  /** Acomodação do mapa a pré-selecionar assim que a disponibilidade chegar. */
  private seedPendente = 0;

  private limparDisp(): void {
    this.disp.set(null);
    this.idAcom.set(0);
  }

  selecionarCliente(c: Cliente): void {
    this.clienteSel.set(c);
    this.buscaCliente.setValue('');
    this.buscaEstado.set({ status: 'inativa' });
  }

  limparCliente(): void {
    this.clienteSel.set(null);
    this.buscaCliente.setValue('');
  }

  tentarBuscaNovamente(): void {
    this.repetirBusca.next();
  }

  /** Abre o mini-cadastro levando o que já foi digitado na busca (nome ou CPF). */
  abrirNovoCliente(): void {
    this.novoCli.set(true);
    const v = this.buscaCliente.value.trim();
    if (!v) return;
    if (/^\d[\d.\-]*$/.test(v) && v.replace(/\D/g, '').length >= 3) {
      this.mascaraCpf(v);
    } else {
      this.formCli.patchValue({ nome: v });
    }
  }

  mascaraCpf(v: string): void {
    const d = v.replace(/\D/g, '').slice(0, 11);
    const m =
      d.length > 9
        ? `${d.slice(0, 3)}.${d.slice(3, 6)}.${d.slice(6, 9)}-${d.slice(9)}`
        : d.length > 6
          ? `${d.slice(0, 3)}.${d.slice(3, 6)}.${d.slice(6)}`
          : d.length > 3
            ? `${d.slice(0, 3)}.${d.slice(3)}`
            : d;
    this.formCli.controls.cpf.setValue(m, { emitEvent: false });
  }

  criarClienteRapido(): void {
    if (this.salvandoCli() || this.formCli.controls.cpf.hasError('cpfJaCadastrado')) return;
    if (this.formCli.invalid) {
      this.notify.aviso('Preencha nome, CPF e data de nascimento.');
      return;
    }
    this.salvandoCli.set(true);
    const v = this.formCli.getRawValue();
    this.clientesApi
      .criarCliente({
        nome: v.nome.trim(),
        cpf: v.cpf.replace(/\D/g, ''),
        data_nascimento: v.data_nascimento,
        telefone: v.telefone.trim() || null,
      })
      .subscribe({
        next: (c) => {
          this.salvandoCli.set(false);
          this.novoCli.set(false);
          this.selecionarCliente(c);
          this.notify.ok(`Hóspede ${c.nome} cadastrado e selecionado.`);
        },
        error: (e) => {
          this.salvandoCli.set(false);
          if (marcarCpfJaCadastrado(e, this.formCli.controls.cpf, v.cpf)) {
            document.getElementById('nc-cpf')?.focus();
          } else {
            this.notify.erro(e);
          }
        },
      });
  }

  datasValidas(): boolean {
    const { entrada, saida } = this.form.getRawValue();
    return !!entrada && !!saida && saida > entrada;
  }

  podeConsultar(): boolean {
    return this.datasValidas() && this.form.controls.hospedes.valid;
  }

  verificar(): void {
    if (!this.podeConsultar() || this.verificando()) return;
    this.verificando.set(true);
    const { entrada, saida, hospedes } = this.form.getRawValue();
    this.reservasApi.disponibilidade(entrada, saida, undefined, hospedes).subscribe({
      next: (d) => {
        this.verificando.set(false);
        const atual = this.form.getRawValue();
        if (atual.entrada !== entrada || atual.saida !== saida || atual.hospedes !== hospedes) return;
        this.disp.set(d);
        if (d.acomodacoes.length === 1) {
          this.idAcom.set(d.acomodacoes[0].id);
        } else {
          this.idAcom.set(0);
        }
        if (this.seedPendente) {
          const id = this.seedPendente;
          this.seedPendente = 0;
          if (d.acomodacoes.some((a) => a.id === id)) this.idAcom.set(id);
        }
      },
      error: (e) => {
        this.verificando.set(false);
        this.notify.erro(e);
      },
    });
  }

  acomodacaoSelecionada(): AcomodacaoDisponivel | undefined {
    return this.disp()?.acomodacoes.find((a) => a.id === this.idAcom());
  }

  subtotalDiarias(acomodacao: AcomodacaoDisponivel): number {
    const manual = this.form.controls.valordiaria.value;
    const diarias = this.disp()?.diarias ?? 0;
    if (manual != null && manual > 0) return this.form.controls.pacote.value ? manual : manual * diarias;
    if (acomodacao.valor_estadia != null) return num(acomodacao.valor_estadia);
    return num(acomodacao.valor) * diarias;
  }

  pronto(): boolean {
    return (
      this.form.valid &&
      (!this.form.controls.pacote.value || (this.form.controls.valordiaria.value ?? 0) > 0) &&
      this.clienteSel() !== null &&
      this.disp()?.acomodacoes.some((a: AcomodacaoDisponivel) => a.id === this.idAcom()) === true
    );
  }

  salvar(): void {
    const c = this.clienteSel();
    if (!c || !this.pronto() || this.salvando() || this.verificando()) return;
    this.salvando.set(true);
    this.erroReserva.set('');
    const v = this.form.getRawValue();
    const input: ReservaInput = {
      idacomodacao: this.idAcom(),
      idcliente: c.id,
      quantidade_hospedes: v.hospedes,
      entradaprevista: v.entrada,
      saidaprevista: v.saida,
      obs: v.obs || null,
      valordiaria: v.pacote ? null : v.valordiaria ?? null,
      ...(v.pacote && v.valordiaria ? {valor_pacote: v.valordiaria} : {}),
      early_checkin: v.early_checkin === true,
      late_checkout: v.late_checkout === true,
    };
    this.reservasApi.criarReserva(input).subscribe({
      next: (res) => {
        this.salvando.set(false);
        // Reserva criada → já oferece o link de pagamento para enviar
        // "na hora" (WhatsApp/cópia) sem sair do drawer.
        if (c.data_nascimento === null) {
          if (this.router?.url.startsWith('/recepcao')) this.reservaComFichaPendente.set(res.id);
          else this.criada.emit();
        } else if (res.token_publico) {
          const url = linkPagamento(res.token_publico);
          const acom =
            this.disp()?.acomodacoes.find((a) => a.id === this.idAcom())?.nome ?? '';
          const wa = whatsappUrl(
            c.telefone,
            msgLinkPagamento({
              hospede: c.nome,
              acomodacao: acom,
              entrada: v.entrada,
              saida: v.saida,
              url,
            }),
          );
          this.linkGerado.set({ url, wa });
        } else {
          this.criada.emit();
        }
      },
      error: (e) => {
        this.salvando.set(false);
        const conflito = e instanceof HttpErrorResponse && e.status === 409;
        this.erroReserva.set(conflito
          ? 'Reserva não criada. O hóspede continua selecionado. Confira a disponibilidade novamente.'
          : 'Reserva não criada. O hóspede continua selecionado. Confira a mensagem e tente novamente.');
        if (conflito) this.limparDisp();
        this.notify.erro(e);
      },
    });
  }

  async copiarLink(): Promise<void> {
    const l = this.linkGerado();
    if (!l) return;
    try {
      await navigator.clipboard.writeText(l.url);
      this.notify.ok('Link de pagamento copiado.');
    } catch {
      this.notify.aviso('Não foi possível copiar — selecione e copie manualmente.');
    }
  }

  protected abrirRecebimentoDaReserva(): void {
    const id = this.reservaComFichaPendente();
    const router = this.router;
    if (!id || !router) return;
    this.concluir();
    void router.navigate(['/recepcao/reserva', id]);
  }

  abrirWhatsApp(): void {
    const l = this.linkGerado();
    if (l) window.open(l.wa, '_blank', 'noopener');
  }

  concluir(): void {
    this.criada.emit();
  }

  iniciais(nome: string): string {
    const p = nome.trim().split(/\s+/).filter(Boolean);
    return ((p[0]?.[0] ?? '') + (p.length > 1 ? p[p.length - 1][0] : '')).toUpperCase() || '?';
  }
}
