-- 0079: AI Integration Hub — OpenAI, Anthropic Claude e xAI Grok entram
-- como provedores gerenciados no módulo de Integrações (mesmo padrão
-- resend/google: API key no cofre `integracao_segredo`, modelo padrão e
-- metadados na `config` não-secreta).
--
-- Tabelas novas do hub:
--   · ai_modelo    — Model Registry: catálogo observado via listModels,
--                    com capacidades e custo/1M tokens editável pelo admin.
--   · ai_uso       — telemetria por geração: tokens, latência, custo
--                    estimado, sucesso/erro — alimenta o painel de consumo.
--   · ai_conversa / ai_mensagem — persistência de conversas (fundação
--                    para o Agent Runtime / chat corporativo da fase 2).
--   · ai_agente / ai_execucao / ai_tool_call / ai_aprovacao — fundação do
--                    Agent Runtime e da central de aprovações (fases 2–3):
--                    schema único, sem churn de migration depois.

ALTER TABLE integracao DROP CONSTRAINT integracao_provedor_check;
ALTER TABLE integracao ADD CONSTRAINT integracao_provedor_check
  CHECK (provedor IN (
    'stripe', 'pagbank', 'mercadopago', 'zapi', 'spedy', 'didit',
    'channex', 'infobip', 'serpro', 'resend', 'google',
    'openai', 'anthropic', 'xai'
  ));

-- Model Registry — catálogo de modelos observado na conta do provedor.
CREATE TABLE ai_modelo (
    id                 BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    provedor           TEXT NOT NULL CHECK (provedor IN ('openai','anthropic','xai')),
    modelo             TEXT NOT NULL,
    nome               TEXT,
    capabilities       JSONB NOT NULL DEFAULT '{}'::jsonb,
    status             TEXT NOT NULL DEFAULT 'disponivel'
                       CHECK (status IN ('disponivel','deprecado','indisponivel')),
    -- USD por 1M tokens — NULL = custo desconhecido (nunca inventar).
    custo_entrada_usd_1m NUMERIC(12,6),
    custo_saida_usd_1m   NUMERIC(12,6),
    primeiro_visto_em  TIMESTAMPTZ NOT NULL DEFAULT now(),
    ultimo_visto_em    TIMESTAMPTZ NOT NULL DEFAULT now(),
    UNIQUE (provedor, modelo)
);
CREATE INDEX idx_ai_modelo_provedor ON ai_modelo (provedor, status);

