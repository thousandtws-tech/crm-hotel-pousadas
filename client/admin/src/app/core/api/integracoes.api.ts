// Cliente HTTP das integrações — catálogo (provedor × ambiente), credenciais
// write-only, habilitação, teste ao vivo, padrão por escopo e eventos de
// webhook. Rotas admin-only no backend; a UI já passa pelo adminGuard.
// Z-API (categoria 'comunicacao') tem ações próprias — sempre `producao`.

import { Observable } from 'rxjs';
import { Service } from '@angular/core';
import * as M from '@core/models';
import { ApiHttp } from './api-http';

@Service()
export class IntegracoesApi extends ApiHttp {
  /** Catálogo completo — inclui pares ainda não configurados. */
  listar() {
    return this.get<M.IntegracaoView[]>('/integracoes');
  }

  buscar(provedor: M.ProvedorIntegracao, ambiente: M.AmbienteIntegracao) {
    return this.get<M.IntegracaoView>(`/integracoes/${provedor}/${ambiente}`);
  }

  /** `segredos`: campo presente substitui, `""` remove, ausente mantém. */
  salvar(provedor: M.ProvedorIntegracao, ambiente: M.AmbienteIntegracao, input: M.IntegracaoInput) {
    return this.put<M.IntegracaoView>(`/integracoes/${provedor}/${ambiente}`, input);
  }

  habilitacao(provedor: M.ProvedorIntegracao, ambiente: M.AmbienteIntegracao, habilitado: boolean) {
    return this.patch<M.IntegracaoView>(`/integracoes/${provedor}/${ambiente}/habilitacao`, {
      habilitado,
    });
  }

  testar(provedor: M.ProvedorIntegracao, ambiente: M.AmbienteIntegracao) {
    return this.post<M.TesteIntegracao>(`/integracoes/${provedor}/${ambiente}/testar`, {});
  }

  /** Define o par como padrão do escopo — site (pagamento) ou whatsapp (204). */
  definirPadrao(provedor: M.ProvedorIntegracao, ambiente: M.AmbienteIntegracao) {
    return this.put<null>(`/integracoes/${provedor}/${ambiente}/padrao`, {});
  }

  /** Últimos 50 eventos de webhook recebidos pelo par. */
  eventos(provedor: M.ProvedorIntegracao, ambiente: M.AmbienteIntegracao) {
    return this.get<M.EventoIntegracaoView[]>(`/integracoes/${provedor}/${ambiente}/eventos`);
  }

  // -----------------------------------------------------------------------
  // Z-API — operações da instância; `ambiente` deve ser 'producao'.
  // -----------------------------------------------------------------------

  /** QR Code de pareamento — imagem base64 ou fluxo assistido. */
  qrCode(ambiente: M.AmbienteIntegracao) {
    return this.post<M.ZapiQrCode>(`/integracoes/zapi/${ambiente}/qr-code`, {});
  }

  /** Registra os callbacks da instância na URL pública do provedor. */
  configurarWebhooks(ambiente: M.AmbienteIntegracao) {
    return this.post<M.ZapiWebhooksResultado>(`/integracoes/zapi/${ambiente}/webhooks`, {});
  }

  /** Mensagem de teste única — destinatário explícito, sem retry. */
  enviarTeste(ambiente: M.AmbienteIntegracao, input: M.ZapiTesteInput) {
    return this.post<M.ZapiTesteResultado>(`/integracoes/zapi/${ambiente}/teste-msg`, input);
  }

  /** Logout remoto da sessão (204) — não apaga as credenciais. */
  desconectar(ambiente: M.AmbienteIntegracao) {
    return this.post<null>(`/integracoes/zapi/${ambiente}/desconectar`, {});
  }

  // -----------------------------------------------------------------------
  // Infobip — SMS transacional; `ambiente` deve ser 'producao'.
  // -----------------------------------------------------------------------

