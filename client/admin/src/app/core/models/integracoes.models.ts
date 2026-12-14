// Integrações — um registro por par (provedor × ambiente), com credenciais
// cifradas no servidor. A API NUNCA devolve valores de segredos:
// `segredos.campos` diz apenas quais campos já estão configurados (write-only).
// Categorias: 'pagamento' (Stripe/PagBank/Mercado Pago ×2 ambientes) e
// 'comunicacao' (Z-API/WhatsApp — só producao).

export type ProvedorIntegracao =
  | 'stripe'
  | 'pagbank'
  | 'mercadopago'
  | 'zapi'
  | 'spedy'
  | 'didit'
  | 'channex'
  | 'infobip'
  | 'serpro'
  | 'resend'
  | 'google'
  | 'openai'
  | 'anthropic'
  | 'xai' | 'muse';

/** @deprecated Alias legado — prefira `ProvedorIntegracao`. */
export type ProvedorPagamento = ProvedorIntegracao;

export type AmbienteIntegracao = 'producao' | 'teste';

/** Grupo operacional do catálogo — vem sempre preenchida pela API. */
export type CategoriaIntegracao =
  | 'pagamento'
  | 'comunicacao'
  | 'fiscal'
  | 'seguranca'
  | 'distribuicao'
  | 'governo'
  | 'google'
  | 'ia';

export type EstadoIntegracao =
  'ativa' | 'pendente' | 'falha' | 'desativada' | 'gerenciado_pelo_ambiente' | 'nao_configurada';

export interface IntegracaoView {
  provedor: ProvedorIntegracao;
  ambiente: AmbienteIntegracao;
  categoria: CategoriaIntegracao;
  estado: EstadoIntegracao;
  habilitado: boolean;
  nome_conta: string | null;
  capabilities: Record<string, unknown>;
  /**
   * Config não-secreta — segura para exibir. Z-API: `instance_id`,
   * `sessao` ({conectado, smartphone_conectado, telefone, verificado_em,
   * desconectado_em}) e `webhooks_configurados`.
   */
  config: Record<string, unknown>;
  /** URL que o provedor deve chamar com eventos — segura para exibir/copiar. */
  webhook_url: string | null;
  /** campo → configurado. Nunca contém valores. */
  segredos: { campos: Record<string, boolean> };
  ultima_verificacao_em: string | null;
  verificacao_status: 'ok' | 'falha' | null;
  verificacao_erro: string | null;
  /** Trava de concorrência otimista — PUT devolve 409 quando defasada. */
  versao: number;
  /** Provedor padrão do escopo — site (pagamento) ou whatsapp (comunicacao). */
  padrao_site: boolean;
}

/**
 * PUT /integracoes/:provedor/:ambiente — `segredos` ausente mantém tudo,
 * campo presente substitui, string vazia remove. `config` faz merge por
 * chave — Z-API aceita apenas `{"instance_id": "…"}`.
 */
export interface IntegracaoInput {
  versao: number;
  segredos?: Record<string, string>;
  nome_conta?: string;
  webhook_url?: string;
  config?: Record<string, unknown>;
}

/** Resposta de POST .../testar — verificação ao vivo das credenciais. */
export interface TesteIntegracao {
  verificacao_status: string;
  nome_conta: string | null;
  mensagem: string;
}

export interface EventoIntegracaoView {
  event_id: string;
  event_type: string;
  /** 'recebido' | 'processado' | 'falhou' | 'ignorado' */
  status: string;
  ultimo_erro: string | null;
  recebido_em: string;
  processado_em: string | null;
}

// ---------------------------------------------------------------------------
// Z-API (categoria 'comunicacao', ambiente 'producao')
// ---------------------------------------------------------------------------

/**
 * Estado da sessão WhatsApp gravado em `config.sessao` — alimentado pelo
 * GET /status e pelos callbacks Connected/Disconnected. Credencial válida
 * e sessão conectada são coisas distintas.
 */
