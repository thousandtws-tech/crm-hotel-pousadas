// Lógica e estado de verificacao-pendente — separada da camada de UI (verificacao-pendente.component.ts).
// O componente herda os membros; templates e comportamento não mudam.
import { DestroyRef, OnDestroy, OnInit, computed, inject, signal, Directive } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { finalize } from 'rxjs';
import { Router } from '@angular/router';
import { VerificacaoApi } from '@core/api/verificacao.api';
import { AuthStore } from '@core/services/auth.store';
import { NotifyService } from '@core/services/notify.service';
import { invalidarCacheVerificacao, marcarBypassAdmin } from '@core/guards/verificacao.guard';
import type { MinhaVerificacao, StatusVerificacao } from '@core/models';

const POLL_MS = 10_000;

@Directive()
export abstract class VerificacaoPendenteStore implements OnInit, OnDestroy {
  private readonly api = inject(VerificacaoApi);
  private readonly auth = inject(AuthStore);
  private readonly router = inject(Router);
  private readonly notify = inject(NotifyService);
  private readonly destroy = inject(DestroyRef);

  protected readonly v = signal<MinhaVerificacao | null>(null);
  protected readonly criando = signal(false);
  protected readonly erro = signal(false);
  protected readonly atualizando = signal(false);
  protected readonly ultimoCheck = signal<string | null>(null);
  private timer: ReturnType<typeof setInterval> | null = null;
  private retorno: ReturnType<typeof setTimeout> | null = null;

  protected readonly aprovada = computed(() => this.v()?.aprovada === true);
  protected readonly pendente = computed(() => {
    const s = this.v()?.status;
    return s !== undefined && !this.aprovada() && !this.recusada();
  });
  protected readonly recusada = computed(() => {
    const s = this.v()?.status;
    return s === 'recusada' || s === 'kyc_expirada';
  });
  protected readonly icone = computed(() => {
    if (this.aprovada()) return 'verified_user';
    const s: StatusVerificacao | undefined = this.v()?.status;
    if (s === 'em_andamento' || s === 'em_revisao' || s === 'reenviada') return 'hourglass_top';
    if (this.recusada()) return 'gpp_bad';
    return 'shield';
  });
  protected readonly titulo = computed(() => {
    if (this.aprovada()) return 'Identidade verificada';
    if (this.recusada()) return 'Verificação não concluída';
    return 'Verifique sua identidade';
  });
  protected readonly subtitulo = computed(() => {
    if (this.aprovada()) return 'Tudo certo — você já pode usar o sistema.';
    if (this.recusada()) return 'Não foi possível confirmar sua identidade desta vez.';
    return 'Valide seu documento e sua selfie pelo Didit para liberar o acesso. Você pode voltar a esta tela para acompanhar o resultado.';
  });

  ngOnInit(): void {
    this.atualizar();
    this.timer = setInterval(() => this.atualizar(), POLL_MS);
  }

  ngOnDestroy(): void {
    if (this.timer) clearInterval(this.timer);
    if (this.retorno) clearTimeout(this.retorno);
  }

  protected atualizar(): void {
    if (this.atualizando() || this.retorno || this.criando()) return;
    this.atualizando.set(true);
    this.api
      .minha()
      .pipe(
        takeUntilDestroyed(this.destroy),
        finalize(() => this.atualizando.set(false)),
      )
      .subscribe({
        next: (v) => {
          this.erro.set(false);
          this.v.set(v);
          this.ultimoCheck.set(new Date().toLocaleTimeString('pt-BR'));
          if (v.aprovada || (!this.auth.isContador() && !v.bloqueado)) {
            if (this.timer) clearInterval(this.timer);
            invalidarCacheVerificacao();
            this.retorno = setTimeout(
              () => void this.router.navigateByUrl(this.auth.isContador() ? '/contabilidade' : '/'),
              900,
            );
          }
        },
        error: () => this.erro.set(true),
      });
  }

  protected criarSessao(): void {
    this.criando.set(true);
    this.api
      .minhaSessao()
      .pipe(
        takeUntilDestroyed(this.destroy),
        finalize(() => this.criando.set(false)),
      )
      .subscribe({
        next: (s) => {
          this.v.update((v) => (v ? { ...v, url: s.url, status: s.status } : v));
          window.open(s.url, '_blank', 'noopener');
        },
        error: (e) => {
          this.notify.erro(
            e?.error?.erro?.mensagem ?? 'Não foi possível gerar o link de verificação.',
          );
        },
      });
  }

  protected abrir(): void {
    const url = this.v()?.url;
    if (url) window.open(url, '_blank', 'noopener');
  }

  protected bypass(): void {
    marcarBypassAdmin();
    this.notify.ok('Acesso de administrador liberado nesta aba.');
    this.router.navigateByUrl('/');
  }

  protected sair(): void {
    this.auth.logout();
  }
}
