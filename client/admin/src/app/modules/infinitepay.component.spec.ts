import { provideRouter } from '@angular/router';
import { IntegracaoInfinitepayComponent } from '../features/integracoes/integracao-infinitepay.component';
import { provideHttpClient } from '@angular/common/http';
import { provideHttpClientTesting, HttpTestingController } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { AuthStore } from '@core/services/auth.store';
import { InfinitepayComponent } from './infinitepay.component';

describe('InfinitePay com HTTP simulado', () => {
  let http: HttpTestingController;
  let nivel: number;
  const request = (path: string) => http.expectOne((r) => r.url.endsWith('/' + path));
  const config = {
    ativo: false,
    handle: 'teste',
    parcelas: 1,
    pix: true,
    unico: true,
    horas: 24,
    minutos: 30,
    conciliar: 5,
  };
  function iniciar(painel = false) {
    const fixture = TestBed.createComponent(InfinitepayComponent);
    fixture.componentRef.setInput('painel', painel);
    fixture.componentRef.setInput('reserva', 7);
    fixture.detectChanges();
    return fixture;
  }
  beforeEach(() => {
    nivel = 1;
    TestBed.configureTestingModule({
      providers: [
        provideRouter([]),
        provideHttpClient(),
        provideHttpClientTesting(),
        {
          provide: AuthStore,
          useValue: {
            isAdmin: () => nivel === 1,
            canFinanceiro: () => nivel === 1,
            user: () => (nivel ? { nivel } : null),
          },
        },
      ],
    });
    http = TestBed.inject(HttpTestingController);
  });
  afterEach(() => http.verify());

  it('não consulta cobranças sem acesso e falha fechado', () => {
    nivel = 0;
    const c = iniciar().componentInstance;
    expect(c.permitido()).toBe(false);
    for (nivel of [2, 3, 4]) expect(c.permitido()).toBe(nivel !== 4);
    nivel = 2;
    c.ngOnInit();
    request('publico/infinitepay').flush({}, { status: 503, statusText: 'offline' });
    expect(c.ativo()).toBe(false);
  });

  it('separa validação, consulta e gravação sem criar links', async () => {
    const f = TestBed.createComponent(IntegracaoInfinitepayComponent);
    const c = f.componentInstance;
    request('infinitepay/config').flush({ config, chave: false, cofre: true });
    f.detectChanges();
    request('infinitepay').flush({ cobrancas: [], alertas: [] });
    expect(f.nativeElement.querySelector('h1').textContent).toContain('InfinitePay');
    expect(c.config()).toEqual(config);
    for (const ok of [true, false]) {
      const validar = c.salvar(config, true);
      request('infinitepay/testar').flush({ ok });
      await validar;
      expect(c.aviso()).toContain(ok ? 'Nenhuma cobrança' : 'Revise');
    }
    const campo = f.nativeElement.querySelector('input[name="api_key"]');
    expect(campo.type).toBe('password');
    campo.value = 'inchk_fixture';
    campo.dispatchEvent(new Event('input'));
    const teste = c.salvar(config, true);
    request('infinitepay/testar').flush({ ok: true });
    await teste;
    expect(c.apiKey).toBe('inchk_fixture');
    const salvar = c.salvar(config, false);
    const req = request('infinitepay/config');
    expect(req.request.method).toBe('PUT');
    expect(req.request.body).not.toHaveProperty('chave');
    expect(req.request.body.api_key).toBe('inchk_fixture');
    req.flush({});
    await salvar;
    expect(c.apiKey).toBe('');
    expect(c.chave()).toBe(true);
    expect(c.ativo()).toBe(false);
    const falha = c.salvar(config, false);
    const semChave = request('infinitepay/config');
    expect(semChave.request.body).not.toHaveProperty('api_key');
    semChave.flush({}, { status: 403, statusText: 'Negado' });
    await falha;
    expect(c.aviso()).toContain('Não foi possível');
  });

  it('mostra cobranças, alerta e estorno manual sem contatar um provedor', async () => {
    const f = iniciar(true);
    const c = f.componentInstance;
    request('publico/infinitepay').flush({ ativo: true });
    const target = document.createElement('details');
    target.open = true;
    c.abrir({ target } as unknown as Event);
    http.expectNone((r) => r.url.endsWith('/infinitepay/config'));
    const agora = '2026-12-01T09:00:00Z';
    const paga = {
      ordem: 'teste-1',
      descricao: 'Hospedagem',
      reserva: 7,
      comanda: null,
      status: 'paga',
      url: null,
      recibo: 'https://example.invalid/recibo',
      metodo: 'pix',
      parcelas: 1,
      centavos: 70000,
      criada: agora,
      vence: agora,
      paga: agora,
      estorno: null,
      estornada: null,
    };
    const lista = {
      cobrancas: [
        paga,
        {
          ...paga,
          ordem: 'teste-2',
          paga: null,
          recibo: null,
          status: 'aguardando',
          vence: new Date(Date.now() + 600000).toISOString(),
          url: 'https://example.invalid/link',
        },
      ],
      alertas: [{ ordem: 'teste-2', motivo: 'Conferir pagamento', data: agora }],
    };
    request('infinitepay').flush(lista);
    f.detectChanges();
    expect(f.nativeElement.textContent).toContain('Conferir pagamento');
    expect(f.nativeElement.textContent).toContain('Hospedagem');
    expect(f.nativeElement.textContent).toContain('700');
    expect(f.nativeElement.querySelector('a[href*="wa.me"]').href).toContain(
      encodeURIComponent('https://example.invalid/link'),
    );
    c.filtro.set('pagas');
    expect(c.filtradas().map((x) => x.ordem)).toEqual(['teste-1']);
    c.filtro.set('pendentes');
    expect(c.filtradas().map((x) => x.ordem)).toEqual(['teste-2']);
    const prompt = vi
      .spyOn(window, 'prompt')
      .mockReturnValueOnce(null)
      .mockReturnValue('protocolo-teste');
    try {
      await c.estorno(paga);
      http.expectNone(() => true);
      const registrar = c.estorno(paga);
      const req = request('infinitepay/estorno');
      expect(req.request.body).toEqual({ ordem: paga.ordem, protocolo: 'protocolo-teste' });
      req.flush({});
      await registrar;
      request('infinitepay').flush({ cobrancas: [], alertas: [] });
      const repetir = c.estorno(paga);
      request('infinitepay/estorno').flush({}, { status: 409, statusText: 'Duplicado' });
      await repetir;
      expect(c.aviso()).toContain('Não foi possível');
    } finally {
      prompt.mockRestore();
    }
  });

  it('atualiza as cobranças enquanto o painel está visível e para ao fechar', () => {
    vi.useFakeTimers();
    const visible = vi.spyOn(document, 'hidden', 'get').mockReturnValue(false);
    try {
      const f = iniciar(true);
      request('publico/infinitepay').flush({ ativo: true });
      const target = document.createElement('details');
      target.open = true;
      f.componentInstance.abrir({ target } as unknown as Event);
      request('infinitepay').flush({ cobrancas: [], alertas: [] });
      f.detectChanges();
      vi.advanceTimersByTime(30000);
      request('infinitepay').flush({ cobrancas: [], alertas: [] });
      visible.mockReturnValue(true);
      vi.advanceTimersByTime(30000);
      http.expectNone(() => true);
      visible.mockReturnValue(false);
      target.open = false;
      f.componentInstance.abrir({ target } as unknown as Event);
      f.detectChanges();
      vi.advanceTimersByTime(30000);
      http.expectNone(() => true);
    } finally {
      visible.mockRestore();
      vi.useRealTimers();
    }
  });

  it('operador consulta a lista sem receber configuração e trata erro', async () => {
    nivel = 3;
    const f = iniciar(true);
    const c = f.componentInstance;
    request('publico/infinitepay').flush({ ativo: true });
    const target = document.createElement('details');
    target.open = true;
    c.abrir({ target } as unknown as Event);
    request('infinitepay').flush({}, { status: 503, statusText: 'Offline' });
    expect(c.aviso()).toContain('consultar');
    http.expectNone((r) => r.url.endsWith('/infinitepay/config'));
    const gerar = c.gerar('comanda', 16);
    const req = request('infinitepay/link');
    expect(req.request.body).toEqual({ comanda: 16 });
    req.flush({ url: 'https://example.invalid/teste' });
    await gerar;
    request('infinitepay').flush({ cobrancas: [], alertas: [] });
    f.detectChanges();
    expect(f.nativeElement.textContent).toContain('Copiar link');
  });

  it('descarta link de outra reserva e evita requisições duplicadas', async () => {
    const f = iniciar();
    const c = f.componentInstance;
    request('publico/infinitepay').flush({ ativo: true });
    await c.gerar('reserva');
    const gerar = c.gerar('reserva', 7);
    await c.gerar('reserva', 7);
    const req = request('infinitepay/link');
    expect(req.request.body).toEqual({ reserva: 7 });
    f.componentRef.setInput('reserva', 8);
    f.detectChanges();
    req.flush({ url: 'https://example.invalid/7' });
    await gerar;
    expect(c.link()).toBe('');
    expect(c.ocupado()).toBe(false);
    const atual = c.gerar('reserva', 8);
    request('infinitepay/link').flush({ url: 'https://example.invalid/8' });
    await atual;
    expect(c.link()).toBe('https://example.invalid/8');
    const falha = c.gerar('reserva', 8);
    request('infinitepay/link').flush({}, { status: 409, statusText: 'Conflito' });
    await falha;
    expect(c.link()).toBe('');
    expect(c.aviso()).toContain('saldo');
    expect(c.ocupado()).toBe(false);
  });
});
