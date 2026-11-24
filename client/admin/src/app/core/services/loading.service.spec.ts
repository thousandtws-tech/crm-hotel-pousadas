import { TestBed } from '@angular/core/testing';
import { LoadingService } from './loading.service';

describe('LoadingService', () => {
  let svc: LoadingService;

  beforeEach(() => {
    TestBed.configureTestingModule({});
    svc = TestBed.inject(LoadingService);
  });

  it('conta chamadas aninhadas — só fica inativo quando todas fecham', () => {
    svc.mostrar('A');
    svc.mostrar('B');
    expect(svc.ativo()).toBe(true);
    svc.ocultar();
    expect(svc.ativo()).toBe(true);
    svc.ocultar();
    expect(svc.ativo()).toBe(false);
  });

  it('ocultar nunca deixa o contador negativo', () => {
    svc.ocultar();
    expect(svc.ativo()).toBe(false);
    svc.mostrar();
    svc.ocultarTudo();
    svc.ocultar();
    expect(svc.ativo()).toBe(false);
  });

  it('durante() mostra, executa e sempre oculta — inclusive em erro', async () => {
    const rotulos: boolean[] = [];
    await svc.durante('Trabalhando…', async () => {
      rotulos.push(svc.ativo());
    });
    expect(rotulos).toEqual([true]);
    expect(svc.ativo()).toBe(false);

    await expect(
      svc.durante('Falhando…', () => Promise.reject(new Error('x'))),
    ).rejects.toThrow('x');
    expect(svc.ativo()).toBe(false);
  });
});