-- Conversas — canal corporativo persistente por funcionário.
CREATE TABLE ai_conversa (
    id            BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    idfuncionario BIGINT NOT NULL REFERENCES funcionario(id),
    titulo        TEXT NOT NULL DEFAULT 'Nova conversa',
    provedor      TEXT NOT NULL CHECK (provedor IN ('openai','anthropic','xai')),
    modelo        TEXT NOT NULL,
    origem        TEXT NOT NULL DEFAULT 'chat' CHECK (origem IN ('chat','agente','automacao','api')),
    ativa         BOOLEAN NOT NULL DEFAULT true,
    criado_em     TIMESTAMPTZ NOT NULL DEFAULT now(),
    atualizado_em TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX idx_ai_conversa_func ON ai_conversa (idfuncionario, atualizado_em DESC);

CREATE TABLE ai_mensagem (
    id         BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    idconversa BIGINT NOT NULL REFERENCES ai_conversa(id) ON DELETE CASCADE,
    papel      TEXT NOT NULL CHECK (papel IN ('system','user','assistant','tool')),
    conteudo   TEXT NOT NULL,
    -- payload estruturado da chamada de ferramenta (fase 2) — NULL em texto puro.
    tool_call  JSONB,
    tokens     INTEGER,
    criado_em  TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX idx_ai_mensagem_conversa ON ai_mensagem (idconversa, criado_em);

-- Telemetria de uso — uma linha por geração tentada (sucesso ou erro).
CREATE TABLE ai_uso (
    id                BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    idfuncionario     BIGINT REFERENCES funcionario(id),
    idconversa        BIGINT REFERENCES ai_conversa(id) ON DELETE SET NULL,
    provedor          TEXT NOT NULL CHECK (provedor IN ('openai','anthropic','xai')),
    modelo            TEXT NOT NULL,
    id_provedor       TEXT,          -- response id do provedor (rastreio)
    prompt_tokens     INTEGER NOT NULL DEFAULT 0,
    completion_tokens INTEGER NOT NULL DEFAULT 0,
    latencia_ms       INTEGER NOT NULL DEFAULT 0,
    custo_estimado_usd NUMERIC(12,6),
    sucesso           BOOLEAN NOT NULL,
    erro              TEXT,
    criado_em         TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX idx_ai_uso_janela   ON ai_uso (provedor, criado_em DESC);
CREATE INDEX idx_ai_uso_func     ON ai_uso (idfuncionario, criado_em DESC);
CREATE INDEX idx_ai_uso_conversa ON ai_uso (idconversa) WHERE idconversa IS NOT NULL;

-- Agentes — identidade, instruções versionadas e limites do runtime (fase 2).
CREATE TABLE ai_agente (
    id                 BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    nome               TEXT NOT NULL UNIQUE,
    descricao          TEXT NOT NULL DEFAULT '',
    objetivo           TEXT NOT NULL DEFAULT '',
    provedor           TEXT NOT NULL CHECK (provedor IN ('openai','anthropic','xai')),
    modelo             TEXT NOT NULL,
    instrucoes         TEXT NOT NULL DEFAULT '',   -- system prompt versionado
    ferramentas        JSONB NOT NULL DEFAULT '[]'::jsonb,  -- allowlist de tool ids
    limites            JSONB NOT NULL DEFAULT '{"max_passos":12,"max_tokens":8000,"custo_max_usd":0.50}'::jsonb,
    politica_aprovacao TEXT NOT NULL DEFAULT 'sempre'
                       CHECK (politica_aprovacao IN ('nunca','leitura_livre','sempre')),
    ativo              BOOLEAN NOT NULL DEFAULT true,
    versao             INTEGER NOT NULL DEFAULT 1,
    criado_por         BIGINT REFERENCES funcionario(id),
    criado_em          TIMESTAMPTZ NOT NULL DEFAULT now(),
    atualizado_em      TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- Execuções de agente — cada "raciocínio→ação" auditável.
CREATE TABLE ai_execucao (
    id           BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    idagente     BIGINT NOT NULL REFERENCES ai_agente(id),
    idconversa   BIGINT REFERENCES ai_conversa(id) ON DELETE SET NULL,
    disparado_por BIGINT REFERENCES funcionario(id),
    status       TEXT NOT NULL DEFAULT 'em_andamento'
                 CHECK (status IN ('em_andamento','aguardando_aprovacao','concluida','falhou','cancelada','limite_atingido')),
    entrada      TEXT NOT NULL,
    saida        TEXT,
    passos       INTEGER NOT NULL DEFAULT 0,
    prompt_tokens     INTEGER NOT NULL DEFAULT 0,
    completion_tokens INTEGER NOT NULL DEFAULT 0,
    custo_estimado_usd NUMERIC(12,6) NOT NULL DEFAULT 0,
    erro         TEXT,
    criado_em    TIMESTAMPTZ NOT NULL DEFAULT now(),
    concluido_em TIMESTAMPTZ
);
CREATE INDEX idx_ai_execucao_agente ON ai_execucao (idagente, criado_em DESC);
CREATE INDEX idx_ai_execucao_status ON ai_execucao (status) WHERE status IN ('em_andamento','aguardando_aprovacao');

-- Tool calls — toda ferramenta que o modelo pediu/executou, com argumentos.
CREATE TABLE ai_tool_call (
    id          BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    idexecucao  BIGINT NOT NULL REFERENCES ai_execucao(id) ON DELETE CASCADE,
    ferramenta  TEXT NOT NULL,           -- ex.: crm.clientes.buscar
    argumentos  JSONB NOT NULL DEFAULT '{}'::jsonb,
    resultado   JSONB,
    status      TEXT NOT NULL DEFAULT 'proposta'
                CHECK (status IN ('proposta','aprovada','executada','recusada','falhou')),
    risco       TEXT NOT NULL DEFAULT 'read_only'
                CHECK (risco IN ('read_only','low_risk_write','sensitive_write','financial','destructive','external_communication')),
    erro        TEXT,
    criado_em   TIMESTAMPTZ NOT NULL DEFAULT now(),
    executada_em TIMESTAMPTZ
);
CREATE INDEX idx_ai_tool_call_exec ON ai_tool_call (idexecucao, criado_em);

-- Central de aprovações — aprovação vinculada à ação exata + argumentos.
CREATE TABLE ai_aprovacao (
    id           BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    id_tool_call BIGINT NOT NULL REFERENCES ai_tool_call(id) ON DELETE CASCADE,
    status       TEXT NOT NULL DEFAULT 'pendente'
                 CHECK (status IN ('pendente','aprovada','recusada','expirada')),
    decidida_por BIGINT REFERENCES funcionario(id),
    decisao_em   TIMESTAMPTZ,
    motivo       TEXT,
    expira_em    TIMESTAMPTZ NOT NULL DEFAULT (now() + interval '24 hours'),
    criado_em    TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX idx_ai_aprovacao_pendente ON ai_aprovacao (status, expira_em) WHERE status = 'pendente';

-- Aprovações e tool calls expiradas não ficam "pendentes" para sempre —
-- índices parciais acima mantêm os hot paths pequenos.
