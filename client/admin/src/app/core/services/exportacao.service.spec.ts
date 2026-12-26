import { TestBed } from '@angular/core/testing';
import { provideHttpClient } from '@angular/common/http';
import { ExportacaoService, RelatorioCfg } from './exportacao.service';

const cfg: RelatorioCfg = {
  titulo: 'Relatório de Hóspedes',
  subtitulo: 'Nov/2026',
  nomeArquivo: 'hospedes',
  colunas: ['Nome', 'Noites'],
  linhas: [
    ['Ana', 3],
    ['Bruno', null],
  ],
  resumo: [
    { rotulo: 'Total', valor: '42' },
    { rotulo: 'Ticket médio', valor: 'R$ 350' },
  ],
};

describe('ExportacaoService', () => {
  let svc: ExportacaoService;
  let blobCapturado: Blob | null;

  beforeEach(() => {
    TestBed.configureTestingModule({ providers: [provideHttpClient()] });
    svc = TestBed.inject(ExportacaoService);
    blobCapturado = null;
    vi.spyOn(URL, 'createObjectURL').mockImplementation((b: Blob | MediaSource) => {
      blobCapturado = b as Blob;
      return 'blob:fake';
    });
    vi.spyOn(URL, 'revokeObjectURL').mockImplementation(() => undefined);
    vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => undefined);
  });

  afterEach(() => vi.restoreAllMocks());

  it('gera uma planilha Excel que pode ser reaberta com título, colunas e dados', async () => {
    await svc.excel(cfg);
    expect(blobCapturado!.type).toContain('spreadsheetml.sheet');
    const { default: ExcelJS } = await import('exceljs');
    const wb = new ExcelJS.Workbook();
    await wb.xlsx.load(await blobCapturado!.arrayBuffer());
    const folha = wb.worksheets[0];
    expect(folha.getCell('A1').value).toBe(cfg.titulo);
    expect(folha.getCell('A3').value).toBe('Nome');
    expect(folha.getCell('A4').value).toBe('Ana');
    expect(folha.getCell('B4').value).toBe(3);
    expect(folha.getCell('B5').value).toBe('—');
  }, 30000);

  it('word() baixa .doc com título, resumo e tabela do relatório', async () => {
    svc.word(cfg);
    expect(blobCapturado).toBeTruthy();
    expect(blobCapturado!.type).toContain('msword');

    const html = await blobCapturado!.text();
    expect(html).toContain('Relatório de Hóspedes');
    expect(html).toContain('Nov/2026');
    expect(html).toContain('Total');
    expect(html).toContain('42');
    expect(html).toContain('Nome');
    expect(html).toContain('Ana');
    // Célula nula cai no placeholder visual.
    expect(html).toContain('—');
  });

  it('whatsapp() abre wa.me com o resumo formatado para mensagem', () => {
    const abrir = vi.spyOn(window, 'open').mockImplementation(() => null);
    svc.whatsapp(cfg);

    expect(abrir).toHaveBeenCalled();
    const url = abrir.mock.calls[0][0] as string;
    expect(url).toContain('https://wa.me/?text=');
    const txt = decodeURIComponent(url.split('text=')[1]);
    expect(txt).toContain('*Relatório de Hóspedes*');
    expect(txt).toContain('Total: *42*');
    expect(txt).toContain('Nome | Noites');
  });

  it('resumo de texto trunca em 40 linhas e avisa o restante', () => {
    const abrir = vi.spyOn(window, 'open').mockImplementation(() => null);
    const grande: RelatorioCfg = {
      ...cfg,
      linhas: Array.from({ length: 45 }, (_, i) => [`H${i}`, i]),
    };
    svc.whatsapp(grande);

    const txt = decodeURIComponent(
      (abrir.mock.calls[0][0] as string).split('text=')[1],
    );
    expect(txt).toContain('e mais 5 registro(s)');
    expect(txt).not.toContain('H44');
  });

  it('email() monta mailto com assunto e corpo sem marcadores', () => {
    const href = { value: '' };
    const original = window.location;
    // @ts-expect-error — location é só leitura; redefinimos para inspecionar.
    delete window.location;
    // @ts-expect-error — stub mínimo compatível com o uso do service.
    window.location = {
      set href(v: string) {
        href.value = v;
      },
    };
    try {
      svc.email(cfg);
      expect(href.value).toContain('mailto:?subject=');
      expect(decodeURIComponent(href.value)).toContain('Relatório de Hóspedes');
      expect(decodeURIComponent(href.value)).not.toContain('*42*');
    } finally {
      // @ts-expect-error — restaura o location real.
      window.location = original;
    }
  });
});