export interface ZapiSessao {
  conectado: boolean;
  smartphone_conectado?: boolean;
  telefone?: string | null;
  verificado_em?: string;
  desconectado_em?: string;
}

/** POST .../zapi/{ambiente}/qr-code — imagem base64 ou fluxo assistido. */
export type ZapiQrCode =
  { tipo: 'imagem'; valor: string } | { tipo: 'assistido'; mensagem: string };

/** POST .../zapi/{ambiente}/webhooks — registra os callbacks da instância. */
export interface ZapiWebhooksResultado {
  callbacks_configurados: number;
}

/** POST .../zapi/{ambiente}/teste-msg — envio único, sem retry automático. */
export interface ZapiTesteInput {
  /** Com DDI+DDD — o backend valida 10–15 dígitos. */
  telefone: string;
  texto?: string;
}

export interface ZapiTesteResultado {
  enviado: boolean;
  id_provedor: string | null;
}

// ---------------------------------------------------------------------------
// Infobip (categoria 'comunicacao', ambiente 'producao') — SMS transacional.
// ---------------------------------------------------------------------------

/**
 * Config não-secreta da integração (`config`):
 * `base_url` (https://xxxx.api.infobip.com), `remetente` (alfanumérico
 * ≤11 ou long code), `limite_segmentos` (1–10), `callback_url` (DLR com
 * segredo no path — exibição segura), `eventos` (toggles por template:
 * reserva_aguardando/confirmada/cancelada), `envio_pausado` (kill
 * switch), `destinatarios_teste` (allowlist do SMS de teste).
 */
export interface InfobipEventos {
  reserva_aguardando?: boolean;
  reserva_confirmada?: boolean;
  reserva_cancelada?: boolean;
}

/** POST .../infobip/{ambiente}/teste-msg — SMS único, allowlist, sem retry. */
export interface InfobipTesteInput {
  /** Com DDI+DDD — o backend valida 10–15 dígitos + allowlist da config. */
  telefone: string;
  texto?: string;
}

export interface InfobipTesteResultado {
  enviado: boolean;
  id_provedor: string | null;
}

// ---------------------------------------------------------------------------
// Resend (categoria 'comunicacao', ambiente 'producao') — e-mail transacional.
//
// `config`: `remetente` (From verificado — ex.: "Pousada <reservas@dominio>"),
// `reply_to` (opcional), `destinatarios_teste` (allowlist do e-mail de teste),
// `webhook_registrado`/`webhook_id`/`webhook_eventos` (gravados quando o
// webhook é registrado pela tela — o `signing_secret` vai direto pro cofre).
// ---------------------------------------------------------------------------

/** Domínio de envio na conta — `GET /integracoes/resend/{ambiente}/dominios`. */
export interface ResendDominio {
  id: string;
  nome: string;
  status: string;
  regiao: string | null;
}

/** POST .../resend/{ambiente}/teste-msg — e-mail único, allowlist, sem retry. */
export interface ResendTesteInput {
  email: string;
  texto?: string;
}

export interface ResendTesteResultado {
  enviado: boolean;
  id_provedor: string | null;
}

/** POST .../resend/{ambiente}/webhook — registra o webhook assinado (svix). */
export interface ResendWebhookResultado {
  webhook_url: string;
}

// ---------------------------------------------------------------------------
// Spedy (categoria 'fiscal') — NFS-e de hospedagem/serviços.
// ---------------------------------------------------------------------------

/** POST .../spedy/{ambiente}/empresa — empresa vinculada à X-Api-Key. */
export interface SpedyEmpresa {
  id: string;
  cnpj: string | null;
  razao_social: string | null;
}

/** GET .../spedy/{ambiente}/settings — settings atuais da empresa remota. */
export type SpedyEmpresaSettings = Record<string, unknown>;