  /** SMS de teste único — destinatário preso à allowlist da config. */
  infobipTeste(ambiente: M.AmbienteIntegracao, input: M.InfobipTesteInput) {
    return this.post<M.InfobipTesteResultado>(`/integracoes/infobip/${ambiente}/teste-msg`, input);
  }

  // -----------------------------------------------------------------------
  // Resend — e-mail transacional; `ambiente` deve ser 'producao'.
  // -----------------------------------------------------------------------

  /** Domínios de envio da conta — status de verificação DNS. */
  resendDominios(ambiente: M.AmbienteIntegracao) {
    return this.get<{ dominios: M.ResendDominio[] }>(`/integracoes/resend/${ambiente}/dominios`);
  }

  /** Registra o webhook assinado (svix) — segredo selado no cofre, nunca sai. */
  resendConfigurarWebhook(ambiente: M.AmbienteIntegracao) {
    return this.post<M.ResendWebhookResultado>(`/integracoes/resend/${ambiente}/webhook`, {});
  }

  /** E-mail de teste único — destinatário preso à allowlist da config. */
  resendTeste(ambiente: M.AmbienteIntegracao, input: M.ResendTesteInput) {
    return this.post<M.ResendTesteResultado>(`/integracoes/resend/${ambiente}/teste-msg`, input);
  }

  // -----------------------------------------------------------------------
  // Google Hub — catálogo dos 16 conectores + OAuth 2.0 (só produção).
  // -----------------------------------------------------------------------

  /** Estado real da conexão + catálogo (conector nunca "autorizado" sem scope). */
  googleConectores() {
    return this.get<M.GoogleHubView>('/integracoes/google/conectores');
  }

  /** Início do Authorization Code Flow — devolve a URL de consent do Google. */
  googleOauthIniciar(input: M.GoogleOauthIniciarInput) {
    return this.post<{ url: string }>('/integracoes/google/oauth/iniciar', input);
  }

  /** Revoga no Google e apaga os tokens do cofre (204). */
  googleDesconectar() {
    return this.post<null>('/integracoes/google/oauth/desconectar', {});
  }

  // ---- Adapters de Produtividade — resposta é o JSON nativo da API Google.
  // Tipagem solta de propósito: o Hub exibe os campos que a API devolve.

  /** People API — `q` vazio lista conexões; preenchido usa searchContacts. */
  googleContatos(q?: string) {
    return this.get<Record<string, unknown>>('/integracoes/google/contacts', {
      q: q ?? '',
    });
  }

  googleDrive(q?: string) {
    return this.get<Record<string, unknown>>('/integracoes/google/drive', {
      q: q ?? '',
    });
  }

  googleValores(id: string, range: string) {
    return this.get<{ values?: string[][] }>('/integracoes/google/planilhas/valores', { id, range });
  }

  googlePlanilhas() {
    return this.get<Record<string, unknown>>('/integracoes/google/planilhas');
  }

  googleAgendas() {
    return this.get<Record<string, unknown>>('/integracoes/google/agendas');
  }

  googleEventos(cal = 'primary', de = '', ate = '') {
    return this.get<Record<string, unknown>>('/integracoes/google/eventos', {
      cal,
      de,
      ate,
    });
  }

  googleDocumentos() {
    return this.get<Record<string, unknown>>('/integracoes/google/documentos');
  }

  // -----------------------------------------------------------------------
  // Spedy — configuração da empresa/município/webhook (categoria 'fiscal').
  // -----------------------------------------------------------------------

  /** Consulta/vincula a empresa da X-Api-Key configurada. */
  spedyEmpresa(ambiente: M.AmbienteIntegracao) {
    return this.post<M.SpedyEmpresa>(`/integracoes/spedy/${ambiente}/empresa`, {});
  }

  /** Provedores e obrigatoriedades do município de emissão (código IBGE). */
  spedyMunicipio(ambiente: M.AmbienteIntegracao, ibge: string) {
    return this.get<M.SpedyMunicipioSettings>(`/integracoes/spedy/${ambiente}/municipio/${ibge}`);
  }

