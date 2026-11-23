import { TestBed } from '@angular/core/testing';
import { TourService } from './tour.service';

const instancia = {
  drive: vi.fn(),
  moveNext: vi.fn(),
  movePrevious: vi.fn(),
  destroy: vi.fn(),
};
const fabricaDriver = vi.fn((_cfg?: Record<string, unknown>) => instancia);

vi.mock('driver.js', () => ({
  driver: (cfg: Record<string, unknown>) => fabricaDriver(cfg),
}));

describe('TourService', () => {
  let svc: TourService;

  beforeEach(() => {
    TestBed.configureTestingModule({});
    svc = TestBed.inject(TourService);
    fabricaDriver.mockClear();
    instancia.drive.mockClear();
    instancia.moveNext.mockClear();
    instancia.movePrevious.mockClear();
    instancia.destroy.mockClear();
  });

  it('cria o driver sob demanda, traduz os botões e inicia o tour', async () => {
    document.body.insertAdjacentHTML('beforeend', '<div class="x"></div>');
    const passos = [{ element: '.x', popover: { title: 'T' } }];
    svc.iniciar(passos);
    await vi.waitFor(() => expect(fabricaDriver).toHaveBeenCalled());

    const cfg = fabricaDriver.mock.calls[0]?.[0] ?? {};
    expect(cfg['nextBtnText']).toBe('Próximo →');
    expect(cfg['doneBtnText']).toBe('Concluir ✓');
    expect(cfg['steps']).toBe(passos);
    expect(instancia.drive).toHaveBeenCalled();
    expect(svc.ativo()).toBe(true);
    document.querySelector('.x')?.remove();
  });

  it('remove passos cujo elemento não está no DOM e segue o tour', async () => {
    const passos = [
      { popover: { title: 'intro' } },
      { element: '.nao-existe', popover: { title: 'X' } },
    ];
    svc.iniciar(passos);
    await vi.waitFor(() => expect(fabricaDriver).toHaveBeenCalled());

    const cfg = fabricaDriver.mock.calls[0]?.[0] ?? {};
    expect(cfg['steps']).toEqual([{ popover: { title: 'intro' } }]);
    expect(instancia.drive).toHaveBeenCalled();
  });

  it('reaproveita o import da lib e destrói instância anterior', async () => {
    svc.iniciar([]);
    svc.iniciar([]);
    await vi.waitFor(() => expect(fabricaDriver).toHaveBeenCalledTimes(2));
    expect(instancia.destroy).toHaveBeenCalled();
  });

  it('avancar/voltar/encerrar delegam ao driver e ativo() reflete o estado', async () => {
    expect(svc.ativo()).toBe(false);
    svc.iniciar([]);
    await vi.waitFor(() => expect(svc.ativo()).toBe(true));

    svc.avancar();
    svc.voltar();
    expect(instancia.moveNext).toHaveBeenCalled();
    expect(instancia.movePrevious).toHaveBeenCalled();

    svc.encerrar();
    expect(instancia.destroy).toHaveBeenCalled();
  });

  it('onDestroyed zera a instância e chama o callback do consumidor', async () => {
    const aoDestruir = vi.fn();
    svc.iniciar([], aoDestruir);
    await vi.waitFor(() => expect(fabricaDriver).toHaveBeenCalled());

    const cfg = fabricaDriver.mock.calls.at(-1)?.[0] as {
      onDestroyed: () => void;
    };
    cfg.onDestroyed();
    expect(svc.ativo()).toBe(false);
    expect(aoDestruir).toHaveBeenCalled();
  });
});
