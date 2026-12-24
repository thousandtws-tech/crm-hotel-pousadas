import { valorManual } from '@shared/utils/valor-manual';
export const campos = {
  nome: [
    'Hóspede',
    'nome',
    'nome completo',
    'titular',
    'cliente',
    'guest',
    'guest name',
    'nome do hospede',
    'nome do cliente',
    'responsavel',
    'nome titular',
  ],
  cpf: ['CPF', 'cpf hospede', 'cpf do titular', 'cpf do hospede'],
  quarto: [
    'Quarto',
    'acomodacao',
    'suite',
    'uh',
    'apto',
    'apartamento',
    'room',
    'room number',
    'chale',
    'numero do quarto',
    'n quarto',
  ],
  entrada: [
    'Entrada',
    'check in',
    'checkin',
    'chegada',
    'inicio',
    'arrival',
    'arrival date',
    'entrada prevista',
  ],
  saida: [
    'Saída',
    'check out',
    'checkout',
    'partida',
    'fim',
    'departure',
    'departure date',
    'saida prevista',
  ],
  pax: [
    'Hóspedes',
    'pax',
    'pessoas',
    'quantidade hospedes',
    'quantidade de hospedes',
    'numero de hospedes',
    'qtd pessoas',
    'qtd hospedes',
    'n hospedes',
    'total hospedes',
    'guests',
  ],
  pacote: ['Valor total', 'total da estadia', 'valor do pacote', 'total das diarias'],
  diaria: [
    'Diária',
    'valor diaria',
    'valor da diaria',
    'preco por noite',
    'valor por noite',
    'tarifa diaria',
  ],
  obs: ['Observações', 'obs', 'observacao', 'notas', 'notes'],
  status: ['Status', 'situacao', 'status da reserva', 'situacao da reserva'],
};
export type Campo = keyof typeof campos;
export const chaves = Object.keys(campos) as Campo[];
export type Mapa = Partial<Record<Campo, number>>;

export function normal(s: string) {
  return s
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
}

export function identificar(linhas: string[][]) {
  let melhor = { indice: 0, mapa: {} as Mapa, pontos: 0 };
  linhas.forEach((linha, indice) => {
    const mapa: Mapa = {};
    const nomes = linha.map((s) =>
      normal(s)
        .replace(/^data (de |da |do )?/, '')
        .replace(/ r$/, '')
        .replace(/^(?:qtde|qtdade|quant) /, 'qtd ')
        .replace(/^(?:nome|dados) (?:do |da )?(hospede|titular|cliente|responsavel)$/, '$1')
        .replace(/^(?:n|no|numero|num) (?:do |da )?(quarto|uh|apto|suite|acomodacao)$/, '$1'),
    );
    for (const chave of chaves) {
      const opcoes = campos[chave].map(normal);
      const matches = nomes.flatMap((n, i) => (opcoes.includes(n) ? [i] : []));
      if (matches.length === 1) mapa[chave] = matches[0];
    }
    const pontos = Object.keys(mapa).length;
    if (pontos > melhor.pontos) melhor = { indice, mapa, pontos };
  });
  // Reconhece documentos pelo conteúdo quando o título é genérico.
  const cab = linhas[melhor.indice] ?? [];
  const amostra = linhas.slice(melhor.indice + 1, melhor.indice + 21);
  if (melhor.mapa.cpf == null) {
    const documentos = cab.flatMap((titulo, i) => {
      if (!['doc', 'documento', 'cpf rg', 'cpf passaporte'].includes(normal(titulo))) return [];
      const valores = amostra.map((l) => l[i]?.trim()).filter(Boolean);
      return valores.length && valores.every((v) => /^\d{3}\.?\d{3}\.?\d{3}-?\d{2}$/.test(v))
        ? [i]
        : [];
    });
    if (documentos.length === 1) melhor.mapa.cpf = documentos[0];
  }
  return melhor;
}

function data(s: string) {
  const iso = s.replace(
    /^(\d{1,2})[./-](\d{1,2})[./-](\d{4})$/,
    (_, d, m, a) => a + '-' + m.padStart(2, '0') + '-' + d.padStart(2, '0'),
  );
  if (
    !/^\d{4}-\d{2}-\d{2}$/.test(iso) ||
    !Number.isFinite(Date.parse(iso)) ||
    new Date(iso).toISOString().slice(0, 10) !== iso
  )
    throw Error('Confira as datas (dia/mês/ano).');
  return iso;
}

export function ler(linha: string[], mapa: Mapa) {
  const valor = (k: Campo) => linha[mapa[k] ?? -1]?.trim() ?? '';
  const status = normal(valor('status'));
  if (
    status &&
    !['confirmada', 'confirmado', 'reservada', 'reservado', 'ativa', 'ativo', 'confirmed'].includes(
      status,
    )
  )
    throw Error('Status não confirmado. Confira a reserva.');
  const nome = valor('nome');
  const cpf = valor('cpf').replace(/[.\s-]/g, '');
  if (cpf && !/^\d{11}$/.test(cpf)) throw Error('CPF inválido.');
  const quarto = valor('quarto');
  if ((!cpf && !normal(nome)) || !normal(quarto)) throw Error('Informe hóspede e quarto.');
  const entrada = data(valor('entrada'));
  const saida = data(valor('saida'));
  if (saida <= entrada) throw Error('A saída deve ocorrer após a entrada.');
  if (!/^[1-9]\d?$/.test(valor('pax'))) throw Error('Confira a quantidade de hóspedes.');
  const pacote = valorManual(valor('pacote'));
  if (valor('pacote') && !pacote) throw Error('Confira o total da estadia.');
  const diaria = valor('diaria').replace(/^R\$\s*/i, '');
  if (diaria && !/^(?:\d+|\d{1,3}(?:\.\d{3})+,\d{2})(?:[.,]\d{1,2})?$/.test(diaria))
    throw Error('Confira o valor da diária.');
  const preco = diaria.includes(',') ? diaria.replace(/\./g, '').replace(',', '.') : diaria;
  if (diaria && !(Number(preco) > 0)) throw Error('Diária inválida.');
  if (pacote && diaria) {
    const noites = (Date.parse(saida) - Date.parse(entrada)) / 86400000;
    if (Math.abs(Math.round(pacote * 100) - Math.round(Number(preco) * 100) * noites) > noites / 2)
      throw Error('Total e diária incompatíveis. Confira os preços ou informe apenas o total.');
  }
  return {
    nome,
    cpf,
    quarto,
    entrada,
    saida,
    pax: Number(valor('pax')),
    pacote: pacote?.toFixed(2) ?? null,
    diaria: preco || null,
    obs: valor('obs') || null,
  };
}
