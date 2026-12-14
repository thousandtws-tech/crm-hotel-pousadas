import { DOCUMENT } from '@angular/common';
import { DestroyRef, inject, isDevMode, NgZone, Service, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { SwUpdate } from '@angular/service-worker';
import { fromEvent, merge, timer } from 'rxjs';

export const APP_UPDATE_RECOVERY = 'pousada:app-update-recovery';
const POLL_MS = 3 * 60 * 1000;
const FRESH_CHECK_MS = 15_000;
const BUNDLE = /^main-[a-z0-9_-]+\.js$/i;
const RELEASE = /^[a-f0-9]{7,64}$/i;

export interface AppRelease {
  id: string;
  bundle?: string;
  version?: string;
  builtAt?: string;
  summary?: string;
  recovery?: boolean;
}

export function readAppRelease(input: unknown): AppRelease | null {
  if (!input || typeof input !== 'object') return null;
  const value = input as Record<string, unknown>;
  if (typeof value['bundle'] !== 'string' || !BUNDLE.test(value['bundle'])) return null;
  const bundle = value['bundle'];
  const version = typeof value['version'] === 'string' && RELEASE.test(value['version'])
    ? value['version'].slice(0, 12) : undefined;
  const builtAt = typeof value['builtAt'] === 'string' && value['builtAt'].length <= 26
    && /^\d{4}-\d\d-\d\dT/.test(value['builtAt']) && Number.isFinite(Date.parse(value['builtAt']))
    ? value['builtAt'] : undefined;
  const summary = typeof value['summary'] === 'string' ? value['summary'].trim().slice(0, 160) : undefined;
  return { id: bundle, bundle, version, builtAt, ...(summary ? { summary } : {}) };
}

export function requiresManualRecovery(doc: Document): void {
  const win = doc.defaultView;
  if (win) win.dispatchEvent(new Event(APP_UPDATE_RECOVERY));
}

@Service()
export class AppUpdateService {
  private readonly doc = inject(DOCUMENT);
  private readonly sw = inject(SwUpdate, { optional: true });
  private readonly zone = inject(NgZone);
  private readonly destroy = inject(DestroyRef);
  private readonly win = this.doc.defaultView;
  private readonly currentBundle = Array.from(this.doc.scripts)
    .map((script) => script.getAttribute('src')?.split(/[/?#]/).at(-1))
    .find((name): name is string => !!name && BUNDLE.test(name));
  readonly currentRelease = readAppRelease({ bundle: this.currentBundle,
    builtAt: this.doc.querySelector('meta[name="app-release-built-at"]')?.getAttribute('content'),
  });
  private readonly version = signal<AppRelease | null>(null);
  private lastCheck = -Infinity;
  private swInFlight = false;
  private networkInFlight = false;
  private recoverySeen = false;
  readonly pending = this.version.asReadonly();

  constructor() {
    const win = this.win;
    if (!win) return;
    fromEvent(win, APP_UPDATE_RECOVERY).pipe(takeUntilDestroyed(this.destroy)).subscribe(() => this.recovery());

    if (this.sw?.isEnabled) {
      this.sw.versionUpdates.pipe(takeUntilDestroyed(this.destroy)).subscribe((event) => {
        if (event.type !== 'VERSION_READY') return;
        const release = readAppRelease(event.latestVersion.appData);
        if (release?.bundle === this.currentBundle) {
          this.offer({ ...release, id: event.latestVersion.hash, bundle: undefined });
        } else {
          this.offer(release ?? { id: event.latestVersion.hash });
        }
      });
      this.sw.unrecoverable.pipe(takeUntilDestroyed(this.destroy)).subscribe(() => this.recovery());
    }

    // A compilação isolada de laboratório não consulta canais de produção.
    if (isDevMode() || ['localhost', '127.0.0.1', '[::1]'].includes(win.location.hostname)) return;
    this.zone.runOutsideAngular(() => {
      merge(timer(4_000, POLL_MS), fromEvent(this.doc, 'visibilitychange'), fromEvent(win, 'online'))
        .pipe(takeUntilDestroyed(this.destroy))
        .subscribe(() => this.check());
    });
  }

  reload(): void {
    // Recarregar troca o conjunto inteiro de index/chunks de forma consistente.
    // activateUpdate() sem navegação pode misturar versões dos lazy chunks.
    this.win?.location.reload();
  }

  private offer(release: AppRelease): void {
    if (release.bundle && release.bundle === this.currentBundle) return;
    this.zone.run(() => this.version.update((prev) => prev?.id === release.id ? prev : release));
  }

  private recovery(): void {
    if (this.recoverySeen) return;
    this.recoverySeen = true;
    if (!this.version()) this.offer({ id: 'recovery', recovery: true });
  }

  private check(): void {
    const win = this.win;
    if (!win || this.doc.hidden || win.navigator.onLine === false) return;
    const now = Date.now();
    if (now - this.lastCheck < FRESH_CHECK_MS) return;
    this.lastCheck = now;

    if (this.sw?.isEnabled && !this.swInFlight) {
      this.swInFlight = true;
      void this.sw.checkForUpdate().catch(() => false).finally(() => { this.swInFlight = false; });
    }
    // Com o SW no controle esperamos VERSION_READY (todos os chunks já disponíveis).
    if (win.navigator.serviceWorker?.controller || !this.currentBundle || this.networkInFlight) return;
    this.networkInFlight = true;
    void win.fetch('/release-version.json?ngsw-bypass=true', {
      credentials: 'same-origin',
      cache: 'no-store',
      redirect: 'error',
      signal: AbortSignal.timeout(6_000),
    }).then(async (response) => {
      if (!response.ok || !(response.headers.get('content-type') ?? '').includes('application/json')) return;
      const release = readAppRelease(await response.json());
      if (release && !win.navigator.serviceWorker?.controller) this.offer(release);
    }).catch(() => { /* Falha transitória não interrompe a operação. */ })
      .finally(() => { this.networkInFlight = false; });
  }
}
