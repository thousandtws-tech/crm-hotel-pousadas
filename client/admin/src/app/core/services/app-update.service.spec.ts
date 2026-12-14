import { TestBed } from '@angular/core/testing';
import { SwUpdate, VersionEvent } from '@angular/service-worker';
import { Subject } from 'rxjs';
import { AppUpdateService, readAppRelease, requiresManualRecovery } from './app-update.service';

describe('AppUpdateService', () => {
  it('valida o manifesto e rejeita destinos externos ou inválidos', () => {
    expect(readAppRelease({ bundle: 'main-A1B2C3D4.js', version: '123456789abcd', builtAt: '2026-12-08T13:00:00Z' }))
      .toEqual({ id: 'main-A1B2C3D4.js', bundle: 'main-A1B2C3D4.js', version: '123456789abc', builtAt: '2026-12-08T13:00:00Z' });
    expect(readAppRelease({ bundle: 'https://externo.invalid/main-A1B2C3D4.js' })).toBeNull();
    expect(readAppRelease({ bundle: 'main-A1.js', builtAt: '<b>x</b>' })?.builtAt).toBeUndefined();
  });

  it('oferece somente a versão pronta do service worker e nunca ativa sozinha', () => {
    const versionUpdates = new Subject<VersionEvent>();
    const unrecoverable = new Subject<unknown>();
    const activateUpdate = vi.fn();
    TestBed.configureTestingModule({
      providers: [{ provide: SwUpdate, useValue: { isEnabled: true, versionUpdates, unrecoverable, activateUpdate } }],
    });
    const updates = TestBed.inject(AppUpdateService);
    versionUpdates.next({ type: 'VERSION_DETECTED', version: { hash: 'segunda' } });
    expect(updates.pending()).toBeNull();
    versionUpdates.next({ type: 'VERSION_READY', currentVersion: { hash: 'primeira' }, latestVersion: {
      hash: 'segunda', appData: { bundle: 'main-PROXIMA.js' },
    } });
    expect(updates.pending()?.id).toBe('main-PROXIMA.js');
    unrecoverable.next({});
    expect(updates.pending()?.id).toBe('main-PROXIMA.js');
    expect(activateUpdate).not.toHaveBeenCalled();
  });

  it('converte uma falha de cache em opção de recuperação manual', () => {
    const updates = TestBed.inject(AppUpdateService);
    requiresManualRecovery(document);
    expect(updates.pending()).toEqual({ id: 'recovery', recovery: true });
  });
});
