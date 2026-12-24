export function valorManual(texto: string): number | null {
  const valor = texto.trim().replace(/^R\$\s*/i, '');
  if (!/^(?:\d{1,3}(?:\.\d{3})+(?:,\d{1,2})?|\d+(?:[.,]\d{1,2})?)$/.test(valor)) return null;
  const n = Number(valor.includes(',') || /\.\d{3}$/.test(valor) ? valor.replace(/\./g, '').replace(',', '.') : valor);
  return n > 0 && Number.isSafeInteger(Math.round(n * 100)) ? n : null;
}
