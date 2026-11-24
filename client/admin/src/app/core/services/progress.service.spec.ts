import { TestBed } from '@angular/core/testing';
import {
  NavigationCancel,
  NavigationEnd,
  NavigationStart,
  Router,
} from '@angular/router';
import { Subject } from 'rxjs';
import { ProgressService } from './progress.service';

describe('ProgressService', () => {
  let svc: ProgressService;
  let eventos: Subject<unknown>;

  beforeEach(() => {
    vi.useFakeTimers();
    eventos = new Subject<unknown>();
    TestBed.configureTestingModule({
      providers: [{ provide: Router, useValue: { events: eventos } }],
    });
    svc = TestBed.inject(ProgressService);
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it('navegação liga a barra determinada e conclui em 100%', () => {
    eventos.next(new NavigationStart(1, '/reservas'));
    expect(svc.ativa()).toBe(true);
    expect(svc.indeterminada()).toBe(false);

    vi.advanceTimersByTime(600);
    expect(svc.valor()).toBeGreaterThan(8);
    expect(svc.valor()).toBeLessThan(90);

    eventos.next(new NavigationEnd(1, '/reservas', '/reservas'));
    expect(svc.valor()).toBe(100);
    vi.advanceTimersByTime(400);
    expect(svc.valor()).toBe(0);
    expect(svc.ativa()).toBe(false);
  });

  it('cancel de navegação também encerra a barra', () => {
    eventos.next(new NavigationStart(1, '/x'));
    eventos.next(new NavigationCancel(1, '/x', 'guard'));
    expect(svc.finalizando()).toBe(true);
    vi.advanceTimersByTime(400);
    expect(svc.ativa()).toBe(false);
  });

  it('HTTP em voo sem navegação vira barra indeterminada', () => {
    svc.httpIniciou();
    vi.advanceTimersByTime(200);
    expect(svc.ativa()).toBe(true);
    expect(svc.indeterminada()).toBe(true);
    svc.httpTerminou();
    expect(svc.ativa()).toBe(false);
  });

  it('request rápida não acende a barra (atraso anti-flash)', () => {
    svc.httpIniciou();
    vi.advanceTimersByTime(60);
    svc.httpTerminou();
    vi.advanceTimersByTime(200);
    expect(svc.ativa()).toBe(false);
  });

  it('várias requests em paralelo só apagam quando a última termina', () => {
    svc.httpIniciou();
    svc.httpIniciou();
    vi.advanceTimersByTime(200);
    svc.httpTerminou();
    expect(svc.ativa()).toBe(true);
    svc.httpTerminou();
    expect(svc.ativa()).toBe(false);
  });
});
