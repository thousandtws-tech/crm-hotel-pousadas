import type { ItemEstoque } from '@core/models/estoque.models';
import type { RelatorioCfg } from '@core/services/exportacao.service';

const moeda = new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' });
const reais = (centavos: number) => moeda.format(centavos / 100).replaceAll('\u00a0', ' ');

export function relatorioEstoque(
  itens: ItemEstoque[],
  busca: string,
  apenasAtivos: boolean,
): RelatorioCfg {
  let total = 0;
  let semSaldo = 0;
  let atencao = 0;
  const linhas = [...itens]
    .sort((a, b) => a.nome.localeCompare(b.nome, 'pt-BR'))
    .map((i) => {
      const unitario = Math.round(Number(i.valor_unitario) * 100);
      const valor = Math.round(unitario * i.quantidade);
      if (!Number.isFinite(valor)) throw new Error('Valor de estoque inválido');
      total += valor;
      let situacao = 'Regular';
      if (!i.ativo) {
        situacao = 'Inativo';
      } else if (i.quantidade <= 0) {
        semSaldo++;
        situacao = 'Sem estoque';
      } else if (i.quantidade <= i.estoque_minimo) {
        atencao++;
        situacao = i.quantidade === i.estoque_minimo ? 'No mínimo' : 'Abaixo do mínimo';
      }
      return [
        i.nome,
        i.categoria_nome ?? 'Sem categoria',
        i.unidade,
        i.quantidade.toLocaleString('pt-BR'),
        i.estoque_minimo.toLocaleString('pt-BR'),
        reais(unitario),
        reais(valor),
        situacao,
      ];
    });
  const filtro = apenasAtivos ? 'Somente ativos' : 'Ativos e inativos';
  const termo = busca.length > 48 ? busca.slice(0, 47) + '…' : busca;
  return {
    titulo: 'Relatório de estoque',
    logoCompleta: true,
    subtitulo: termo ? filtro + ' · Busca por “' + termo + '”' : filtro,
    nomeArquivo: 'estoque-' + new Date().toLocaleDateString('sv-SE'),
    resumo: [
      { rotulo: 'Itens listados', valor: String(itens.length) },
      { rotulo: 'Ativos sem saldo', valor: String(semSaldo) },
      { rotulo: 'Ativos com saldo baixo', valor: String(atencao) },
      { rotulo: 'Valor total dos itens', valor: reais(total) },
    ],
    colunas: [
      'Item',
      'Categoria',
      'Un.',
      'Saldo',
      'Mínimo',
      'Valor unitário',
      'Valor total',
      'Situação',
    ],
    linhas,
  };
}