  /** Settings fiscais atuais da empresa remota. */
  spedySettings(ambiente: M.AmbienteIntegracao) {
    return this.get<M.SpedyEmpresaSettings>(`/integracoes/spedy/${ambiente}/settings`);
  }

  /** Registra o webhook na empresa remota — devolve a URL configurada. */
  spedyConfigurarWebhook(ambiente: M.AmbienteIntegracao) {
    return this.post<{ webhook_url: string }>(`/integracoes/spedy/${ambiente}/webhook`, {});
  }

  // -- Channex (distribuição) ---------------------------------------------

  distPropriedades(ambiente: M.AmbienteIntegracao) {
    return this.get<{ data: M.ChannexPropriedade[] }>(`/distribuicao/${ambiente}/propriedades`);
  }

  distVincular(ambiente: M.AmbienteIntegracao, property_id: string) {
    return this.post<null>(`/distribuicao/${ambiente}/propriedade`, { property_id });
  }

  distOpcoes(ambiente: M.AmbienteIntegracao) {
    return this.get<{ data: M.DistOpcoes }>(`/distribuicao/${ambiente}/opcoes`);
  }

  distMapear(
    ambiente: M.AmbienteIntegracao,
    idacomodacao: number,
    room_type_id: string,
    rate_plan_id: string,
  ) {
    return this.post<null>(`/distribuicao/${ambiente}/mapeamentos`, {
      idacomodacao,
      room_type_id,
      rate_plan_id,
    });
  }

  distDesmapear(ambiente: M.AmbienteIntegracao, id: number) {
    return this.del<null>(`/distribuicao/${ambiente}/mapeamentos/${id}`);
  }

  distSincronizar(ambiente: M.AmbienteIntegracao, inicio: string, fim: string) {
    return this.post<{ enfileirados: number }>(`/distribuicao/${ambiente}/sincronizar`, {
      inicio,
      fim,
    });
  }

  distReconciliar(ambiente: M.AmbienteIntegracao) {
    return this.post<{ enfileirados: number }>(`/distribuicao/${ambiente}/reconciliar`, {});
  }

  distPausar(ambiente: M.AmbienteIntegracao, pausada: boolean) {
    return this.post<null>(`/distribuicao/${ambiente}/publicacao`, { pausada });
  }

  distRevisoes(ambiente: M.AmbienteIntegracao) {
    return this.get<{ data: M.DistRevisao[] }>(`/distribuicao/${ambiente}/revisoes`);
  }

  distPendencias(ambiente: M.AmbienteIntegracao) {
    return this.get<{ data: M.DistPendencia[] }>(`/distribuicao/${ambiente}/pendencias`);
  }

  distResolverPendencia(ambiente: M.AmbienteIntegracao, id: number) {
    return this.post<null>(`/distribuicao/${ambiente}/pendencias/${id}/resolver`, {});
  }

  distReprocessar(ambiente: M.AmbienteIntegracao, revision_id: string) {
    return this.post<null>(`/distribuicao/${ambiente}/revisoes/${revision_id}/reprocessar`, {});
  }

  distResumo(ambiente: M.AmbienteIntegracao) {
    return this.get<{ data: M.DistResumo }>(`/distribuicao/${ambiente}/resumo`);
  }

  distRegistrarWebhook(ambiente: M.AmbienteIntegracao) {
    return this.post<{ webhook_url: string }>(`/distribuicao/${ambiente}/webhook`, {});
  }

  // ------------------------------------------------------------------
  // AI Integration Hub — Model Registry, telemetria e geração (admin).
  // ------------------------------------------------------------------

  /** GET /ia/modelos — registry persistido, opcional por provedor. */
  iaModelos(provedor?: 'openai' | 'anthropic' | 'xai' | 'muse') {
    return this.get<M.IaModelo[]>('/ia/modelos', provedor ? { provedor } : {});
  }

  /** POST /ia/modelos/{provedor}/sincronizar — GET /models real → registry. */
  iaSincronizar(provedor: 'openai' | 'anthropic' | 'xai' | 'muse') {
    return this.post<M.IaSincronizacao>(`/ia/modelos/${provedor}/sincronizar`, {});
  }

