import { afterNextRender, Component, DestroyRef, ElementRef, Injector, TemplateRef, computed, inject, input, output, signal, viewChild } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { FormBuilder, ReactiveFormsModule, Validators } from '@angular/forms';
import { HttpErrorResponse } from '@angular/common/http';
import { DatePipe } from '@angular/common';
import { Router } from '@angular/router';
import { Dialog, type DialogRef } from '@angular/cdk/dialog';
import { MatIconModule } from '@angular/material/icon';
import { catchError, debounceTime, distinctUntilChanged, map, of, startWith, Subject, switchMap, timeout } from 'rxjs';
import { ClientesApi } from '@core/api/clientes.api';
import type { Cliente } from '@core/models/clientes.models';
import { NotifyService } from '@core/services/notify.service';
import { BottomSheetComponent } from '@shared/components/bottom-sheet/bottom-sheet.component';
import { FotoCaptureComponent } from '@shared/components/foto-capture/foto-capture.component';
import { DateInputComponent } from '@shared/components/date-input/date-input.component';
import { NovaReservaDialogComponent } from '@shared/components/nova-reserva-dialog/nova-reserva-dialog.component';

@Component({
  selector: 'app-internacionais',
  imports: [DatePipe, MatIconModule, ReactiveFormsModule, BottomSheetComponent, DateInputComponent, FotoCaptureComponent, NovaReservaDialogComponent],
  templateUrl: './internacionais.component.html',
  styleUrl: './internacionais.component.css',
})
export class InternacionaisComponent {
  readonly gatilho = input<HTMLElement | null>(null);
  readonly fechou = output<void>();
  private readonly router = inject(Router);
  private readonly injector = inject(Injector);
  private readonly tituloEtapa = viewChild<ElementRef<HTMLElement>>('tituloEtapa');
  protected readonly etapas = ['Buscar', 'Identificação', 'Contato', 'Revisão'] as const;
  protected readonly etapa = signal(0);
  protected readonly confirmouSaida = signal(false);
  private readonly api = inject(ClientesApi);
  private readonly notify = inject(NotifyService);
  private readonly destroy = inject(DestroyRef);
  private readonly fb = inject(FormBuilder).nonNullable;
  private readonly recarregar = new Subject<void>();
  private readonly dialog = inject(Dialog);
  private cameraRef?: DialogRef;
  private foto: Blob | null = null;
  private leitura?: AbortController;
  protected readonly lendoPassaporte = signal(false);
  protected readonly leituraMensagem = signal('');
  protected readonly leituraFalhou = signal(false);
  protected readonly fotoPreview = signal<string | null>(null);

  protected readonly busca = this.fb.control('');
  protected readonly reservando = signal<Cliente | null>(null);
  protected readonly salvando = signal(false);
  protected readonly falha = signal('');
  protected readonly carregando = signal(true);
  protected readonly falhaLista = signal(false);
  protected readonly itens = signal<Cliente[]>([]);
  protected readonly total = signal(0);
  protected readonly pagina = signal(1);
  protected readonly paginas = computed(() => Math.max(1, Math.ceil(this.total() / 12)));

  protected readonly form = this.fb.group({
    nome: ['', [Validators.required, Validators.maxLength(150)]],
    data_nascimento: ['', Validators.required],
    nacionalidade: ['', [Validators.required, Validators.maxLength(100)]],
    pais: ['', [Validators.required, Validators.maxLength(100)]],
    pais_emissor: ['', [Validators.required, Validators.pattern(/^[A-Za-z]{2}$/)]],
    passaporte: ['', [Validators.required, Validators.maxLength(40), Validators.pattern(/^(?=.*[a-zA-Z0-9])[a-zA-Z0-9 -]+$/)]],
    email: ['', [Validators.email, Validators.maxLength(254)]],
    telefone: ['', [Validators.maxLength(32), Validators.pattern(/^\+?[0-9 ()-]*$/)]],
  });

