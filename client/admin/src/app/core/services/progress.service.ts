import { Service, computed, inject, signal } from '@angular/core';
import {
  NavigationCancel,
  NavigationEnd,
  NavigationError,
  NavigationStart,
  Router,
} from '@angular/router';

const ATRASO_HTTP = 140; // ms — requests rápidas não chegam a acender a barra
const FIM_FADE = 320;

/**
 * Alimenta `<app-progress-bar>`: barra fina no topo para navegação
 * (determinada, trickle) e para chamadas HTTP (indeterminada).
 * O interceptor `loadingInterceptor` chama httpIniciou/httpTerminou.
 */
@Service()
export class ProgressService {
  private readonly router = inject(Router);

  private readonly _valor = signal(0);
  private readonly navegando = signal(false);
  private readonly httpAtivas = signal(0);
  private readonly _finalizando = signal(false);

  readonly valor = this._valor.asReadonly();
  readonly valorArredondado = computed(() => Math.round(this._valor()));
  readonly finalizando = this._finalizando.asReadonly();
  readonly ativa = computed(() => this.navegando() || this.httpAtivas() > 0);
  /** Indeterminada quando só há HTTP em voo (sem navegação). */
  readonly indeterminada = computed(() => !this.navegando() && this.httpAtivas() > 0);

  private trickle: ReturnType<typeof setInterval> | null = null;
  private httpTimer: ReturnType<typeof setTimeout> | null = null;
  private fimTimer: ReturnType<typeof setTimeout> | null = null;
  private _pendentes = 0;

  constructor() {
    this.router.events.subscribe((e) => {
      if (e instanceof NavigationStart) this.iniciarNav();
      if (
        e instanceof NavigationEnd ||
        e instanceof NavigationCancel ||
        e instanceof NavigationError
      ) {
        this.concluirNav();
      }
    });
  }

  /** Chamado pelo interceptor HTTP (respeita SEM_PROGRESSO). */
  httpIniciou(): void {
    if (this.httpTimer) clearTimeout(this.httpTimer);
    // Atraso curto: requests que respondem rápido (cache, vizinhas)
    // não produzem flash de barra.
    this.httpTimer = setTimeout(() => {
      this.httpTimer = null;
      this.httpAtivas.update((n) => n + 1);
    }, ATRASO_HTTP);
    this._pendentes++;
  }

  httpTerminou(): void {
    this._pendentes = Math.max(0, this._pendentes - 1);
    if (this._pendentes > 0) return;
    if (this.httpTimer) {
      clearTimeout(this.httpTimer);
      this.httpTimer = null;
    }
    this.httpAtivas.set(0);
  }

  private iniciarNav(): void {
    this.cancelarFim();
    this.navegando.set(true);
    this._valor.set(Math.max(this._valor(), 8));
    this.trickle ??= setInterval(() => {
      // Aproximação assintótica a 90% — nunca chega sozinha.
      this._valor.update((v) => v + (90 - v) * 0.09);
    }, 120);
  }

  private concluirNav(): void {
    if (!this.navegando()) return;
    this.pararTrickle();
    this.navegando.set(false);
    this._valor.set(100);
    this._finalizando.set(true);
    this.fimTimer = setTimeout(() => {
      this._valor.set(0);
      this._finalizando.set(false);
      this.fimTimer = null;
    }, FIM_FADE);
  }

  private pararTrickle(): void {
    if (this.trickle) clearInterval(this.trickle);
    this.trickle = null;
  }

  private cancelarFim(): void {
    if (this.fimTimer) clearTimeout(this.fimTimer);
    this.fimTimer = null;
    this._finalizando.set(false);
  }
}
