// Rótulos PT-BR e catálogo estático dos campos de credencial por provedor.
// Os valores são WRITE-ONLY — a API só diz se cada campo está configurado.

import type {
  AmbienteIntegracao,
  CategoriaIntegracao,
  EstadoIntegracao,
  IntegracaoView,
  ProvedorIntegracao,
  ZapiSessao,
} from '@core/models/integracoes.models';

export const ORDEM_PROVEDOR: ProvedorIntegracao[] = [
  'stripe',
  'pagbank',
  'mercadopago',
  'zapi',
  'infobip',
  'resend',
  'spedy',
  'didit',
  'channex',
  'serpro',
  'google',
  'openai',
  'anthropic',
  'xai',
  'muse',
];
export const ORDEM_AMBIENTE: AmbienteIntegracao[] = ['producao', 'teste'];

export const ROTULO_PROVEDOR: Record<ProvedorIntegracao, string> = {
  stripe: 'Stripe',
  pagbank: 'PagBank',
  mercadopago: 'Mercado Pago',
  zapi: 'Z-API',
  infobip: 'Infobip',
  resend: 'Resend · E-mail',
  spedy: 'Spedy',
  didit: 'Didit',
  channex: 'Channex',
  serpro: 'SERPRO · FNRH',
  google: 'Google · Hub',
  openai: 'OpenAI',
  anthropic: 'Anthropic Claude',
  xai: 'xAI Grok',
  muse: 'Muse AI (Meta)',
};

export const ROTULO_AMBIENTE: Record<AmbienteIntegracao, string> = {
  producao: 'Produção',
  teste: 'Teste (sandbox)',
};

/** Agrupamento do catálogo — pagamentos primeiro, comunicação depois. */
export const ORDEM_CATEGORIA: CategoriaIntegracao[] = [
  'pagamento',
  'comunicacao',
  'fiscal',
  'seguranca',
  'distribuicao',
  'governo',
  'google',
  'ia',
];

export const ROTULO_CATEGORIA: Record<CategoriaIntegracao, string> = {
  pagamento: 'Pagamentos',
  comunicacao: 'Comunicação',
  fiscal: 'Fiscal',
  seguranca: 'Segurança',
  distribuicao: 'Distribuição',
  governo: 'Governo',
  google: 'Google',
  ia: 'Inteligência Artificial',
};

/** Categoria estática por provedor — igual à regra do backend. */
export const CATEGORIA_PROVEDOR: Record<ProvedorIntegracao, CategoriaIntegracao> = {
  stripe: 'pagamento',
  pagbank: 'pagamento',
  mercadopago: 'pagamento',
  zapi: 'comunicacao',
  infobip: 'comunicacao',
  resend: 'comunicacao',
  spedy: 'fiscal',
  didit: 'seguranca',
  channex: 'distribuicao',
  serpro: 'governo',
  google: 'google',
  openai: 'ia',
  anthropic: 'ia',
  xai: 'ia',
  muse: 'ia',
};

/** estado → rótulo + variante de pill (semântica, sem cor arbitrária). */
export const ESTADO: Record<EstadoIntegracao, { rotulo: string; pill: string }> = {
  ativa: { rotulo: 'Ativa', pill: 'pill-ok' },
  pendente: { rotulo: 'Pendente', pill: 'pill-warn' },
  falha: { rotulo: 'Falha na verificação', pill: 'pill-erro' },
  desativada: { rotulo: 'Desativada', pill: 'pill-off' },
  gerenciado_pelo_ambiente: {
    rotulo: 'Gerenciada pelo ambiente',
    pill: 'pill-info',
  },
  nao_configurada: { rotulo: 'Não configurada', pill: 'pill-off' },
};

export const ROTULO_EVENTO: Record<string, { rotulo: string; pill: string }> = {
  recebido: { rotulo: 'Recebido', pill: 'pill-info' },
  processado: { rotulo: 'Processado', pill: 'pill-ok' },
  falhou: { rotulo: 'Falhou', pill: 'pill-erro' },
  ignorado: { rotulo: 'Ignorado', pill: 'pill-off' },
};

/** Tipos de callback da Z-API (`event_type` dos eventos) → rótulo amigável. */
export const ROTULO_EVENTO_ZAPI: Record<string, string> = {
  ReceivedCallback: 'Mensagem recebida',
  DeliveryCallback: 'Entrega confirmada',
  MessageStatusCallback: 'Status da mensagem',
  ConnectedCallback: 'Sessão conectada',
  DisconnectedCallback: 'Sessão desconectada',
};

export interface CampoCredencial {
  nome: string;
  rotulo: string;
  /** segredo → type=password + nunca exibido; público → texto normal. */
  segredo: boolean;
  obrigatorio?: boolean;
  dica?: string;
  placeholder?: string;
}

