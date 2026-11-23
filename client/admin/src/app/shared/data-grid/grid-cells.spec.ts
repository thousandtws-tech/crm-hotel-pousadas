import { TestBed, ComponentFixture } from '@angular/core/testing';
import {
  AcoesCell,
  AvatarNomeCell,
  DataAlertaCell,
  DotTextoCell,
  fmtDataGrid,
  fmtDataHoraGrid,
  ScoreCell,
  SelectCell,
  StatusChipCell,
  TagOuTextoCell,
  TextoSubCell,
  ValorSinalCell,
} from './grid-cells';

interface Linha {
  nome: string;
  ativo?: boolean;
  data?: string | null;
  valor?: number;
  score?: number | string | null;
}

const linha: Linha = { nome: 'Fulano', ativo: true };

function monta<C>(tipo: new () => C): ComponentFixture<C> {
  const fixture = TestBed.createComponent(tipo as never) as ComponentFixture<C>;
  return fixture;
}

describe('fmtDataGrid / fmtDataHoraGrid', () => {
  it('formata data ISO curta como dd/MM/yyyy sem fuso', () => {
    expect(fmtDataGrid('2026-11-23')).toBe('23/11/2026');
  });

  it('devolve — para vazio e o valor cru quando inválido', () => {
    expect(fmtDataGrid(null)).toBe('—');
    expect(fmtDataGrid('')).toBe('—');
    expect(fmtDataGrid('nao-e-data')).toBe('nao-e-data');
  });

  it('formata data+hora com e sem ano', () => {
    expect(fmtDataHoraGrid('2026-11-23T14:05:00')).toBe('23/11 14:05');
    expect(fmtDataHoraGrid('2026-11-23T14:05:00', true)).toBe('23/11/26 14:05');
    expect(fmtDataHoraGrid(null)).toBe('—');
    expect(fmtDataHoraGrid('lixo')).toBe('lixo');
  });
});

describe('AcoesCell', () => {
  it('renderiza um botão por ação e dispara o onClick com a linha', () => {
    const fixture = monta(AcoesCell<Linha>);
    const clicado = vi.fn();
    fixture.componentInstance.agInit({
      data: linha,
      acoes: () => [
        { icone: 'edit', titulo: 'Editar', onClick: clicado },
        { icone: 'delete', titulo: 'Excluir', onClick: clicado, classe: 'perigo' },
      ],
    } as never);
    fixture.detectChanges();

    const el = fixture.nativeElement as HTMLElement;
    const botoes = el.querySelectorAll<HTMLButtonElement>('.dg-acao');
    expect(botoes.length).toBe(2);
    expect(botoes[0].title).toBe('Editar');
    expect(botoes[1].classList.contains('perigo')).toBe(true);

    botoes[0].click();
    expect(clicado).toHaveBeenCalledWith(linha);
    expect(fixture.componentInstance.refresh()).toBe(false);
  });
});

describe('StatusChipCell', () => {
  it('renderiza <span> com tom quando não há ação', () => {
    const fixture = monta(StatusChipCell<Linha>);
    fixture.componentInstance.agInit({
      data: linha,
      rotulo: (d: Linha) => (d.ativo ? 'Ativo' : 'Inativo'),
      tom: (d: Linha) => (d.ativo ? 'ok' : 'neutro'),
    } as never);
    fixture.detectChanges();

    const chip = fixture.nativeElement.querySelector('.dg-st') as HTMLElement;
    expect(chip.tagName).toBe('SPAN');
    expect(chip.textContent?.trim()).toBe('Ativo');
    expect(chip.classList.contains('ok')).toBe(true);
  });

  it('com onClick renderiza botão clicável e respeita desabilitado', () => {
    const fixture = monta(StatusChipCell<Linha>);
    const clicado = vi.fn();
    fixture.componentInstance.agInit({
      data: linha,
      rotulo: () => 'Ativo',
      tom: () => 'ok',
      title: () => 'Alternar situação',
      onClick: clicado,
      desabilitado: () => false,
    } as never);
    fixture.detectChanges();

    const btn = fixture.nativeElement.querySelector('button.dg-st') as HTMLButtonElement;
    expect(btn.disabled).toBe(false);
    expect(btn.title).toBe('Alternar situação');
    btn.click();
    expect(clicado).toHaveBeenCalledWith(linha);
  });

  it('cor customizada sobrepõe o tom', () => {
    const fixture = monta(StatusChipCell<Linha>);
    fixture.componentInstance.agInit({
      data: linha,
      rotulo: () => 'Pendente',
      tom: () => 'neutro',
      cor: () => ({ fundo: '#123456', texto: '#ffffff' }),
    } as never);
    fixture.detectChanges();

    const chip = fixture.nativeElement.querySelector('.dg-st') as HTMLElement;
    expect(chip.style.background).toBe('rgb(18, 52, 86)');
    expect(chip.classList.contains('neutro')).toBe(false);
  });
});