  constructor() {
    this.destroy.onDestroy(() => {
      this.leitura?.abort();
      this.cameraRef?.close();
      this.removerFoto();
    });
    this.recarregar.pipe(
      startWith(undefined),
      switchMap(() => {
        this.carregando.set(true);
        this.falhaLista.set(false);
        return this.api.listarInternacionais(this.busca.value.trim() || null, this.pagina()).pipe(
          catchError(() => of(null)),
        );
      }),
      takeUntilDestroyed(this.destroy),
    ).subscribe((p) => {
      this.carregando.set(false);
      this.falhaLista.set(p === null);
      this.itens.set(p?.items ?? []);
      this.total.set(p?.total ?? 0);
    });
    this.busca.valueChanges.pipe(debounceTime(250), distinctUntilChanged(), takeUntilDestroyed(this.destroy))
      .subscribe(() => this.irPara(1));
  }

  protected irPara(pagina: number): void {
    this.pagina.set(pagina);
    this.recarregar.next();
  }

  protected novo(): void {
    this.leituraMensagem.set('');
    this.leituraFalhou.set(false);
    this.removerFoto();
    this.form.reset();
    this.irEtapa(1);
  }

  protected fechar(): void {
    if (this.cameraRef || this.salvando() || this.confirmouSaida()) return;
    this.confirmouSaida.set(true);
    this.cancelarLeitura();
    this.removerFoto();
    this.form.reset();
    if (this.gatilho()) this.fechou.emit();
    else void this.router.navigate(['/recepcao'], { replaceUrl: true });
  }

  protected abrirCamera(template: TemplateRef<unknown>, documento = false): void {
    if (this.salvando() || this.cameraRef || this.lendoPassaporte()) return;
    if (documento) {
      this.leituraFalhou.set(false);
      this.leituraMensagem.set('');
    }
    const ref = this.dialog.open(template, {
      ariaLabel: documento ? 'Ler passaporte' : 'Capturar foto do hóspede',
      ariaModal: true,
      width: 'min(560px, calc(100vw - 24px))',
      maxHeight: 'calc(100dvh - 24px)',
      maxWidth: '100vw',
      autoFocus: 'first-tabbable',
      restoreFocus: true,
    });
    this.cameraRef = ref;
    ref.closed.subscribe(() => {
      if (this.cameraRef === ref) {
        this.cameraRef = undefined;
        if (documento) this.cancelarLeitura();
      }
    });
  }

  protected async lerPassaporteAutomatico(video: HTMLVideoElement): Promise<void> {
    if (this.lendoPassaporte() || this.etapa() !== 1) return;
    const controle = new AbortController();
    this.leitura = controle;
    const antes = this.form.getRawValue();
    this.lendoPassaporte.set(true);
    this.leituraFalhou.set(false);
    this.leituraMensagem.set('Procurando as duas linhas…');
    try {
      const { lerPassaporteNaFaixa } = await import('./passaporte-ocr');
      const dados = await lerPassaporteNaFaixa(video, controle.signal);
      if (controle.signal.aborted) return;
      if (!dados) throw new Error('Leitura incompleta');
      for (const campo of ['nome', 'data_nascimento', 'nacionalidade', 'pais_emissor', 'passaporte'] as const) {
        if (dados[campo] && this.form.controls[campo].value === antes[campo]) {
          this.form.controls[campo].setValue(dados[campo]);
        }
      }
      this.leituraMensagem.set('Dados sugeridos. Confira com o passaporte e informe o país de residência.');
      this.leitura = undefined;
      this.lendoPassaporte.set(false);
      this.cameraRef?.close();
    } catch {
      if (controle.signal.aborted) return;
      this.leituraFalhou.set(true);
      this.leituraMensagem.set('Não deu para ler. Evite reflexos, centralize as linhas e tente de novo.');
    } finally {
      if (this.leitura === controle) {
        this.leitura = undefined;
        this.lendoPassaporte.set(false);
      }
    }
  }

