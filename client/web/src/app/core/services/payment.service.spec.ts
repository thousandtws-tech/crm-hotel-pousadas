import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { environment } from '../../../environments/environment';
import { API_URL } from '../config/api-url';
import { PaymentService } from './payment.service';

const API = `${environment.apiUrl}/publico/pagamentos`;

describe('PaymentService', () => {
  let service: PaymentService;
  let mock: HttpTestingController;

  beforeEach(() => {
    TestBed.configureTestingModule({
      providers: [provideHttpClient(), provideHttpClientTesting()],
    });
    service = TestBed.inject(PaymentService);
    mock = TestBed.inject(HttpTestingController);
    mock.expectOne(`${API}/config`).flush({ pagamento_online: true });
  });

  afterEach(() => mock.verify());

  it('InfinitePay começa desligado e não envia o valor, a chave ou dados pessoais', async () => {
    expect(service.infinite()).toBeNull();
    service.carregarInfinite();
    mock.expectOne(environment.apiUrl + '/publico/infinitepay')
      .flush({ativo:true,pix:true,minutos:30});
    expect(service.infinite()?.ativo).toBe(true);
    const promise = service.pagarInfinite('token-local');
    const req = mock.expectOne(environment.apiUrl + '/publico/infinitepay/link');
    expect(req.request.body).toEqual({token:'token-local',recepcao:false});
    expect(req.request.headers.has('X-Api-Key')).toBe(false);
    req.flush({});
    await expect(promise).rejects.toThrow('Link indisponível');
  });

  it('uma falha da InfinitePay não habilita o checkout nem desliga a recepção', () => {
    const antes = service.recepcao();
    service.carregarInfinite();
    mock.expectOne(environment.apiUrl + '/publico/infinitepay').error(new ProgressEvent('error'));
    expect(service.infinite()).toBeNull();
    expect(service.recepcao()).toEqual(antes);
  });

  it('criarCheckout posta token e tipo — sem valor no corpo', async () => {
    const promise = service.criarCheckout('tok-1', 'sinal');
    const req = mock.expectOne(`${API}/checkout`);
    expect(req.request.method).toBe('POST');
    expect(req.request.body).toEqual({ token: 'tok-1', tipo: 'sinal' });
    expect(req.request.body.valor_centavos).toBeUndefined();
    const out = { checkout_url: 'https://pay/1', valor_centavos: 5000, expira_em: 'x', idpagamento: 1 };
    req.flush(out);
    expect(await promise).toEqual(out);
  });

  it('criarCheckout devolve null quando a API falha', async () => {
    const promise = service.criarCheckout('tok-1', 'integral');
    mock.expectOne(`${API}/checkout`).error(new ProgressEvent('error'));
    expect(await promise).toBeNull();
  });

  it('status consulta por token e devolve os estados do backend', async () => {
    const promise = service.status('tok-9');
    const req = mock.expectOne((r) => r.url === `${API}/status`);
    expect(req.request.params.get('token')).toBe('tok-9');
    req.flush({
      status_reserva: 'p',
      confirmada: false,
      pagamentos: [{ tipo: 'sinal', status: 'pendente', valor_centavos: 3000, metodo: null }],
    });
    const result = await promise;
    expect(result?.status_reserva).toBe('p');
    expect(result?.pagamentos[0].status).toBe('pendente');
  });

  it('status devolve null quando a consulta falha', async () => {
    const promise = service.status('tok-9');
    mock.expectOne((r) => r.url === `${API}/status`).error(new ProgressEvent('error'));
    expect(await promise).toBeNull();
  });
});