/** GET .../spedy/{ambiente}/municipio/{ibge} — provedores e obrigatoriedades. */
export type SpedyMunicipioSettings = Record<string, unknown>;

/** Status interno do documento — mapeado do `status_remoto`, nunca do POST. */
export type StatusFiscal =
  | 'rascunho'
  | 'enfileirada'
  | 'processando'
  | 'autorizada'
  | 'rejeitada'
  | 'cancelamento_solicitado'
  | 'cancelada'
  | 'falha';

export interface FiscalDocumento {
  id: number;
  idintegracao: number;
  idreserva: number | null;
  modelo: string;
  integration_id: string;
  remote_id: string | null;
  status: StatusFiscal;
  status_remoto: string | null;
  processing_detail: string | null;
  tomador: Record<string, unknown>;
  payload: Record<string, unknown>;
  valor_total: string;
  descricao: string | null;
  competencia: string | null;
  motivo_cancelamento: string | null;
  numero_nota: string | null;
  url_consulta: string | null;
  ultimo_erro: string | null;
  tentativas: number;
  proxima_tentativa: string | null;
  transmitido_em: string | null;
  autorizado_em: string | null;
  cancelado_em: string | null;
  criado_em: string;
  atualizado_em: string;
}

export interface FiscalDocumentoView extends FiscalDocumento {
  reserva: number | null;
}

/** POST .../fiscal/nfse/{ambiente}/reserva/{id}/preparar — prévia para revisão. */
export interface PreparaNfse {
  iddocumento: number;
  tomador: Record<string, unknown>;
  valor_total: string;
  descricao: string;
  competencia: string;
  aviso: string;
  pendencias: string[];
}

export interface PrepararNfseInput {
  tomadorNome?: string;
  tomadorDocumento?: string;
  tomadorEmail?: string;
  competencia?: string;
}

export interface FiscalLista {
  documentos: FiscalDocumento[];
  total: number;
}

// ---------------------------------------------------------------------------
// Didit — verificação de identidade (KYC) de funcionários
// ---------------------------------------------------------------------------

export type StatusVerificacao =
  | 'nao_iniciada' | 'em_andamento' | 'aguardando_usuario' | 'em_revisao'
  | 'reenviada' | 'aprovada' | 'recusada' | 'expirada' | 'abandonada'
  | 'kyc_expirada' | 'desconhecido' | 'sem_verificacao';

/** GET /verificacao/minha — portão de login do funcionário autenticado. */
export interface MinhaVerificacao {
  status: StatusVerificacao;
  rotulo: string;
  url: string | null;
  /** Obrigatório para contadores e conforme a configuração de produção para a equipe. */
  exigido: boolean;
  /** exigido && !aprovada — o guard bloqueia a navegação. */
  bloqueado: boolean;
  /** Nível 1 — pode seguir mesmo bloqueado (bypass de emergência). */
  admin: boolean;
  aprovada: boolean;
  sessao_disponivel?: boolean;
}

/** POST .../sessao — sessão hospedada criada ou reutilizada. */
export interface SessaoVerificacao {
  id: string;
  session_id: string;
  url: string;
  status: StatusVerificacao;
  rotulo: string;
  reutilizada: boolean;
}

export interface VerificacaoFuncionarioStatus {
  status: StatusVerificacao;
  rotulo: string;
  aprovada: boolean;
  terminal: boolean;
  url?: string;
  atualizado_em?: string;
}

export interface VerificacaoIdentidade {
  id: string;
  funcionario_id: number;
  session_id: string;
  url: string;
  status: StatusVerificacao;
  status_remoto: string | null;
  decidido_em: string | null;
  criado_em: string;
  atualizado_em: string;
}

export interface VerificacaoListItem {
  funcionario_nome: string;
  funcionario_nivel: number;
  verificacao: VerificacaoIdentidade;
}

// ---------------------------------------------------------------------------
// Channex (categoria 'distribuicao') — channel manager PMS → OTAs.
// ---------------------------------------------------------------------------

