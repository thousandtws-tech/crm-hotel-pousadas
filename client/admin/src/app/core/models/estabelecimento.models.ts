// Contratos do domínio estabelecimento (extraído de api.models.ts).

export interface AparenciaInterface {
  cor_icones: string | null;
  cor_icones_menu: string | null;
  preenchimento_icones: number | null;
  peso_icones: number | null;
  grau_icones: number | null;
  tamanho_optico_icones: number | null;
  grafico_primaria: string | null;
  grafico_secundaria: string | null;
  grafico_terciaria: string | null;
  fundo_cartoes: string | null;
  borda_cartoes: string | null;
}

export interface IdentidadeVisual {
  nome: string | null;
  primaria: string | null;
  secundaria: string | null;
  destaque: string | null;
  version: number;
  logo_versao: number | null;
  icone_versao?: number | null;
  aparencia?: AparenciaInterface;
}

export interface IdentidadeVisualInput extends Omit<IdentidadeVisual, 'logo_versao' | 'icone_versao'> {
  logo?: { mime: string; conteudo: string };
  restaurar_logo?: boolean;
  icone?: { mime: string; conteudo: string };
  remover_icone?: boolean;
}

export interface Estabelecimento {
  id: number;
  cnpj: string | null;
  razao_social: string | null;
  site: string | null;
  impressora_ip?: string | null;
  impressora_porta?: number;
  impressora_ativa?: boolean;
  email: string | null;
  telefone: string | null;
  celular: string | null;
  taxa_early?: number;
  taxa_late?: number;
  wifi_nome?: string | null;
  wifi_senha?: string | null;
  horario_checkin?: string | null;
  horario_checkout?: string | null;
  horario_cafe?: string | null;
  info_servicos?: string | null;
  cadastur?: string | null;
  politica_cancelamento?: unknown;
  retencao_dados_anos?: number;
  dpo_email?: string | null;
  google_review_url?: string | null;
  pix_chave?: string | null;
  pix_tipo?: string | null;
  pix_beneficiario?: string | null;
  pix_banco?: string | null;
  pagamento_recepcao_ativo?: boolean | null;
  pagamento_recepcao_msg?: string | null;
  fnrh_assinatura?: boolean;
  temporada_alta?: JanelaTemporada[] | null;
  version?: number;
}

/** Janela [inicio, fim) de alta temporada — bloqueia early/late no site. */
export interface JanelaTemporada {
  inicio: string;
  fim: string;
  rotulo?: string;
}

export interface EnderecoEstabelecimento {
  id: number;
  logradouro: string | null;
  numero: string | null;
  complemento: string | null;
  bairro: string | null;
  cidade: string | null;
  cep: string | null;
  version?: number;
}

// -- LGPD ----------------------------------------------------------------------

export interface Impressora {
  id: number;
  nome: string;
  setor: string;
  ip: string;
  porta: number;
  ativa: boolean;
  /** Impressora padrão de comprovantes. */
  padrao: boolean;
  /** Impressora dedicada a etiquetas de produto. */
  etiqueta: boolean;
  version: number;
  criado_em: string;
}

export interface ImpressoraDescoberta {
  id: number;
  tipo: 'rede' | 'usb';
  endereco: string;
  porta: number | null;
  modelo: string | null;
  origem: string;
  status: 'pendente' | 'registrada' | 'ignorada';
  impressora_id: number | null;
  visto_em: string;
}

// ---- Pagamentos online (Stripe) -------------------------------------------

/** Pix de recebimento direto — copia-e-cola BR Code + QR pronto para exibição. */
export interface PixEstabelecimento {
  chave: string;
  beneficiario: string;
  copia_cola: string;
  qr_svg: string;
}