/** Campos de credencial por provedor — catálogo estático, valores write-only. */
export const CAMPOS_POR_PROVEDOR: Record<ProvedorIntegracao, CampoCredencial[]> = {
  stripe: [
    {
      nome: 'secret_key',
      rotulo: 'Secret key',
      segredo: true,
      obrigatorio: true,
      placeholder: 'sk_live_…',
    },
    {
      nome: 'webhook_secret',
      rotulo: 'Webhook signing secret',
      segredo: true,
      dica: 'Obrigatório para receber eventos via webhook',
      placeholder: 'whsec_…',
    },
    {
      nome: 'public_key',
      rotulo: 'Publishable key',
      segredo: false,
      placeholder: 'pk_live_…',
    },
  ],
  pagbank: [
    {
      nome: 'access_token',
      rotulo: 'Access token',
      segredo: true,
      obrigatorio: true,
    },
    {
      nome: 'authenticity_token',
      rotulo: 'Authenticity token',
      segredo: true,
      dica: 'Validação da assinatura dos webhooks',
    },
  ],
  mercadopago: [
    {
      nome: 'access_token',
      rotulo: 'Access token',
      segredo: true,
      obrigatorio: true,
      placeholder: 'APP_USR-…',
    },
    {
      nome: 'webhook_secret',
      rotulo: 'Webhook secret',
      segredo: true,
      dica: 'Obrigatório para receber eventos via webhook',
    },
    {
      nome: 'public_key',
      rotulo: 'Public key',
      segredo: false,
      placeholder: 'APP_USR-…',
    },
  ],
  // Didit: sk_test_/sk_live_ (x-api-key) — gerada em business.didit.me;
  // `webhook_secret` (secret_shared_key) é capturado ao registrar o webhook.
  didit: [
    {
      nome: 'api_key',
      rotulo: 'API key',
      segredo: true,
      obrigatorio: true,
      dica: 'Chave do aplicativo no console Didit — Developers → API keys',
      placeholder: 'sk_live_… / sk_test_…',
    },
    {
      nome: 'webhook_secret',
      rotulo: 'Webhook signing secret',
      segredo: true,
      dica: 'secret_shared_key do destino — capturada ao registrar o webhook',
    },
  ],
  // `webhook_segredo` não aparece aqui: o backend o gera automaticamente
  // na primeira gravação — a tela dedicada o exibe como somente-leitura.
  zapi: [
    {
      nome: 'instance_token',
      rotulo: 'Instance token',
      segredo: true,
      obrigatorio: true,
      dica: 'Token da instância no painel Z-API',
    },
    {
      nome: 'client_token',
      rotulo: 'Client token',
      segredo: true,
      obrigatorio: true,
      dica: 'Token de segurança da conta (Client-Token)',
    },
  ],
  // Infobip: App API key da conta. `webhook_secret` não aparece aqui —
  // o backend o gera na 1ª gravação e compõe o path do DLR.
  infobip: [
    {
      nome: 'api_key',
      rotulo: 'API key',
      segredo: true,
      obrigatorio: true,
      dica: 'Chave da conta — Settings → API keys (escopo SMS)',
    },
    {
      nome: 'webhook_secret',
      rotulo: 'Webhook signing secret',
      segredo: true,
      dica: 'Gerado automaticamente na 1ª gravação — autentica o DLR no path',
    },
  ],
  // Resend: re_... da conta (resend.com → API Keys). `webhook_secret`
  // (whsec_.../svix) é preenchido automaticamente pelo botão "Configurar
  // webhook" — a Resend só devolve o signing_secret na criação.
  resend: [
    {
      nome: 'api_key',
      rotulo: 'API key',
      segredo: true,
      obrigatorio: true,
      dica: 'Chave da conta — resend.com → API Keys (permissão Sending access)',
      placeholder: 're_…',
    },
    {
      nome: 'webhook_secret',
      rotulo: 'Webhook signing secret',
      segredo: true,
      dica: 'Preenchido automaticamente por "Configurar webhook" — valida a assinatura svix',
      placeholder: 'whsec_…',
    },
  ],
  // Google: credenciais do OAuth Client (console.cloud.google.com →
  // Credentials). `refresh_token` é capturado pelo callback OAuth — nunca
  // digitado à mão.
  google: [
    {
      nome: 'client_id',
      rotulo: 'OAuth Client ID',
      segredo: false,
      obrigatorio: true,
      dica: 'Google Cloud → Credentials → OAuth 2.0 Client ID (Web application)',
      placeholder: 'xxxxx.apps.googleusercontent.com',
    },
    {
      nome: 'client_secret',
      rotulo: 'OAuth Client Secret',
      segredo: true,
      obrigatorio: true,
      dica: 'Mesmo OAuth Client — vai para o cofre cifrado, nunca exposto',
      placeholder: 'GOCSPX-…',
    },
    {
      nome: 'refresh_token',
      rotulo: 'Refresh token',
      segredo: true,
      dica: 'Preenchido automaticamente pelo botão "Conectar" (fluxo OAuth)',
    },
    {
      nome: 'api_key',
      rotulo: 'API Key (Maps Platform)',
      segredo: true,
      dica: 'Chave restrita por API — habilita os conectores Maps/Places/Routes/Geocoding',
      placeholder: 'AIza…',
    },
  ],
  // Spedy: a X-Api-Key é por empresa — gerada no painel Spedy da conta.
  // `webhook_secret` (formato whsec_...) valida a assinatura dos eventos.
  spedy: [
    {
      nome: 'api_key',
      rotulo: 'API key (X-Api-Key)',
      segredo: true,
      obrigatorio: true,
      dica: 'Chave da empresa em Produção ou Sandbox — vinculada a um CNPJ',
    },
    {
      nome: 'webhook_secret',
      rotulo: 'Webhook signing secret',
      segredo: true,
      dica: 'Formato whsec_… — obrigatório para receber eventos de status',
      placeholder: 'whsec_…',
    },
  ],
  // Channex: user-api-key da conta (Settings → API access). O
  // `webhook_secret` é capturado ao registrar o webhook assinado.
  channex: [
    {
      nome: 'api_key',
      rotulo: 'API key (user-api-key)',
      segredo: true,
      obrigatorio: true,
      dica: 'Chave da conta Channex — a chave define se o host é staging ou produção',
    },
    {
      nome: 'webhook_secret',
      rotulo: 'Webhook signing secret',
      segredo: true,
      dica: 'Segredo da signing key — capturado ao registrar o webhook',
    },
  ],
  // SERPRO/FNRH: usuário + senha das "Chaves de API" do portal FNRH
  // (login Gov.br do responsável no Cadastur). `cpf_solicitante` é o CPF
  // desse responsável — vai no header da API e é PII: fica no cofre.
  serpro: [
    {
      nome: 'usuario',
      rotulo: 'Usuário da API',
      segredo: true,
      obrigatorio: true,
      dica: 'Gerado no portal FNRH — card "Chave das API\'s" (login Gov.br)',
    },
    {
      nome: 'senha',
      rotulo: 'Senha / token da API',
      segredo: true,
      obrigatorio: true,
      dica: 'Mesmo par gerado junto do usuário no portal FNRH',
    },
    {
      nome: 'cpf_solicitante',
      rotulo: 'CPF do solicitante',
      segredo: true,
      obrigatorio: true,
      placeholder: '000.000.000-00',
      dica: 'CPF do responsável pela FNRH cadastrado no Cadastur',
    },
  ],
  // AI Hub: uma API key por provedor. `modelo_padrao` e `base_url` são
  // config não-secreta — gravados junto no PUT pela página dedicada.
  openai: [
    {
      nome: 'api_key',
      rotulo: 'API key',
      segredo: true,
      obrigatorio: true,
      dica: 'Chave da conta — platform.openai.com → API keys',
      placeholder: 'sk-…',
    },
  ],
  anthropic: [
    {
      nome: 'api_key',
      rotulo: 'API key',
      segredo: true,
      obrigatorio: true,
      dica: 'Chave da conta — console.anthropic.com → API keys',
      placeholder: 'sk-ant-…',
    },
  ],
  xai: [
    {
      nome: 'api_key',
      rotulo: 'API key',
      segredo: true,
      obrigatorio: true,
      dica: 'Chave da conta — console.x.ai → API keys',
      placeholder: 'xai-…',
    },
  ],
  muse: [
    {
      nome: 'api_key',
      rotulo: 'API key',
      segredo: true,
      obrigatorio: true,
      dica: 'Gere a chave no painel da Meta Model API (dev.meta.ai)',
      placeholder: 'Cole a chave da Meta Model API',
    },
  ],
};

