import { TestBed } from '@angular/core/testing';
import { AuthStore } from '@core/services/auth.store';
import { of } from 'rxjs';
import { routes } from '../../app.routes';
import { PreloadService } from './preload.service';

describe('PreloadService', () => {
  let autenticado: boolean;
  let contador: boolean;

  beforeEach(() => {
    autenticado = false;
    contador = false;
    TestBed.configureTestingModule({
      providers: [{
        provide: AuthStore,
        useValue: { autenticado: () => autenticado, isContador: () => contador },
      }],
    });
    vi.useFakeTimers();
  });

  afterEach(() => vi.useRealTimers());

  it('não baixa módulos no login, no perfil contábil ou em rota não prioritária', () => {
    const service = TestBed.inject(PreloadService);
    const load = vi.fn(() => of(true));
    service.preload({ data: { preload: true } }, load).subscribe();
    autenticado = true;
    contador = true;
    service.preload({ data: { preload: true } }, load).subscribe();
    contador = false;
    service.preload({ path: 'sob-demanda' }, load).subscribe();
    vi.advanceTimersByTime(3_000);
    expect(load).not.toHaveBeenCalled();
  });

  it('espera três segundos e só baixa para uma sessão ativa', () => {
    const service = TestBed.inject(PreloadService);
    const load = vi.fn(() => of(true));
    autenticado = true;
    service.preload({ data: { preload: true } }, load).subscribe();
    vi.advanceTimersByTime(2_999);
    expect(load).not.toHaveBeenCalled();
    vi.advanceTimersByTime(1);
    expect(load).toHaveBeenCalledTimes(1);
    service.preload({ data: { preload: true } }, load).subscribe();
    autenticado = false;
    vi.advanceTimersByTime(3_000);
    expect(load).toHaveBeenCalledTimes(1);
  });
});

it('antecipa somente Recepção, Reservas e Clientes e mantém as demais rotas sob demanda', () => {
  const children = routes.find((route) => route.path === '')?.children ?? [];
  expect(children.filter((route) => route.data?.['preload'] === true).map((route) => route.path))
    .toEqual(['recepcao', 'reservas', 'clientes']);
});