export interface ChannexPropriedade {
  id: string;
  title: string;
  currency: string | null;
  timezone: string | null;
}

export interface ChannexRoomType {
  id: string;
  property_id: string;
  title: string;
  occupancy: number;
  count_of_rooms: number | null;
}

export interface ChannexRatePlan {
  id: string;
  property_id: string;
  room_type_id: string;
  title: string;
  currency: string | null;
}

export interface DistAcomodacao {
  id: number;
  nome: string;
  numero: number;
  capacidade: number;
  valor: string;
}

export interface DistMapa {
  id: number;
  idacomodacao: number;
  acomodacao: string;
  numero: string | null;
  room_type_id: string;
  rate_plan_id: string;
  ativo: boolean;
  atualizado_em: string;
}

export interface DistOpcoes {
  room_types: ChannexRoomType[];
  rate_plans: ChannexRatePlan[];
  acomodacoes: DistAcomodacao[];
  mapeamentos: DistMapa[];
  property_id: string | null;
  publicacao_pausada: boolean;
}

export interface DistRevisao {
  id: number;
  revision_id: string;
  booking_id: string | null;
  ota_name: string | null;
  ota_reservation_code: string | null;
  status: string;
  inserted_at: string | null;
  aplicada: boolean;
  ack: boolean;
  erro: string | null;
  recebido_em: string;
}

export interface DistPendencia {
  id: number;
  tipo: string;
  descricao: string;
  revision_id: string | null;
  resolvida: boolean;
  criado_em: string;
}

export interface DistEnvio {
  id: number;
  tipo: string;
  task_ids: unknown;
  warnings: unknown;
  criado_em: string;
}

export interface DistResumo {
  mapeadas: number;
  sem_mapeamento: number;
  revisoes_pendentes: number;
  revisoes_sem_ack: number;
  pendencias_abertas: number;
  outbox_pendente: number;
  ultima_revisao_em: string | null;
  ultimo_envio_em: string | null;
}

// ---------------------------------------------------------------------------
// Google Hub — catálogo dos 16 conectores + OAuth 2.0 (Identity Core).
// `config`: `client_id`, `conta_email`, `conta_nome`, `scopes_concedidos`,
// `conectado_em`, `token_expira_em`. Segredos: `client_secret`,
// `refresh_token` (capturado no callback), `access_token` (cache),
// `api_key` (Maps Platform — restrita por API).
// ---------------------------------------------------------------------------

/** Um conector do catálogo Google — `autorizado` = scopes concedidos
 * (OAuth) ou api_key configurada (Maps). `implementado` = adapter real. */
export interface GoogleConectorView {
  id: string;
  nome: string;
  grupo: 'marketing' | 'maps' | 'produtividade';
  descricao: string;
  implementado: boolean;
  scopes: string[];
  autorizado: boolean;
}

/** GET /integracoes/google/conectores — estado real da conexão + catálogo. */
export interface GoogleHubView {
  conectado: boolean;
  conta_email: string | null;
  conta_nome: string | null;
  conectado_em: string | null;
  scopes_concedidos: string[];
  api_key_configurada: boolean;
  client_id_configurado: boolean;
  conectores: GoogleConectorView[];
}

/** POST .../google/oauth/iniciar — ids dos conectores a autorizar. */
export interface GoogleOauthIniciarInput {
  conectores: string[];
  retorno: string;
}

// ---------------------------------------------------------------------------
// AI Integration Hub — OpenAI / Anthropic / xAI (categoria 'ia',
// ambiente 'producao'). `config`: `modelo_padrao`, `base_url` (override
// corporativo). Segredo: `api_key` — sempre write-only no cofre.
// ---------------------------------------------------------------------------

