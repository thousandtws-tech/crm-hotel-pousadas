import { ComponentFixture, TestBed } from '@angular/core/testing';
import { ClientesApi } from '@core/api/clientes.api';
import { ReservasApi } from '@core/api/reservas.api';
import { NotifyService } from '@core/services/notify.service';
import { of } from 'rxjs';
import { NovaReservaDialogComponent } from './nova-reserva-dialog.component';

describe('Cotação de diárias em Nova reserva', () => {
  const quarto = {
    id: 17, numero: 515, nome: 'Quarto de teste', capacidade: 3,
    valor: '235.00', valor_estadia: '705.01',
  };
  const disponibilidade = vi.fn(() => of({
    inicio: '2027-01-09', fim: '2027-01-12',
    disponivel: true, quantidade: 1, diarias: 3, acomodacoes: [quarto],
  }));
  let fixture: ComponentFixture<NovaReservaDialogComponent>;

  beforeEach(() => {
    vi.clearAllMocks();
    TestBed.configureTestingModule({
      imports: [NovaReservaDialogComponent],
      providers: [
        { provide: ClientesApi, useValue: {} },
        { provide: ReservasApi, useValue: { disponibilidade } },
        { provide: NotifyService, useValue: {} },
      ],
    });
    fixture = TestBed.createComponent(NovaReservaDialogComponent);
    fixture.componentRef.setInput('preseed', {
      idacomodacao: quarto.id, entrada: '2027-01-09', saida: '2027-01-12',
    });
    fixture.detectChanges();
  });

  it('recalcula a cotação com a ocupação informada e não multiplica uma média arredondada', () => {
    const page = fixture.nativeElement as HTMLElement;
    const c = fixture.componentInstance;
    expect(disponibilidade).toHaveBeenCalledWith('2027-01-09', '2027-01-12', undefined, 1);
    expect(c.acomodacaoSelecionada()?.id).toBe(quarto.id);
    expect(c.subtotalDiarias(quarto)).toBeCloseTo(705.01);
    expect(page.querySelector('.ac-val small')?.textContent).toContain('média por diária');

    const hospedes = page.querySelector<HTMLInputElement>('#res-hosp')!;
    hospedes.value = '2';
    hospedes.dispatchEvent(new Event('input'));
    fixture.detectChanges();
    expect(c.acomodacaoSelecionada()).toBeUndefined();
    expect(page.querySelector('.ac-val')).toBeNull();

    c.verificar();
    fixture.detectChanges();
    expect(disponibilidade).toHaveBeenLastCalledWith('2027-01-09', '2027-01-12', undefined, 2);
    expect(c.subtotalDiarias(quarto)).toBeCloseTo(705.01);
  });
});

