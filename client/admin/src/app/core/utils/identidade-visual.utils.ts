export const NOME_PADRAO = 'Pousada Espírito do Mar';
export const LOGO_PADRAO = 'logo.svg';
export const CORES_PADRAO = { primaria: '#054054', secundaria: '#1a6f8a', destaque: '#efc372' };
export const COR_HEX = /^#[0-9a-f]{6}$/i;

export const ESTILO_ICONES = {
  preenchimento_icones: 0,
  peso_icones: 400,
  grau_icones: 0,
  tamanho_optico_icones: 24,
};

export const CORES_APARENCIA = {
  cor_icones: '--icon-color',
  cor_icones_menu: '--icon-nav-color',
  fundo_cartoes: '--card-custom-tint',
  borda_cartoes: '--card-custom-border',
  grafico_primaria: '--pms-chart-primary',
} as const;

function luminancia(cor: string): number {
  const canais = [1, 3, 5].map((posicao) => {
    const canal = Number.parseInt(cor.slice(posicao, posicao + 2), 16) / 255;
    return canal <= 0.04045 ? canal / 12.92 : ((canal + 0.055) / 1.055) ** 2.4;
  });
  return canais[0] * 0.2126 + canais[1] * 0.7152 + canais[2] * 0.0722;
}

export function contrasteComBranco(cor: string): number {
  return 1.05 / (luminancia(cor) + 0.05);
}

export function corLegivelDoIcone(cor: string, fundo: string, tomSeguro: '#000000' | '#ffffff'): string {
  const base = luminancia(fundo);
  const origem = [1, 3, 5].map((i) => Number.parseInt(cor.slice(i, i + 2), 16));
  const destino = tomSeguro === '#ffffff' ? 255 : 0;
  for (let etapa = 0; etapa <= 10; etapa++) {
    const mistura = etapa / 10;
    const candidata = '#' + origem.map((canal) =>
      Math.round(canal + (destino - canal) * mistura).toString(16).padStart(2, '0'),
    ).join('');
    const tinta = luminancia(candidata);
    const contraste = tomSeguro === '#ffffff'
      ? (tinta + 0.05) / (base + 0.05)
      : (base + 0.05) / (tinta + 0.05);
    if (contraste >= 3) {
      return candidata;
    }
  }
  return tomSeguro;
}

export function textoSobreCor(cor: string): string {
  return contrasteComBranco(cor) >= 4.5 ? '#fff' : '#000';
}
