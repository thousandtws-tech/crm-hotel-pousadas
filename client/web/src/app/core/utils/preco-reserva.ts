export interface DiariaInformada {
  data: string;
  valor: string | number;
}

/** Dinheiro vindo da API é decimal em BRL. Não derive diárias pela média. */
export function centavos(valor: unknown): number | null {
  if (typeof valor !== 'string' && typeof valor !== 'number') return null;
  const m = /^(\d+)(?:\.(\d{1,2}))?$/.exec(String(valor));
  if (!m) return null;
  const n = Number(m[1]) * 100 + Number((m[2] ?? '').padEnd(2, '0'));
  return Number.isSafeInteger(n) ? n : null;
}
