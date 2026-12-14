import { alpha3ToAlpha2 } from 'i18n-iso-countries';
import { parse } from 'mrz';

export interface DadosPassaporte {
  nome: string;
  data_nascimento: string;
  nacionalidade: string;
  pais_emissor: string;
  passaporte: string;
}

function pais2(codigo: string | null | undefined): string {
  if (!codigo) return '';
  // A ICAO usa D para Alemanha e mantém alguns códigos sem equivalente ISO.
  return codigo === 'D' ? 'DE' : (alpha3ToAlpha2(codigo) ?? '');
}

function nascimento(valor: string | null | undefined, hoje: Date): string {
  if (!valor || !/^\d{6}$/.test(valor)) return '';
  const anoAtual = hoje.getFullYear();
  const mmdd = valor.slice(2);
  const data = (ano: number) => new Date(ano, Number(mmdd.slice(0, 2)) - 1, Number(mmdd.slice(2)));
  let ano = Math.floor(anoAtual / 100) * 100 + Number(valor.slice(0, 2));
  if (data(ano) > hoje) ano -= 100;
  const d = data(ano);
  if (d.getFullYear() !== ano || d.getMonth() + 1 !== Number(mmdd.slice(0, 2))
      || d.getDate() !== Number(mmdd.slice(2))) return '';
  return `${ano}-${mmdd.slice(0, 2)}-${mmdd.slice(2)}`;
}

/** Retorna apenas sugestões; leitura da MRZ não comprova autenticidade. */
export function interpretarPassaporte(texto: string, hoje = new Date()): DadosPassaporte | null {
  const linhas = texto.toUpperCase().split(/\r?\n/)
    .map((l) => l.replace(/[«‹〈]/g, '<').replace(/\s/g, ''))
    .filter(Boolean);
  for (let i = 0; i + 1 < linhas.length; i++) {
    const superior = linhas[i];
    const inferior = linhas[i + 1];
    if (!/^P[A-Z<][A-Z<]{42}$/.test(superior) || !/^[A-Z0-9<]{44}$/.test(inferior)) continue;
    const resultado = parse([superior, inferior], { autocorrect: true });
    const { fields } = resultado;
    const validos = new Set(resultado.details.filter((d) => d.valid).map((d) => d.field));
    if (resultado.format !== 'TD3'
        || !validos.has('documentNumberCheckDigit')
        || !validos.has('birthDateCheckDigit')
        || !validos.has('expirationDateCheckDigit')
        || !validos.has('compositeCheckDigit')
        || !resultado.documentNumber || !/^[A-Z0-9]+$/.test(resultado.documentNumber)) continue;
    const nacionalidade = pais2(fields.nationality);
    return {
      nome: [fields.firstName, fields.lastName].filter(Boolean).join(' '),
      data_nascimento: nascimento(fields.birthDate, hoje),
      nacionalidade: nacionalidade
        ? (new Intl.DisplayNames(['pt-BR'], { type: 'region' }).of(nacionalidade) ?? nacionalidade)
        : '',
      pais_emissor: pais2(fields.issuingState),
      passaporte: resultado.documentNumber,
    };
  }
  return null;
}
