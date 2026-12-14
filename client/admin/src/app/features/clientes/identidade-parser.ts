import type { DocumentoInput } from '@core/models/clientes.models';

export interface DadosIdentidade {
  nome?: string;
  cpf?: string;
  data_nascimento?: string;
  nacionalidade?: string;
  naturalidade?: string;
  documento?: DocumentoInput;
}

export function textoComparavel(s: string): string {
  return s.normalize('NFD').replace(/\p{M}/gu, '').replace(/\s+/g, ' ').trim().toUpperCase();
}

const ROTULOS = {
  nome: 'NOME(?: COMPLETO)?(?:\\s*/\\s*(?:FULL )?NAME)?',
  cpf: '(?:REGISTRO GERAL\\s*[-–—/]\\s*)?CPF(?:\\s*/\\s*PERSONAL NUMBER)?',
  rg: '(?:REGISTRO GERAL|R\\.?G\\.?)(?:\\s*N[º°O.]*)?',
  nascimento: '(?:DATA (?:DE )?NASCIMENTO|NASCIMENTO)(?:\\s*/\\s*DATE OF BIRTH)?',
  naturalidade: 'NATURALIDADE(?:\\s*/\\s*PLACE OF BIRTH)?',
  nacionalidade: 'NACIONALIDADE(?:\\s*/\\s*NATIONALITY)?',
  orgao: 'ORG(?:AO|A0) (?:EXPEDIDOR|EMISSOR)(?:\\s*/\\s*CARD ISSUER)?',
  uf: 'UF (?:DE )?(?:EMISSAO|EXPEDIDOR|EMISSOR)',
} as const;
const OUTROS = 'NOME SOCIAL|FILIACAO|SEXO|VALIDADE|DATA (?:DE )?(?:EXPEDICAO|EMISSAO|VALIDADE)|DOC(?:UMENTO)?\\.? ORIGEM|ASSINATURA|LOCAL(?: / PLACE OF ISSUE)?';
const INICIO_ROTULO = new RegExp('^(?:' + [...Object.values(ROTULOS), OUTROS].join('|') + ')(?=\\s|[:./–—-]|$)');

function valores(linhas: string[], chave: keyof typeof ROTULOS): string[] {
  const rotulo = new RegExp('^(' + ROTULOS[chave] + ')(?=\\s|[:./–—-]|$)\\s*[:.–—-]?\\s*');
  return linhas.flatMap((linha, i) => {
    const normal = textoComparavel(linha);
    if ((chave === 'nome' && /^NOME SOCIAL\b/.test(normal)) ||
        (chave === 'rg' && /^REGISTRO GERAL\s*[-–—/]\s*CPF\b/.test(normal))) return [];
    const m = normal.match(rotulo);
    if (!m) return [];
    const inline = linha.slice(m[0].length).trim();
    const r = inline || linhas[i + 1] || '';
    return r && !INICIO_ROTULO.test(textoComparavel(r)) ? [r] : [];
  });
}

function unico<T>(xs: string[], ler: (value: string) => T | undefined): T | undefined {
  const validos = new Set(xs.map(ler).filter((x): x is T => x !== undefined));
  return validos.size === 1 ? [...validos][0] : undefined;
}

function cpfValido(raw: string): string | undefined {
  raw = raw.replace(/\s+/g, '');
  if (!/^(?:\d{3}[.\s]?\d{3}[.\s]?\d{3}[-\s]?\d{2})$/.test(raw)) return;
  const cpf = raw.replace(/\D/g, '');
  if (/^(\d)\1{10}$/.test(cpf)) return;
  for (const tamanho of [9, 10]) {
    const soma = [...cpf.slice(0, tamanho)].reduce((s, d, i) => s + Number(d) * (tamanho + 1 - i), 0);
    if (((soma * 10) % 11) % 10 !== Number(cpf[tamanho])) return;
  }
  return cpf;
}

function nascimento(raw: string): string | undefined {
  const m = raw.match(/^(\d{2})\s*[./-]\s*(\d{2})\s*[./-]\s*(\d{4})$/);
  if (!m) return;
  const [, d, mes, a] = m;
  const iso = a + '-' + mes + '-' + d;
  const data = new Date(iso + 'T00:00:00Z');
  if (Number(a) < 1900 || !Number.isFinite(data.getTime()) || data > new Date()
      || data.toISOString().slice(0, 10) !== iso) return;
  return iso;
}

export function interpretarIdentidade(texto: string): DadosIdentidade {
  const linhas = texto.split(/\r?\n/).map((l) => l.trim().replace(/\s+/g, ' ')).filter(Boolean);
  const dados: DadosIdentidade = {};
  const cpf = unico(valores(linhas, 'cpf'), cpfValido);
  const rg = unico(valores(linhas, 'rg'), (v) => /^(?=(?:.*\d){5})[\d.\s-]{5,17}[\dX]$/i.test(v)
    ? v.replace(/\s+/g, '').toUpperCase()
    : undefined);
  const nome = unico(valores(linhas, 'nome'), (v) => /^[\p{L}][\p{L}\p{M} '’-]{3,149}$/u.test(v) && v.includes(' ') ? v : undefined);
  const data = unico(valores(linhas, 'nascimento'), nascimento);
  const reconhecido = linhas.some((l) => /\bCARTEIRA (?:DE IDENTIDADE|NACIONAL DE IDENTIDADE)\b/.test(textoComparavel(l)));
  if (!cpf && !rg && !(reconhecido && (nome || data))) return dados;
  if (nome) dados.nome = nome;
  if (cpf) dados.cpf = cpf;
  if (data) dados.data_nascimento = data;
  const nacionalidade = unico(valores(linhas, 'nacionalidade'), (v) =>
    /^(?:BRA|BRASILEIR[AO])$/.test(textoComparavel(v)) ? 'Brasileira' : undefined);
  if (nacionalidade) dados.nacionalidade = nacionalidade;
  const naturalidade = unico(valores(linhas, 'naturalidade'), (v) =>
    /^[\p{L}][\p{L}\p{M}\s.'’/-]{2,99}$/u.test(v) ? v : undefined);
  if (naturalidade) dados.naturalidade = naturalidade;
  if (rg && rg.replace(/\D/g, '') !== cpf) {
    const orgao = unico(valores(linhas, 'orgao'), (v) => /^[\p{L}\p{M}][\p{L}\p{M} ./-]{1,59}$/u.test(v) ? v : undefined);
    const uf = unico(valores(linhas, 'uf'), (v) => /^(AC|AL|AP|AM|BA|CE|DF|ES|GO|MA|MT|MS|MG|PA|PB|PR|PE|PI|RJ|RN|RS|RO|RR|SC|SP|SE|TO)$/.test(v) ? v : undefined);
    dados.documento = { tipo: 'rg', numero: rg, ...(orgao && { orgao_emissor: orgao }), ...(uf && { uf_emissor: uf }) };
  }
  return dados;
}
