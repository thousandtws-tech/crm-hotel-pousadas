import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { FinInfinitepayComponent } from './infinitepay.component';

describe('Comprovantes InfinitePay', () => {
  function iniciar() {
    TestBed.configureTestingModule({
      providers: [provideRouter([]), provideHttpClient(), provideHttpClientTesting()],
    });
    const fixture = TestBed.createComponent(FinInfinitepayComponent);
    const http = TestBed.inject(HttpTestingController);
    function req() {
      fixture.detectChanges();
      return http.expectOne((r) => r.url.endsWith('/infinitepay/comprovantes'));
    }
    return {
      fixture,
      req,
      http,
      el: fixture.nativeElement as HTMLElement,
      c: fixture.componentInstance,
    };
  }
  it('consulta todas as páginas e usa os filtros aplicados', () => {
    const { fixture, req, http, el, c } = iniciar();
    const linha = {
      ordem: 'abc',
      reserva: 24,
      paga: '2026-12-20T14:00:00Z',
      metodo: 'pix',
      centavos: 38000,
      status: 'paga',
      recibo: 'https://checkout.infinitepay.io/r/abc',
    };
    req().flush({
      total: 501,
      pagos: 38000,
      estornados: 38000,
      itens: [
        linha,
        { ...linha, ordem: 'def', reserva: null, comanda: 8, status: 'estornada', recibo: null },
      ],
    });
    fixture.detectChanges();
    expect(el.querySelectorAll('tbody a').length).toBe(1);
    expect(el.querySelector('tbody a')?.getAttribute('href')).toBe(linha.recibo);
    expect(el.textContent).toContain('Link indisponível');
    expect(el.textContent).toContain('Comanda #8');
    c.pagina(21);
    const pagina = req();
    expect(pagina.request.params.get('pagina')).toBe('21');
    pagina.flush({ total: 501, itens: [], pagos: 0, estornados: 0 });
    c.filtro.busca = ' pedido ';
    c.filtro.metodo = 'pix';
    c.buscar();
    const f = req();
    expect(f.request.params.get('pagina')).toBe('1');
    expect(f.request.params.get('busca')).toBe('pedido');
    expect(f.request.params.get('metodo')).toBe('pix');
    f.flush({ total: 0, itens: [], pagos: 0, estornados: 0 });
    fixture.detectChanges();
    expect(el.textContent).toContain('Nenhum pagamento');
    http.verify();
  });
  it('permite repetir uma consulta e impede períodos invertidos', () => {
    const { fixture, req, http, el, c } = iniciar();
    req().flush({}, { status: 503, statusText: 'Offline' });
    fixture.detectChanges();
    expect(el.textContent).toContain('Tentar novamente');
    c.filtro.inicio = '2026-12-10';
    c.filtro.fim = '2026-12-01';
    c.buscar();
    fixture.detectChanges();
    http.expectNone(() => true);
    c.limpar();
    req().flush({ total: 0, itens: [], pagos: 0, estornados: 0 });
    http.verify();
  });
});