  /** PATCH /ia/modelos/{id}/custo — preço/1M tokens editado pelo admin. */
  iaCusto(id: number, input: M.IaCustoInput) {
    return this.patch<{ ok: boolean }>(`/ia/modelos/${id}/custo`, input);
  }

  /** POST /ia/gerar — geração universal com telemetria no backend. */
  iaGerar(input: M.IaGerarInput) {
    return this.post<M.IaGeracao>('/ia/gerar', input);
  }

  /** GET /ia/uso/resumo — consumo agregado por provedor na janela. */
  iaResumo(dias = 30) {
    return this.get<M.IaUsoResumo[]>('/ia/uso/resumo', { dias });
  }

  // ---- Fase 2 — Agent Runtime -------------------------------------------

  /** GET /ia/agentes — agentes configurados (inclui inativos). */
  iaAgentes() {
    return this.get<M.IaAgente[]>('/ia/agentes');
  }

  /** POST /ia/agentes — cria agente com allowlist de tools + política. */
  iaAgenteCriar(input: M.IaAgenteInput) {
    return this.post<M.IaAgente>('/ia/agentes', input);
  }

  /** PATCH /ia/agentes/{id} — edição (instruções/tools/política). */
  iaAgenteAtualizar(id: number, input: M.IaAgenteInput) {
    return this.patch<M.IaAgente>(`/ia/agentes/${id}`, input);
  }

  /** PATCH /ia/agentes/{id}/ativacao — liga/desliga o agente. */
  iaAgenteAtivacao(id: number, ativo: boolean) {
    return this.patch<M.IaAgente>(`/ia/agentes/${id}/ativacao`, { ativo });
  }

  /** GET /ia/tools — catálogo do Tool Registry (schemas + risco). */
  iaTools() {
    return this.get<M.IaToolCatalogo[]>('/ia/tools');
  }

  /** POST /ia/agentes/{id}/executar — mensagem → loop do runtime. */
  iaExecutar(id: number, mensagem: string, idconversa?: number) {
    return this.post<M.IaExecucaoView>(`/ia/agentes/${id}/executar`, { mensagem, idconversa });
  }

  /** GET /ia/execucoes — histórico (filtros opcionais agente/automação). */
  iaExecucoes(idagente?: number, idautomacao?: number) {
    const q: Record<string, number> = {};
    if (idagente) q['agente'] = idagente;
    if (idautomacao) q['automacao'] = idautomacao;
    return this.get<M.IaExecucao[]>('/ia/execucoes', q);
  }

  /** GET /ia/execucoes/{id} — execução + tool calls + aprovação pendente. */
  iaExecucao(id: number) {
    return this.get<M.IaExecucaoView>(`/ia/execucoes/${id}`);
  }

  /** GET /ia/aprovacoes?status=pendente — central de aprovações. */
  iaAprovacoes(status = 'pendente') {
    return this.get<M.IaAprovacao[]>('/ia/aprovacoes', { status });
  }

  /** POST /ia/aprovacoes/{id}/decidir — aprova/recusa e retoma o loop. */
  iaDecidir(id: number, input: M.IaDecisaoInput) {
    return this.post<M.IaExecucaoView>(`/ia/aprovacoes/${id}/decidir`, input);
  }

  /** GET /ia/conversas — threads do funcionário logado. */
  iaConversas() {
    return this.get<M.IaConversa[]>('/ia/conversas');
  }

  /** GET /ia/conversas/{id}/mensagens — histórico da thread. */
  iaMensagens(id: number) {
    return this.get<M.IaMensagem[]>(`/ia/conversas/${id}/mensagens`);
  }

  // ---- Fase 3 — Automation Engine ------------------------------------------

  /** GET /ia/automacoes — automações (ativas e inativas). */
  iaAutomacoes() {
    return this.get<M.IaAutomacao[]>('/ia/automacoes');
  }

