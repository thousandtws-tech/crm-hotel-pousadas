import { Injectable, inject } from '@angular/core';
import { IdentidadePousadaStore } from './identidade-pousada.store';
import { CORES_PADRAO } from '@core/utils/identidade-visual.utils';

export interface LinhaResumo {
  rotulo: string;
  valor: string;
}

export interface RelatorioCfg {
  logoCompleta?: boolean;
  /** Título grande no documento, ex.: "Relatório de Hóspedes". */
  titulo: string;
  /** Linha menor abaixo do título, ex.: período ou filtro aplicado. */
  subtitulo?: string;
  /** Nome do arquivo sem extensão. */
  nomeArquivo: string;
  /** Cabeçalho das colunas. */
  colunas: string[];
  /** Linhas já formatadas para exibição (strings/números). */
  linhas: (string | number | null)[][];
  /** Números de resumo exibidos antes da tabela (KPIs). */
  resumo?: LinhaResumo[];
}

const NAVY = '#054054';
const TEAL = '#1a6f8a';
const GOLD = '#b5811f';

function tomDeImpressao(cor: string): string {
  return '#' + [1, 3, 5].map((posicao) =>
    Math.round(255 * 0.87 + Number.parseInt(cor.slice(posicao, posicao + 2), 16) * 0.13)
      .toString(16).padStart(2, '0'),
  ).join('');
}

async function logoParaPdf(url: string): Promise<{ dados: string; proporcao: number } | null> {
  const imagem = new Image();
  imagem.crossOrigin = 'anonymous';
  imagem.src = url;
  let temporizador: ReturnType<typeof setTimeout> | undefined;
  try {
    const carregou = await Promise.race([
      imagem.decode().then(() => true),
      new Promise<false>((resolve) => { temporizador = setTimeout(() => resolve(false), 1800); }),
    ]);
    if (!carregou) return null;
    const proporcao = imagem.naturalWidth / imagem.naturalHeight;
    const escala = Math.min(1, 320 / Math.max(imagem.naturalWidth, imagem.naturalHeight));
    const tela = document.createElement('canvas');
    tela.width = Math.max(1, Math.round(imagem.naturalWidth * escala));
    tela.height = Math.max(1, Math.round(imagem.naturalHeight * escala));
    const contexto = tela.getContext('2d');
    if (!contexto || !Number.isFinite(proporcao) || proporcao <= 0) return null;
    contexto.drawImage(imagem, 0, 0, tela.width, tela.height);
    return { dados: tela.toDataURL('image/png'), proporcao };
  } catch {
    return null;
  } finally {
    clearTimeout(temporizador);
  }
}

const agora = (): string =>
  new Intl.DateTimeFormat('pt-BR', {
    dateStyle: 'short',
    timeStyle: 'short',
  }).format(new Date());

export function baixar(nome: string, blob: Blob): void {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = nome;
  a.hidden = true;
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 30_000);
}

/** Texto puro do relatório — usado por e-mail e WhatsApp. */
function textoRelatorio(cfg: RelatorioCfg): string {
  const partes: string[] = [`*${cfg.titulo}*`];
  if (cfg.subtitulo) partes.push(cfg.subtitulo);
  for (const r of cfg.resumo ?? []) partes.push(`${r.rotulo}: *${r.valor}*`);
  partes.push(`Gerado em ${agora()}`);
  partes.push('');
  partes.push(cfg.colunas.join(' | '));
  partes.push(cfg.colunas.map(() => '---').join(' | '));
  for (const l of cfg.linhas.slice(0, 40)) {
    partes.push(l.map((c) => c ?? '—').join(' | '));
  }
  if (cfg.linhas.length > 40) {
    partes.push(`… e mais ${cfg.linhas.length - 40} registro(s) no arquivo completo.`);
  }
  return partes.join('\n');
}

