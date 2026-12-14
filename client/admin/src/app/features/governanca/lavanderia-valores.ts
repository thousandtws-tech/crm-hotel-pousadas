/** Recebe valor monetário informado em BRL, sem cálculo em ponto flutuante. */
export function lerCentavos(valor: string): number | null {
  const partes = /^(\d{1,10})(?:[,.](\d{1,2}))?$/.exec(valor.trim());
  if (!partes) return null;
  return Number(partes[1]) * 100 + Number((partes[2] ?? '').padEnd(2, '0'));
}