  /** POST /ia/automacoes — cria (agente + gatilho + instrução). */
  iaAutomacaoCriar(input: M.IaAutomacaoInput) {
    return this.post<unknown>('/ia/automacoes', input);
  }

  /** PATCH /ia/automacoes/{id} — update completo (recalcula próxima). */
  iaAutomacaoAtualizar(id: number, input: M.IaAutomacaoInput) {
    return this.patch<unknown>(`/ia/automacoes/${id}`, input);
  }

  /** PATCH /ia/automacoes/{id}/ativacao — liga/desliga a agenda. */
  iaAutomacaoAtivacao(id: number, ativo: boolean) {
    return this.patch<{ ok: boolean }>(`/ia/automacoes/${id}/ativacao`, { ativo });
  }

  /** POST /ia/automacoes/{id}/disparar — roda agora, fora da agenda. */
  iaAutomacaoDisparar(id: number) {
    return this.post<M.IaExecucaoView>(`/ia/automacoes/${id}/disparar`, {});
  }

  /**
   * POST /ia/agentes/{id}/executar_stream — SSE (fetch+reader; o
   * interceptor de auth não cobre fetch, então o Bearer vai explícito).
   * Cada `data:` vira um IaEvento: gerando → tool_inicio/tool_fim → final.
   */
  iaExecutarStream(
    id: number,
    mensagem: string,
    idconversa?: number,
  ): Observable<M.IaEvento> {
    return new Observable<M.IaEvento>((obs) => {
      const ctrl = new AbortController();
      fetch(`${this.base}/ia/agentes/${id}/executar_stream`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${localStorage.getItem('clarituz.access') ?? ''}`,
        },
        body: JSON.stringify({ mensagem, idconversa }),
        signal: ctrl.signal,
      })
        .then(async (res) => {
          if (!res.ok || !res.body) {
            obs.error(new Error(`execucao_stream: HTTP ${res.status}`));
            return;
          }
          const reader = res.body.getReader();
          const dec = new TextDecoder();
          let buf = '';
          for (;;) {
            const { done, value } = await reader.read();
            if (done) break;
            buf += dec.decode(value, { stream: true });
            const nl = String.fromCharCode(10);
            let i: number;
            while ((i = buf.indexOf(nl + nl)) >= 0) {
              const frame = buf.slice(0, i);
              buf = buf.slice(i + 2);
              for (const line of frame.split(nl)) {
                if (line.startsWith('data:')) {
                  try {
                    obs.next(JSON.parse(line.slice(5)) as M.IaEvento);
                  } catch {
                    // keep-alive "ping" — ignora
                  }
                }
              }
            }
          }
          obs.complete();
        })
        .catch((e: unknown) => obs.error(e));
      return () => ctrl.abort();
    });
  }

  // ---- Fase 4 — base de conhecimento ----------------------------------------

  /** GET /ia/conhecimento — documentos da base. */
  iaDocumentos() {
    return this.get<M.IaDocumento[]>('/ia/conhecimento');
  }

  /** POST /ia/conhecimento — cria documento (título + conteúdo). */
  iaDocumentoCriar(input: M.IaDocumentoInput) {
    return this.post<unknown>('/ia/conhecimento', input);
  }

  /** PATCH /ia/conhecimento/{id} — edita e reindexa o FTS. */
  iaDocumentoAtualizar(id: number, input: M.IaDocumentoInput) {
    return this.patch<unknown>(`/ia/conhecimento/${id}`, input);
  }

  /** PATCH /ia/conhecimento/{id}/ativacao — inclui/remove da busca. */
  iaDocumentoAtivacao(id: number, ativo: boolean) {
    return this.patch<unknown>(`/ia/conhecimento/${id}/ativacao`, { ativo });
  }

  /** GET /ia/conhecimento/buscar?q= — teste do FTS no painel. */
  iaConhecimentoBuscar(q: string) {
    return this.get<M.IaDocumentoHit[]>('/ia/conhecimento/buscar', { q });
  }
}