/** HTML estilizado — base do .doc do Word. */
function htmlRelatorio(cfg: RelatorioCfg): string {
  const resumo = (cfg.resumo ?? [])
    .map(
      (r) =>
        `<td style="padding:8px 14px;border:1px solid #d7e0e6;">
           <div style="font-size:9px;color:#7d97a1;text-transform:uppercase;letter-spacing:.05em;">${r.rotulo}</div>
           <div style="font-size:14px;font-weight:bold;color:${NAVY};">${r.valor}</div>
         </td>`,
    )
    .join('');

  const cab = cfg.colunas
    .map(
      (c) =>
        `<th style="background:${NAVY};color:#fff;padding:7px 10px;font-size:10px;
          text-transform:uppercase;letter-spacing:.04em;text-align:left;
          border:1px solid ${NAVY};">${c}</th>`,
    )
    .join('');

  const linhas = cfg.linhas
    .map(
      (l, i) =>
        `<tr style="background:${i % 2 ? '#f4f8fa' : '#fff'};">` +
        l
          .map(
            (c) =>
              `<td style="padding:6px 10px;font-size:11px;color:#33424c;
                border:1px solid #d7e0e6;">${c ?? '—'}</td>`,
          )
          .join('') +
        '</tr>',
    )
    .join('');

  return `<html xmlns:o="urn:schemas-microsoft-com:office:office">
  <head><meta charset="utf-8"><title>${cfg.titulo}</title></head>
  <body style="font-family:Calibri,Arial,sans-serif;">
    <table style="border-collapse:collapse;width:100%;margin-bottom:10px;">
      <tr>
        <td style="background:${NAVY};padding:14px 18px;">
          <div style="color:#fff;font-size:18px;font-weight:bold;">${cfg.titulo}</div>
          <div style="color:#9fc3d0;font-size:11px;margin-top:2px;">
            ${cfg.subtitulo ?? ''} · Gerado em ${agora()}
          </div>
        </td>
        <td style="background:${GOLD};width:6px;"></td>
      </tr>
    </table>
    ${
      cfg.resumo?.length
        ? `<table style="border-collapse:collapse;margin-bottom:12px;"><tr>${resumo}</tr></table>`
        : ''
    }
    <table style="border-collapse:collapse;width:100%;">
      <thead><tr>${cab}</tr></thead>
      <tbody>${linhas}</tbody>
    </table>
    <p style="font-size:9px;color:#8a99a4;margin-top:10px;">
      Documento gerado pelo sistema da pousada em ${agora()}.
    </p>
  </body></html>`;
}

@Injectable({ providedIn: 'root' })
export class ExportacaoService {
  private readonly identidade = inject(IdentidadePousadaStore);

  /** PDF real com cabeçalho na identidade visual + tabela formatada. */
  async pdf(cfg: RelatorioCfg): Promise<void> {
    const marca = this.identidade.configuracao();
    const nome = this.identidade.nome();
    const urlLogo = cfg.logoCompleta ? this.identidade.logo() : this.identidade.logoMenu();
    const primario = marca?.primaria ?? CORES_PADRAO.primaria;
    const secundario = marca?.secundaria ?? CORES_PADRAO.secundaria;
    const destaque = marca?.destaque ?? CORES_PADRAO.destaque;
    const superficie = marca?.aparencia?.fundo_cartoes
      ? tomDeImpressao(marca.aparencia.fundo_cartoes) : '#f4f8fa';
    const borda = marca?.aparencia?.borda_cartoes ?? '#d7e0e6';
    const [{ jsPDF }, { default: autoTable }, logo] = await Promise.all([
      import('jspdf'),
      import('jspdf-autotable'),
      logoParaPdf(urlLogo).then((imagem) =>
        imagem ?? (urlLogo === 'icons/icon-192-v2.png' ? null : logoParaPdf('icons/icon-192-v2.png')),
      ),
    ]);
    const doc = new jsPDF({ orientation: cfg.colunas.length > 6 ? 'landscape' : 'portrait' });
    const largura = doc.internal.pageSize.getWidth();
    const altura = doc.internal.pageSize.getHeight();

    const emitido = agora();
    const cabecalho = () => {
      doc.setFillColor(primario);
      doc.rect(0, 0, largura, 32, 'F');
      doc.setFillColor(destaque);
      doc.rect(0, 32, largura, 1.2, 'F');
      if (logo) {
        const w = Math.min(18, 14 * logo.proporcao);
        const h = w / logo.proporcao;
        doc.setFillColor('#ffffff');
        doc.roundedRect(12, 6, 22, 20, 2, 2, 'F');
        doc.addImage(logo.dados, 'PNG', 23 - w / 2, 16 - h / 2, w, h, 'marca');
      }
      const x = logo ? 39 : 12;
      const espaco = largura - x - 12;
      doc.setTextColor('#ffffff');
      doc.setFont('helvetica', 'normal');
      doc.setFontSize(9);
      doc.text(nome, x, 9, { maxWidth: espaco });
      doc.setFont('helvetica', 'bold');
      doc.setFontSize(14);
      doc.text(doc.splitTextToSize(cfg.titulo, espaco).slice(0, 2), x, 16);
      doc.setFont('helvetica', 'normal');
      doc.setFontSize(8);
      const metadados = [cfg.subtitulo, `Gerado em ${emitido}`].filter(Boolean).join(' | ');
      doc.text(doc.splitTextToSize(metadados, espaco).slice(0, 2), x, 27);
    };

    let y = 39;

    // Faixa de resumo (KPIs)
    if (cfg.resumo?.length) {
      const n = cfg.resumo.length;
      const w = (largura - 24 - (n - 1) * 4) / n;
      cfg.resumo.forEach((r, i) => {
        const x = 12 + i * (w + 4);
        doc.setFillColor(superficie);
        doc.setDrawColor(borda);
        doc.roundedRect(x, y, w, 16, 1.5, 1.5, 'FD');
        doc.setFontSize(6.5);
        doc.setTextColor('#526973');
        doc.text(r.rotulo.toUpperCase(), x + 4, y + 5.5);
        doc.setFontSize(11);
        doc.setFont('helvetica', 'bold');
        doc.setTextColor(primario);
        doc.text(r.valor, x + 4, y + 12.5);
        doc.setFont('helvetica', 'normal');
      });
      y += 22;
    }

    autoTable(doc, {
      startY: y,
      margin: { top: 39, bottom: 14, left: 12, right: 12 },
      head: [cfg.colunas],
      body: cfg.linhas.map((l) => l.map((c) => c ?? '—')),
      theme: 'grid',
      styles: {
        fontSize: 8,
        cellPadding: 2.4,
        textColor: '#33424c',
        lineColor: '#d7e0e6',
        lineWidth: 0.15,
      },
      headStyles: {
        fillColor: secundario,
        textColor: '#ffffff',
        fontSize: 7.5,
        fontStyle: 'bold',
      },
      alternateRowStyles: { fillColor: superficie },
      willDrawPage: cabecalho,
    });

    const paginas = doc.getNumberOfPages();
    for (let pagina = 1; pagina <= paginas; pagina++) {
      doc.setPage(pagina);
      doc.setFont('helvetica', 'normal');
      doc.setFontSize(8);
      doc.setTextColor('#526973');
      doc.text(`Página ${pagina} de ${paginas}`, largura - 12, altura - 6, { align: 'right' });
    }
    doc.save(`${cfg.nomeArquivo}.pdf`);
  }