  protected cancelarLeitura(): void {
    if (!this.leitura) return;
    this.leitura.abort();
    this.leitura = undefined;
    this.lendoPassaporte.set(false);
    this.leituraFalhou.set(false);
    this.leituraMensagem.set('Leitura cancelada. Você pode preencher os campos.');
  }

  protected confirmarFoto(blob: Blob): void {
    this.removerFoto();
    this.foto = blob;
    this.fotoPreview.set(URL.createObjectURL(blob));
  }

  protected removerFoto(): void {
    const url = this.fotoPreview();
    if (url) URL.revokeObjectURL(url);
    this.foto = null;
    this.fotoPreview.set(null);
  }

  protected irEtapa(etapa: number): void {
    if (etapa !== 1) this.cancelarLeitura();
    this.falha.set('');
    this.etapa.set(etapa);
    afterNextRender(() => this.tituloEtapa()?.nativeElement.focus(), { injector: this.injector });
  }

  protected avancar(): void {
    if (this.lendoPassaporte()) return;
    const atual = this.etapa();
    const c = this.form.controls;
    const campos = atual === 1
      ? [c.nome, c.data_nascimento, c.nacionalidade, c.pais, c.pais_emissor, c.passaporte]
      : [c.email, c.telefone];
    campos.forEach((campo) => campo.markAsTouched());
    if (campos.some((campo) => campo.invalid || (atual === 1 && !campo.value.trim()))) {
      this.falha.set(atual === 1
        ? 'Confira os campos obrigatórios e o código do país emissor.'
        : 'Confira o e-mail e o telefone com DDI, ou deixe-os em branco.');
      return;
    }
    this.irEtapa(atual + 1);
  }

  protected iniciarReserva(cliente: Cliente): void {
    this.irEtapa(0);
    this.reservando.set(cliente);
  }

  protected salvar(reservar = false): void {
    if (this.salvando() || this.etapa() !== 3) return;
    this.falha.set('');
    this.form.markAllAsTouched();
    if (this.form.invalid) {
      this.falha.set('Confira os campos obrigatórios, o código do país emissor e os dados de contato.');
      return;
    }
    const { pais_emissor, passaporte, ...cliente } = this.form.getRawValue();
    const foto = this.foto;
    this.salvando.set(true);
    this.api.criarInternacional({
      cliente: { ...cliente, email: cliente.email.trim() || null, telefone: cliente.telefone.trim() || null },
      pais_emissor: pais_emissor.toUpperCase(),
      passaporte,
    }).pipe(
      switchMap((salvo) => foto
        ? this.api.uploadFotoCliente(salvo.id, foto).pipe(
          timeout({ first: 15000 }),
          map(() => ({ salvo: { ...salvo, tem_foto: true }, falhaFoto: false })),
          catchError(() => of({ salvo, falhaFoto: true })),
        )
        : of({ salvo, falhaFoto: false })),
      takeUntilDestroyed(this.destroy),
    ).subscribe({
      next: ({ salvo, falhaFoto }) => {
        this.salvando.set(false);
        this.removerFoto();
        this.form.reset();
        this.notify.ok('Hóspede internacional cadastrado.');
        if (falhaFoto) {
          this.notify.aviso('O cadastro foi salvo, mas a foto não foi confirmada. Confira na ficha do hóspede.');
        }
        this.busca.setValue('', { emitEvent: false });
        this.irPara(1);
        if (reservar) this.iniciarReserva(salvo);
        else this.irEtapa(0);
      },
      error: (e: HttpErrorResponse) => {
        this.salvando.set(false);
        this.falha.set(e.status === 409
          ? 'Esse documento ou contato já está cadastrado. Busque o hóspede antes de criar outra ficha.'
          : e.status === 422 || e.status === 400
            ? 'Confira os dados e a data de nascimento. Este cadastro é para o titular adulto.'
            : 'Não foi possível salvar. Tente novamente.');
      },
    });
  }

  protected concluirReserva(): void {
    this.reservando.set(null);
    this.notify.ok('Reserva criada.');
  }
}