export function rotuloProvedor(p: ProvedorIntegracao): string {
  return ROTULO_PROVEDOR[p] ?? p;
}

export function rotuloAmbiente(a: AmbienteIntegracao): string {
  return ROTULO_AMBIENTE[a] ?? a;
}

export function estadoDe(e: EstadoIntegracao): { rotulo: string; pill: string } {
  return ESTADO[e] ?? { rotulo: e, pill: 'pill-off' };
}

// ---------------------------------------------------------------------------
// Z-API — leituras tipadas da `config` não-secreta.
// ---------------------------------------------------------------------------

/** `config.sessao` — null quando a sessão nunca foi observada. */
export function sessaoZapi(i: IntegracaoView): ZapiSessao | null {
  const s = i.config?.['sessao'];
  return s !== null && typeof s === 'object' ? (s as ZapiSessao) : null;
}

/** `config.instance_id` — identificador público da instância. */
export function instanceIdZapi(i: IntegracaoView): string {
  const v = i.config?.['instance_id'];
  return typeof v === 'string' ? v : '';
}

/** `config.webhooks_configurados` — callbacks já registrados na instância. */
export function webhooksConfigurados(i: IntegracaoView): number {
  const v = i.config?.['webhooks_configurados'];
  return typeof v === 'number' ? v : 0;
}

/** Callbacks que "Configurar webhooks" registra — da `capabilities` da API. */
export function callbacksEsperados(i: IntegracaoView): number {
  const v = i.capabilities?.['callbacks'];
  return Array.isArray(v) ? v.length : 5;
}

export function rotuloEventoZapi(tipo: string): string {
  return ROTULO_EVENTO_ZAPI[tipo] ?? tipo;
}