/** Linha do Model Registry — populada por POST /ia/modelos/:p/sincronizar. */
export interface IaModelo {
  id: number;
  provedor: string;
  modelo: string;
  nome: string | null;
  capabilities: Record<string, unknown>;
  status: 'disponivel' | 'deprecado' | 'indisponivel';
  custo_entrada_usd_1m: string | null;
  custo_saida_usd_1m: string | null;
  primeiro_visto_em: string;
  ultimo_visto_em: string;
}

/** POST /ia/modelos/{provedor}/sincronizar — GET /models real no provedor. */
export interface IaSincronizacao {
  sincronizados: number;
  capabilities: Record<string, unknown>;
}

/** PATCH /ia/modelos/{id}/custo — preço/1M tokens editado pelo admin. */
export interface IaCustoInput {
  custo_entrada_usd_1m: string | null;
  custo_saida_usd_1m: string | null;
}

/** POST /ia/gerar — geração universal, com telemetria gravada no backend. */
export interface IaGerarInput {
  provedor: 'openai' | 'anthropic' | 'xai' | 'muse';
  modelo?: string;
  instrucoes?: string;
  mensagens: { papel: string; conteudo: string }[];
  max_tokens?: number;
  temperatura?: number;
  idconversa?: number;
}

export interface IaGeracao {
  provedor: string;
  modelo: string;
  texto: string;
  id_provedor: string | null;
  prompt_tokens: number;
  completion_tokens: number;
  latencia_ms: number;
  finish_reason: string | null;
}

/** GET /ia/uso/resumo — agregado por provedor na janela (painel de consumo). */
export interface IaUsoResumo {
  provedor: string;
  geracoes: number;
  sucesso: number;
  falhas: number;
  prompt_tokens: number;
  completion_tokens: number;
  custo_estimado_usd: string | null;
  latencia_media_ms: number | null;
}

// ---------------------------------------------------------------------------
// Fase 2 — Agent Runtime. `ai_agente`/`ai_execucao`/`ai_tool_call`/
// `ai_aprovacao`. O modelo PROPÕE tool calls; só o backend valida e executa.
// ---------------------------------------------------------------------------

export type IaPolitica = 'nunca' | 'leitura_livre' | 'sempre';

export type IaExecucaoStatus =
  | 'em_andamento'
  | 'aguardando_aprovacao'
  | 'concluida'
  | 'falhou'
  | 'cancelada'
  | 'limite_atingido';

/** Agente configurável — instruções versionadas + allowlist de tools. */
export interface IaAgente {
  id: number;
  nome: string;
  descricao: string;
  objetivo: string;
  provedor: string;
  modelo: string;
  instrucoes: string;
  ferramentas: string[];
  limites: { max_passos?: number; max_tokens?: number; custo_max_usd?: number };
  politica_aprovacao: IaPolitica;
  ativo: boolean;
  versao: number;
  criado_em: string;
  atualizado_em: string;
}

/** POST/PATCH /ia/agentes — `modelo: ''` usa o padrão da integração. */
export interface IaAgenteInput {
  nome: string;
  descricao?: string;
  objetivo?: string;
  provedor: string;
  modelo?: string;
  instrucoes?: string;
  ferramentas?: string[];
  limites?: Record<string, unknown>;
  politica_aprovacao?: IaPolitica;
  ativo?: boolean;
}

/** GET /ia/tools — catálogo do Tool Registry (nome/risco/JSON Schema). */
export interface IaToolCatalogo {
  nome: string;
  descricao: string;
  risco: string;
  schema: Record<string, unknown>;
}

export interface IaExecucao {
  id: number;
  idagente: number;
  idconversa: number | null;
  disparado_por: number | null;
  /** Automation Engine — NULL em execução manual do chat. */
  idautomacao: number | null;
  status: IaExecucaoStatus;
  entrada: string;
  saida: string | null;
  passos: number;
  prompt_tokens: number;
  completion_tokens: number;
  custo_estimado_usd: string;
  erro: string | null;
  criado_em: string;
  concluido_em: string | null;
}