describe('AvatarNomeCell', () => {
  it('mostra iniciais quando não há foto', () => {
    const fixture = monta(AvatarNomeCell<Linha>);
    fixture.componentInstance.agInit({
      data: linha,
      iniciais: (d: Linha) => d.nome.slice(0, 2).toUpperCase(),
      titulo: (d: Linha) => d.nome,
      subtitulo: () => 'Hóspede',
    } as never);
    fixture.detectChanges();

    const el = fixture.nativeElement as HTMLElement;
    expect(el.querySelector('.dg-iniciais')?.textContent).toBe('FU');
    expect(el.querySelector('strong')?.textContent).toBe('Fulano');
    expect(el.querySelector('small')?.textContent).toBe('Hóspede');
    expect(el.querySelector('img')).toBeNull();
  });

  it('mostra <img> quando a foto existe', () => {
    const fixture = monta(AvatarNomeCell<Linha>);
    fixture.componentInstance.agInit({
      data: linha,
      foto: () => 'https://x.test/f.png',
      titulo: (d: Linha) => d.nome,
    } as never);
    fixture.detectChanges();

    const img = fixture.nativeElement.querySelector('img') as HTMLImageElement;
    expect(img.src).toBe('https://x.test/f.png');
    expect(fixture.nativeElement.querySelector('small')).toBeNull();
  });
});

describe('TextoSubCell', () => {
  it('renderiza título e subtítulo', () => {
    const fixture = monta(TextoSubCell<Linha>);
    fixture.componentInstance.agInit({
      data: linha,
      titulo: (d: Linha) => d.nome,
      sub: () => 'Detalhe',
    } as never);
    fixture.detectChanges();

    const el = fixture.nativeElement as HTMLElement;
    expect(el.querySelector('strong')?.textContent).toBe('Fulano');
    expect(el.querySelector('small')?.textContent).toBe('Detalhe');
  });
});

describe('DataAlertaCell', () => {
  it('formata data e adiciona ícone quando em alerta', () => {
    const fixture = monta(DataAlertaCell<Linha>);
    fixture.componentInstance.agInit({
      data: linha,
      iso: () => '2026-01-05',
      alerta: () => true,
    } as never);
    fixture.detectChanges();

    const el = fixture.nativeElement as HTMLElement;
    expect(el.querySelector('.dg-data')?.textContent).toBe('05/01/2026');
    expect(el.querySelector('.dg-data')?.classList.contains('venc')).toBe(true);
    expect(el.querySelector('mat-icon')).toBeTruthy();
  });

  it('mostra — sem ícone quando a data é nula', () => {
    const fixture = monta(DataAlertaCell<Linha>);
    fixture.componentInstance.agInit({
      data: linha,
      iso: () => null,
      alerta: () => false,
    } as never);
    fixture.detectChanges();

    const el = fixture.nativeElement as HTMLElement;
    expect(el.textContent).toContain('—');
    expect(el.querySelector('mat-icon')).toBeNull();
  });
});

describe('ValorSinalCell', () => {
  const fmt = (v: number | string | null) => `R$ ${v ?? 0}`;

  it.each([
    [100, 'pos'],
    [-50, 'neg'],
    [0, 'zero'],
  ])('valor %i usa classe %s', (valor, classe) => {
    const fixture = monta(ValorSinalCell<Linha>);
    fixture.componentInstance.agInit({
      data: { ...linha, valor },
      valor: (d: Linha) => d.valor ?? 0,
      fmt,
    } as never);
    fixture.detectChanges();

    const span = fixture.nativeElement.querySelector('span') as HTMLElement;
    expect(span.classList.contains(classe)).toBe(true);
    expect(span.textContent).toBe(`R$ ${valor}`);
  });
});

