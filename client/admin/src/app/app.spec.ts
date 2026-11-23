import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { SwUpdate, VersionEvent } from '@angular/service-worker';
import { of } from 'rxjs';
import { App } from './app';

function swStub(parcial: Partial<SwUpdate> = {}) {
  return {
    isEnabled: false,
    versionUpdates: of<VersionEvent>(),
    unrecoverable: of<VersionEvent>(),
    activateUpdate: vi.fn().mockResolvedValue(true),
    ...parcial,
  };
}

describe('App', () => {
  it('renderiza o shell com outlet, toasts e diálogo de confirmação', async () => {
    await TestBed.configureTestingModule({
      imports: [App],
      providers: [provideRouter([]), { provide: SwUpdate, useValue: swStub() }],
    }).compileComponents();

    const fixture = TestBed.createComponent(App);
    await fixture.whenStable();

    const el = fixture.nativeElement as HTMLElement;
    expect(el.querySelector('router-outlet')).toBeTruthy();
    expect(el.querySelector('app-toasts')).toBeTruthy();
    expect(el.querySelector('app-confirm')).toBeTruthy();
    expect(el.querySelector('.sw-update')).toBeNull();
  });

  it('mostra o aviso não-bloqueante em VERSION_READY e só ativa ao clicar', async () => {
    // activateUpdate pendente evita que .then(document.location.reload) execute
    // no jsdom, onde Location.reload é não-configurável.
    const activateUpdate = vi.fn().mockReturnValue(new Promise<boolean>(() => undefined));

    await TestBed.configureTestingModule({
      imports: [App],
      providers: [
        provideRouter([]),
        {
          provide: SwUpdate,
          useValue: swStub({
            isEnabled: true,
            versionUpdates: of({ type: 'VERSION_READY' } as VersionEvent),
            activateUpdate,
          }),
        },
      ],
    }).compileComponents();

    const fixture = TestBed.createComponent(App);
    await fixture.whenStable();
    const el = fixture.nativeElement as HTMLElement;

    const aviso = el.querySelector('.sw-update');
    expect(aviso?.textContent).toContain('Nova versão disponível.');
    expect(activateUpdate).not.toHaveBeenCalled();

    (aviso?.querySelector('.att') as HTMLButtonElement).click();
    await vi.waitFor(() => expect(activateUpdate).toHaveBeenCalled());
  });

  it('"Depois" fecha o aviso sem ativar a atualização', async () => {
    const activateUpdate = vi.fn().mockResolvedValue(true);

    await TestBed.configureTestingModule({
      imports: [App],
      providers: [
        provideRouter([]),
        {
          provide: SwUpdate,
          useValue: swStub({
            isEnabled: true,
            versionUpdates: of({ type: 'VERSION_READY' } as VersionEvent),
            activateUpdate,
          }),
        },
      ],
    }).compileComponents();

    const fixture = TestBed.createComponent(App);
    await fixture.whenStable();
    const el = fixture.nativeElement as HTMLElement;

    (el.querySelector('.sw-update .depois') as HTMLButtonElement).click();
    await fixture.whenStable();

    expect(el.querySelector('.sw-update')).toBeNull();
    expect(activateUpdate).not.toHaveBeenCalled();
  });
});
