import { HttpErrorResponse } from '@angular/common/http';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { ClientesApi } from '@core/api/clientes.api';
import { ReservasApi } from '@core/api/reservas.api';
import { NotifyService } from '@core/services/notify.service';
import type { Cliente } from '@core/models/clientes.models';
import { Subject, throwError } from 'rxjs';
import { NovaReservaDialogComponent } from './nova-reserva-dialog.component';

describe('Busca de hóspedes em Nova Reserva', () => {
  let fixture: ComponentFixture<NovaReservaDialogComponent>;
  let el: HTMLElement;
  const chamadas = new Map<string, Subject<{ items: Cliente[] }>>();
  const api = {
    listarClientes: vi.fn((busca: string) => {
      const res = new Subject<{ items: Cliente[] }>();
      chamadas.set(busca, res);
      return res;
    }),
    criarCliente: vi.fn(() => throwError(() => new HttpErrorResponse({
      status: 409,
      error: { erro: { codigo: 'CPF_JA_CADASTRADO', mensagem: 'CPF já cadastrado.' } },
    }))),
  };
  const hospede = (id: number, nome: string) => ({ id, nome, cpf: '11100000001' }) as Cliente;

  beforeEach(() => {
    vi.useFakeTimers();
    vi.clearAllMocks();
    chamadas.clear();
    TestBed.configureTestingModule({
      imports: [NovaReservaDialogComponent],
      providers: [
        { provide: ClientesApi, useValue: api },
        { provide: ReservasApi, useValue: {} },
        { provide: NotifyService, useValue: {} },
      ],
    });
    fixture = TestBed.createComponent(NovaReservaDialogComponent);
    el = fixture.nativeElement;
    fixture.detectChanges();
  });
  afterEach(() => { vi.useRealTimers(); });

  function digitar(busca: string) {
    const campo = el.querySelector<HTMLInputElement>('#res-cli')!;
    campo.value = busca;
    campo.dispatchEvent(new Event('input'));
    fixture.detectChanges();
  }

  function aguardar(busca: string) {
    vi.advanceTimersByTime(300);
    return chamadas.get(busca)!;
  }

  it('mantém a busca atual e não mostra vazio durante digitação ou carregamento', () => {
    digitar('Simulação');
    expect(el.textContent).toContain('Buscando hóspedes');
    expect(el.textContent).not.toContain('Nenhum cliente encontrado');
    const velha = aguardar('Simulação');

    digitar('  João  Simulação ');
    velha.next({ items: [] });
    fixture.detectChanges();
    expect(el.textContent).not.toContain('Nenhum cliente encontrado');
    expect(api.listarClientes).toHaveBeenCalledTimes(1);

    const atual = aguardar('João Simulação');
    atual.next({ items: [hospede(1, 'João Simulação'), hospede(2, 'Joao Simulacao')] });
    velha.next({ items: [] });
    fixture.detectChanges();
    expect(el.querySelectorAll('[role=option]')).toHaveLength(2);
    expect(el.textContent).toContain('João Simulação');
    expect(el.textContent).toContain('Joao Simulacao');
  });

  it('não volta a mostrar resultado antigo depois de uma busca vazia', () => {
    digitar('Teste');
    const velha = aguardar('Teste');
    digitar('Não existe');
    aguardar('Não existe').next({ items: [] });
    velha.next({ items: [hospede(1, 'Teste Hospedagem')] });
    fixture.detectChanges();
    expect(el.textContent).toContain('Nenhum cliente encontrado');
    expect(el.querySelectorAll('[role=option]')).toHaveLength(0);
  });

  it('mantém o cadastro rápido aberto e marca apenas o CPF quando ele já está em uso', () => {
    el.querySelector<HTMLButtonElement>('.cli-add')!.click();
    fixture.detectChanges();
    const preencher = (id: string, valor: string, evento = 'input') => {
      const campo = el.querySelector<HTMLInputElement>(id)!;
      campo.value = valor;
      campo.dispatchEvent(new Event(evento));
    };
    preencher('#nc-nome', 'Pessoa de QA');
    preencher('#nc-cpf', '529.982.247-25');
    preencher('#nc-nasc', '1990-01-01', 'change');
    const cadastrar = el.querySelector<HTMLButtonElement>('.cli-novo-ft .btn-criar')!;
    cadastrar.click();
    fixture.detectChanges();
    expect(api.criarCliente).toHaveBeenCalledWith(expect.objectContaining({ cpf: '52998224725' }));
    const cpf = el.querySelector<HTMLInputElement>('#nc-cpf')!;
    expect(cpf.getAttribute('aria-invalid')).toBe('true');
    expect(document.activeElement).toBe(cpf);
    expect(el.querySelector('#nc-cpf-erro')?.textContent).toContain('CPF já cadastrado');
    expect(el.querySelector<HTMLInputElement>('#nc-nome')!.value).toBe('Pessoa de QA');
    expect(cadastrar.disabled).toBe(true);
    preencher('#nc-cpf', '000.111.222-33');
    fixture.detectChanges();
    expect(el.querySelector('#nc-cpf-erro')).toBeNull();
    expect(cadastrar.disabled).toBe(false);
  });

  it('diferencia falha de vazio e permite repetir o mesmo termo', () => {
    digitar('Teste Hospedagem');
    aguardar('Teste Hospedagem').error(new Error('offline'));
    fixture.detectChanges();
    expect(el.textContent).toContain('Não foi possível buscar hóspedes');
    expect(el.textContent).not.toContain('Nenhum cliente encontrado');
    el.querySelector<HTMLButtonElement>('.cli-vazio .cli-link')!.click();
    fixture.detectChanges();
    expect(el.textContent).toContain('Buscando hóspedes');
    aguardar('Teste Hospedagem').next({ items: [hospede(42, 'Teste Hospedagem')] });
    fixture.detectChanges();
    expect(el.querySelector('[role=option]')?.textContent).toContain('Teste Hospedagem');
  });
});