export type IaToolCallStatus = 'proposta' | 'aprovada' | 'executada' | 'recusada' | 'falhou';

/** Tool call auditável — proposta do modelo, validada/executada pelo backend. */
export interface IaToolCall {
  id: number;
  idexecucao: number;
  ferramenta: string;
  argumentos: Record<string, unknown>;
  resultado: unknown;
  status: IaToolCallStatus;
  risco: string;
  erro: string | null;
  criado_em: string;
  executada_em: string | null;
}

/** Resposta de POST /ia/agentes/{id}/executar e GET /ia/execucoes/{id}. */
export interface IaExecucaoView {
  execucao: IaExecucao;
  tool_calls: IaToolCall[];
  aprovacao_pendente: number | null;
}

/** Item da central de aprovações — tool call enriquecida p/ decisão. */
export interface IaAprovacao {
  id: number;
  id_tool_call: number;
  status: 'pendente' | 'aprovada' | 'recusada' | 'expirada';
  decidida_por: number | null;
  decisao_em: string | null;
  motivo: string | null;
  expira_em: string;
  criado_em: string;
  ferramenta: string;
  argumentos: Record<string, unknown>;
}

export interface IaDecisaoInput {
  aprovar: boolean;
  motivo?: string;
}

// ---- Fase 3 — Automation Engine ------------------------------------------
// Agente + gatilho; o worker de 60s reivindica devidas e roda o mesmo
// runtime (tools, limites e aprovações valem igual).

export type IaGatilho = 'intervalo' | 'diaria' | 'manual';

export interface IaAutomacao {
  id: number;
  nome: string;
  descricao: string;
  idagente: number;
  gatilho: IaGatilho;
  config: { intervalo_min?: number; hora?: string };
  instrucao: string;
  notificar: boolean;
  ativo: boolean;
  proxima_execucao_em: string | null;
  ultima_execucao_em: string | null;
  ultimo_status: string | null;
  criado_por: number | null;
  criado_em: string;
  atualizado_em: string;
}

/** POST/PATCH /ia/automacoes — `config` conforme o gatilho escolhido. */
export interface IaAutomacaoInput {
  nome: string;
  descricao?: string;
  idagente: number;
  gatilho: IaGatilho;
  config?: Record<string, unknown>;
  instrucao: string;
  notificar?: boolean;
  ativo?: boolean;
}

export interface IaConversa {
  id: number;
  idfuncionario: number;
  titulo: string;
  provedor: string;
  modelo: string;
  origem: string;
  ativa: boolean;
  criado_em: string;
  atualizado_em: string;
}

export interface IaMensagem {
  id: number;
  idconversa: number;
  papel: string;
  conteudo: string;
  tool_call: { nome?: string; argumentos?: unknown; resultado?: unknown } | null;
  tokens: number | null;
  criado_em: string;
}

// ---- Fase 4 — base de conhecimento (RAG) -----------------------------------
// Documentos internos indexados por FTS em português; a tool
// `conhecimento.buscar` devolve trechos rankeados pro contexto do modelo.

export interface IaDocumento {
  id: number;
  titulo: string;
  origem: 'manual' | 'upload';
  conteudo: string;
  ativo: boolean;
  criado_por: number | null;
  criado_em: string;
  atualizado_em: string;
}

export interface IaDocumentoInput {
  titulo: string;
  conteudo: string;
  ativo?: boolean;
}

export interface IaDocumentoHit {
  id: number;
  titulo: string;
  trecho: string;
  rank: number;
}

// Eventos SSE de POST /ia/agentes/{id}/executar_stream — progresso do loop.
export type IaEvento =
  | { tipo: 'gerando' }
  | { tipo: 'tool_inicio'; nome: string }
  | { tipo: 'tool_fim'; nome: string; status: string }
  | { tipo: 'final'; view: IaExecucaoView }
  | { tipo: 'erro'; erro: string };
