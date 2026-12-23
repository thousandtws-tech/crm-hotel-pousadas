import { TestBed } from '@angular/core/testing';
import { By } from '@angular/platform-browser';
import { Router } from '@angular/router';
import { MatTooltip } from '@angular/material/tooltip';
import { NEVER, of } from 'rxjs';
import { AcomodacoesApi } from '@core/api/acomodacoes.api';
import { ReservasApi } from '@core/api/reservas.api';
import type { ReservaResumo } from '@core/models/reservas.models';
import { CheckoutsConfirmadosService } from '@core/services/checkouts-confirmados.service';
import { ConfirmService } from '@core/services/confirm.service';
import { NotifyService } from '@core/services/notify.service';
import { RealtimeService } from '@core/services/realtime.service';
import { AvatarNomeCell } from '@shared/data-grid/grid-cells';
import { reservaColunas } from '@shared/data-grid/reserva-colunas';
import { TapeChartComponent } from './tape-chart.component';

const reservas = [
  { id: 1, idcliente: 101, cliente_nome: 'QA 01', idacomodacao: 5, acomodacao_nome: 'Suíte',
    acomodacao_numero: 99, entradaprevista: '2026-12-09', saidaprevista: '2026-12-11' },
  { id: 2, idcliente: 102, cliente_nome: 'Ana McKay', idacomodacao: 6, acomodacao_nome: 'Suíte',
    acomodacao_numero: 100, entradaprevista: '2026-12-09', saidaprevista: '2026-12-11' },
].map((r) => ({ ...r, status: 'p', quantidade_hospedes: 1, cliente_tem_foto: false,
  valor_estadia: '700.00', valordiaria: '350.00', acomodacao_cor: '#246d80',
  idquarto: null, quarto_numero: null, fnrh_preenchida_em: null })) as ReservaResumo[];

describe('Grafia cadastrada do hóspede na Recepção', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date(2026, 11, 9, 12));
    TestBed.configureTestingModule({
      imports: [TapeChartComponent, AvatarNomeCell],
      providers: [
        { provide: AcomodacoesApi, useValue: { listarAcomodacoes: () => of({
          items: reservas.map((r) => ({ id: r.idacomodacao, numero: r.acomodacao_numero,
            nome: r.acomodacao_nome, capacidade: 2, valor: 350, ativo: true })),
        }) } },
        { provide: ReservasApi, useValue: {
          eventosReserva: () => of(reservas), bloqueios: () => of([]), precosGrade: () => of([]),
        } },
        { provide: CheckoutsConfirmadosService, useValue: { ids: () => new Set(), confirmado$: NEVER } },
        { provide: RealtimeService, useValue: { mudanca: () => 0 } },
        { provide: ConfirmService, useValue: {} },
        { provide: NotifyService, useValue: {} },
        { provide: Router, useValue: {} },
      ],
    });
  });
  afterEach(() => vi.useRealTimers());

  it('agrupa por estadia sem liberar linhas ocupadas e mantém o nome ao filtrar', () => {
    const api = TestBed.inject(ReservasApi);
    const quartos = reservas.map(r => ({...r, idcliente: 101, cliente_nome: 'QA 01'}));
    vi.spyOn(api, 'eventosReserva').mockReturnValue(of(quartos));
    const fixture = TestBed.createComponent(TapeChartComponent);
    fixture.detectChanges();
    const host = fixture.nativeElement as HTMLElement;
    const barras = [...host.querySelectorAll<HTMLButtonElement>('.tape-bar')];
    expect(barras).toHaveLength(2);
    expect(barras.filter(b => b.textContent?.includes('QA 01'))).toHaveLength(1);
    expect(barras.every(b => b.getAttribute('aria-label')?.includes('2 quartos'))).toBe(true);
    barras[1].click();
    fixture.detectChanges();
    expect(host.querySelectorAll('.mesma-estadia')).toHaveLength(2);
    expect(host.querySelector('.tc-drawer .titular')?.textContent).toContain('2 quartos');
    fixture.componentInstance.fecharSel();
    fixture.componentInstance.busca.set('100');
    fixture.detectChanges();
    expect(host.querySelectorAll('.tape-bar')).toHaveLength(1);
    expect(host.querySelector('.tape-bar-name')?.textContent).toContain('QA 01');
    fixture.componentInstance.busca.set('');
    const agenda = [...host.querySelectorAll<HTMLButtonElement>('.tc-zoom-btn')]
      .find(b => b.textContent?.trim() === 'Agenda')!;
    agenda.click();
    fixture.detectChanges();
    expect(host.querySelectorAll('.agenda .titular')).toHaveLength(1);
    expect(host.querySelector('.agenda .titular')?.textContent).toContain('2 quartos');
  });

  it('mantém caixa no mapa, tooltip, nome acessível, painel e agenda', () => {
    const fixture = TestBed.createComponent(TapeChartComponent);
    fixture.detectChanges();
    const host = fixture.nativeElement as HTMLElement;
    const barras = [...host.querySelectorAll<HTMLButtonElement>('.tape-bar')];
    expect(barras.map((b) => b.querySelector('.tape-bar-name')?.textContent?.trim()))
      .toEqual(['QA 01', 'Ana McKay']);
    const tooltips = fixture.debugElement.queryAll(By.directive(MatTooltip))
      .filter((node) => node.nativeElement.classList.contains('tape-bar'));
    expect(tooltips.map((node) => node.injector.get(MatTooltip).message))
      .toEqual(['QA 01', 'Ana McKay']);
    for (const [i, r] of reservas.entries()) {
      expect(barras[i].getAttribute('aria-label')).toContain(' · ' + r.cliente_nome + ' · ');
      barras[i].click();
      fixture.detectChanges();
      const painel = host.querySelector('.tc-drawer');
      expect(painel?.querySelector('h4')?.textContent?.trim()).toBe(r.cliente_nome);
      expect(painel?.getAttribute('aria-label')).toBe('Reserva ' + r.id + ' · ' + r.cliente_nome);
      (painel?.querySelector('.dr-x') as HTMLButtonElement).click();
      fixture.detectChanges();
    }
    const agenda = [...host.querySelectorAll<HTMLButtonElement>('.tc-zoom-btn')]
      .find((b) => b.textContent?.trim() === 'Agenda')!;
    agenda.click();
    fixture.detectChanges();
    expect([...host.querySelectorAll('.ag-nome')].map((el) => el.textContent?.trim()))
      .toEqual(['QA 01', 'Ana McKay']);
  });

  it('mantém a grafia original no renderizador usado em Recepção > Reservas', () => {
    const definicao = reservaColunas({
      iniciais: () => 'Q', noites: () => 2, emCurso: () => false, chegaHoje: () => true,
      st: () => ({ rotulo: 'Pendente', bg: '', fg: '' }), abrir: () => {}, acoes: () => [],
    }).find((col) => col.field === 'cliente_nome')!;
    for (const r of reservas) {
      const fixture = TestBed.createComponent(AvatarNomeCell);
      fixture.componentInstance.agInit({ data: r, ...definicao.cellRendererParams });
      fixture.detectChanges();
      const botao = fixture.nativeElement.querySelector('.dg-abrir') as HTMLButtonElement;
      expect(botao.textContent?.trim()).toBe(r.cliente_nome);
      expect(botao.getAttribute('title')).toBe(r.cliente_nome);
      expect(botao.getAttribute('aria-label')).toBe('Abrir reserva de ' + r.cliente_nome);
    }
  });
});