describe('ScoreCell', () => {
  it('marca como alto quando ≥ 80', () => {
    const fixture = monta(ScoreCell<Linha>);
    fixture.componentInstance.agInit({
      data: { ...linha, score: 92 },
      score: (d: Linha) => d.score ?? null,
    } as never);
    fixture.detectChanges();

    const span = fixture.nativeElement.querySelector('.dg-score') as HTMLElement;
    expect(span.textContent).toBe('92%');
    expect(span.classList.contains('alto')).toBe(true);
  });

  it('mostra — quando o score é nulo ou inválido', () => {
    const fixture = monta(ScoreCell<Linha>);
    fixture.componentInstance.agInit({
      data: { ...linha, score: null },
      score: (d: Linha) => d.score ?? null,
    } as never);
    fixture.detectChanges();
    expect(fixture.nativeElement.textContent).toContain('—');

    const fixture2 = monta(ScoreCell<Linha>);
    fixture2.componentInstance.agInit({
      data: { ...linha, score: 'abc' },
      score: (d: Linha) => d.score ?? null,
    } as never);
    fixture2.detectChanges();
    expect(fixture2.nativeElement.querySelector('.dg-score')).toBeNull();
  });
});

describe('DotTextoCell', () => {
  it('renderiza bolinha na cor informada e fallback cinza', () => {
    const fixture = monta(DotTextoCell<Linha>);
    fixture.componentInstance.agInit({
      data: linha,
      cor: () => '#ff0000',
      titulo: (d: Linha) => d.nome,
      sub: () => 'Quarto 01',
    } as never);
    fixture.detectChanges();

    const el = fixture.nativeElement as HTMLElement;
    expect((el.querySelector('.dg-dot') as HTMLElement).style.background).toBe(
      'rgb(255, 0, 0)',
    );
    expect(el.querySelector('small')?.textContent).toBe('Quarto 01');

    const fixture2 = monta(DotTextoCell<Linha>);
    fixture2.componentInstance.agInit({
      data: linha,
      cor: () => null,
      titulo: (d: Linha) => d.nome,
    } as never);
    fixture2.detectChanges();
    expect(
      (fixture2.nativeElement.querySelector('.dg-dot') as HTMLElement).style.background,
    ).toBe('rgb(143, 163, 171)');
  });
});

describe('SelectCell', () => {
  it('renderiza opções, valor atual e chama onChange ao trocar', () => {
    const fixture = monta(SelectCell<Linha>);
    const mudou = vi.fn();
    fixture.componentInstance.agInit({
      data: linha,
      opcoes: [
        { valor: 'a', rotulo: 'Ativa' },
        { valor: 'c', rotulo: 'Cancelada' },
      ],
      valor: () => 'a',
      onChange: mudou,
      rotulo: 'Situação',
    } as never);
    fixture.detectChanges();

    const sel = fixture.nativeElement.querySelector('select') as HTMLSelectElement;
    expect(sel.getAttribute('aria-label')).toBe('Situação');
    expect(sel.querySelectorAll('option').length).toBe(2);
    expect(sel.value).toBe('a');

    sel.value = 'c';
    sel.dispatchEvent(new Event('change'));
    expect(mudou).toHaveBeenCalledWith(linha, 'c');
  });

  it('aceita opcoes como função da linha', () => {
    const fixture = monta(SelectCell<Linha>);
    fixture.componentInstance.agInit({
      data: linha,
      opcoes: (d: Linha) => [{ valor: d.nome, rotulo: d.nome }],
      valor: () => 'Fulano',
      onChange: vi.fn(),
    } as never);
    fixture.detectChanges();
    expect(
      fixture.nativeElement.querySelectorAll('option').length,
    ).toBe(1);
  });
});

describe('TagOuTextoCell', () => {
  it('mostra tag com ícone quando tag() é true, senão texto mono', () => {
    const fixture = monta(TagOuTextoCell<Linha>);
    fixture.componentInstance.agInit({
      data: linha,
      tag: () => true,
      icone: 'language',
      textoTag: 'Via site',
      texto: (d: Linha) => d.nome,
    } as never);
    fixture.detectChanges();
    expect(
      fixture.nativeElement.querySelector('.dg-tag')?.textContent,
    ).toContain('Via site');

    const fixture2 = monta(TagOuTextoCell<Linha>);
    fixture2.componentInstance.agInit({
      data: linha,
      tag: () => false,
      icone: 'language',
      textoTag: 'Via site',
      texto: (d: Linha) => d.nome,
    } as never);
    fixture2.detectChanges();
    expect(fixture2.nativeElement.querySelector('.dg-mono')?.textContent).toBe(
      'Fulano',
    );
  });
});
