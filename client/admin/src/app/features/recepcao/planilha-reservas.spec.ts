import { TestBed } from '@angular/core/testing';
import { of } from 'rxjs';
import { describe, expect, it, vi } from 'vitest';
import { ClientesApi } from '@core/api/clientes.api';
import { IntegracoesApi } from '@core/api/integracoes.api';
import { ReservasApi } from '@core/api/reservas.api';
import { AuthStore } from '@core/services/auth.store';
import { ImportarReservasComponent } from './importar-reservas.component';
import { identificar, ler } from './planilha-reservas';

const titulos = [
  'Data de check-out',
  'UH',
  'Cliente',
  'Chegada',
  'Pax',
  'Valor total',
  'Diária',
  'Situação',
];
const linha = [
  '25/12/2027',
  '01',
  'Ana Teste',
  '2027-12-23',
  '2',
  '500',
  'R$ 250,00',
  'Confirmada',
];
const tabela = [['Reservas de dezembro'], titulos, linha, linha];
describe('Importação de reservas', () => {
  it('reconhece CPF em documento e evita confundir passaporte', () => {
    const cab = ['Documento', 'Nome do titular', 'Nº da suíte', 'Qtde hóspedes'];
    expect(identificar([cab, ['123.456.789-00']]).mapa).toEqual({
      cpf: 0,
      nome: 1,
      quarto: 2,
      pax: 3,
    });
    expect(identificar([cab, ['AB123456']]).mapa.cpf).toBeUndefined();
  });
  it('reconhece o cabeçalho e distingue a diária do total', () => {
    const { indice, mapa } = identificar(tabela);
    expect(indice).toBe(1);
    expect(ler(linha, mapa)).toMatchObject({
      entrada: '2027-12-23',
      saida: '2027-12-25',
      diaria: '250.00',
      pacote: '500.00',
      pax: 2,
    });
  });
  it('preserva o total de sete noites e alerta sobre preços incompatíveis', () => {
    const { mapa } = identificar(tabela);
    const pacote = [...linha];
    pacote[0] = '30/12/2027';
    pacote[5] = '3.700,00';
    pacote[6] = '528,57';
    expect(ler(pacote, mapa).pacote).toBe('3700.00');
    pacote[6] = '700';
    expect(() => ler(pacote, mapa)).toThrow(/incompatíveis/);
  });
  it('não escolhe entre duas colunas equivalentes', () => {
    expect(identificar([[...titulos, 'Quarto']]).mapa.quarto).toBeUndefined();
  });
  it('recusa datas impossíveis e reservas canceladas', () => {
    const { mapa } = identificar(tabela);
    expect(() => ler(['31/02/2028', ...linha.slice(1)], mapa)).toThrow();
    expect(() => ler([...linha.slice(0, -1), 'Cancelada'], mapa)).toThrow();
  });
  it('lê a aba, bloqueia sobreposição e salva uma única vez após a confirmação', async () => {
    const criarReserva = vi.fn(() => of({ id: 42 }));
    const googleValores = vi.fn(() => of({ values: tabela }));
    TestBed.configureTestingModule({
      providers: [
        { provide: AuthStore, useValue: { isAdmin: () => true } },
        { provide: IntegracoesApi, useValue: { googleValores } },
        {
          provide: ClientesApi,
          useValue: {
            listarClientes: () => of({ items: [{ id: 3, nome: 'Ana Teste' }], total: 1 }),
          },
        },
        {
          provide: ReservasApi,
          useValue: {
            criarReserva,
            disponibilidade: () => of({ acomodacoes: [{ id: 7, numero: 1, nome: 'Sol' }] }),
          },
        },
      ],
    });
    const fixture = TestBed.createComponent(ImportarReservasComponent);
    const c = fixture.componentInstance;
    await c.analisar('', 'https://docs.google.com/spreadsheets/d/123456789012345/edit', 'Dezembro');
    fixture.detectChanges();
    expect(googleValores).toHaveBeenCalledWith('123456789012345', "'Dezembro'!A:AZ");
    await c.revisar();
    expect(c.selecionadas()).toHaveLength(1);
    expect(c.linhas()[1].estado).toContain('sobrepostas');
    expect(criarReserva).not.toHaveBeenCalled();
    await c.confirmar();
    await c.confirmar();
    expect(criarReserva).toHaveBeenCalledTimes(1);
    expect(criarReserva).toHaveBeenCalledWith(
      expect.objectContaining({ idcliente: 3, idacomodacao: 7 }),
    );
  });
});