  /** Excel .xlsx real com cabeçalho formatado e colunas auto-ajustadas. */
  async excel(cfg: RelatorioCfg): Promise<void> {
    // O pacote CommonJS do ExcelJS expõe o construtor pelo export padrão no navegador.
    const { default: ExcelJS } = await import('exceljs');
    const wb = new ExcelJS.Workbook();
    const ws = wb.addWorksheet(cfg.titulo.slice(0, 28));

    // Título
    ws.mergeCells(1, 1, 1, cfg.colunas.length);
    const titulo = ws.getCell(1, 1);
    titulo.value = cfg.titulo;
    titulo.font = { bold: true, size: 14, color: { argb: 'FFFFFFFF' } };
    titulo.alignment = { vertical: 'middle' };
    for (let c = 1; c <= cfg.colunas.length; c++) {
      ws.getCell(1, c).fill = {
        type: 'pattern',
        pattern: 'solid',
        fgColor: { argb: 'FF054054' },
      };
    }
    ws.getRow(1).height = 26;

    ws.mergeCells(2, 1, 2, cfg.colunas.length);
    ws.getCell(2, 1).value = `${cfg.subtitulo ?? ''} · Gerado em ${agora()}`;
    ws.getCell(2, 1).font = { size: 9, color: { argb: 'FF7D97A1' } };

    // Cabeçalho
    const cab = ws.addRow(cfg.colunas);
    cab.eachCell((cell) => {
      cell.font = { bold: true, size: 10, color: { argb: 'FFFFFFFF' } };
      cell.fill = {
        type: 'pattern',
        pattern: 'solid',
        fgColor: { argb: 'FF1A6F8A' },
      };
      cell.border = { bottom: { style: 'medium', color: { argb: 'FF054054' } } };
    });
    cab.height = 18;

    // Linhas
    cfg.linhas.forEach((l, i) => {
      const row = ws.addRow(l.map((c) => c ?? '—'));
      row.eachCell((cell) => {
        cell.font = { size: 10, color: { argb: 'FF33424C' } };
        if (i % 2) {
          cell.fill = {
            type: 'pattern',
            pattern: 'solid',
            fgColor: { argb: 'FFF4F8FA' },
          };
        }
      });
    });

    // Largura automática aproximada
    cfg.colunas.forEach((col, i) => {
      const maior = Math.max(
        col.length,
        ...cfg.linhas.slice(0, 300).map((l) => String(l[i] ?? '').length),
      );
      ws.getColumn(i + 1).width = Math.min(maior + 4, 42);
    });

    const buf = await wb.xlsx.writeBuffer();
    baixar(
      `${cfg.nomeArquivo}.xlsx`,
      new Blob([buf], {
        type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
      }),
    );
  }

  /** Word .doc — HTML formatado que o Word abre nativamente. */
  word(cfg: RelatorioCfg): void {
    baixar(
      `${cfg.nomeArquivo}.doc`,
      new Blob(['\ufeff' + htmlRelatorio(cfg)], {
        type: 'application/msword;charset=utf-8',
      }),
    );
  }

  /** Abre o cliente de e-mail com o resumo pronto para enviar. */
  email(cfg: RelatorioCfg): void {
    const assunto = encodeURIComponent(cfg.titulo);
    const corpo = encodeURIComponent(textoRelatorio(cfg).replaceAll('*', ''));
    window.location.href = `mailto:?subject=${assunto}&body=${corpo}`;
  }

  /** Abre o WhatsApp Web/app com o resumo formatado. */
  whatsapp(cfg: RelatorioCfg): void {
    const txt = encodeURIComponent(textoRelatorio(cfg));
    window.open(`https://wa.me/?text=${txt}`, '_blank', 'noopener');
  }
}
