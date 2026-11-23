-- 0082: Automation Engine — execuções agendadas/manuais dos agentes.
-- Cada automação amarra um agente a um gatilho (intervalo|diaria|manual);
-- o worker `ia` reivindica as devidas atomicamente e roda o mesmo loop do
-- runtime — tool calls, limites e aprovações valem igual.
-- `proxima_execucao_em` é recalculada pela aplicação a cada corrida;
-- `hora` do gatilho diário é horário de Brasília (UTC-3, sem horário de
-- verão desde 2019).

CREATE TABLE ai_automacao (
    id            BIGSERIAL PRIMARY KEY,
    nome          TEXT NOT NULL UNIQUE,
    descricao     TEXT NOT NULL DEFAULT '',
    idagente      BIGINT NOT NULL REFERENCES ai_agente(id),
    gatilho       TEXT NOT NULL DEFAULT 'manual'
                  CHECK (gatilho IN ('intervalo', 'diaria', 'manual')),
    config        JSONB NOT NULL DEFAULT '{}',
    instrucao     TEXT NOT NULL DEFAULT '',
    notificar     BOOLEAN NOT NULL DEFAULT true,
    ativo         BOOLEAN NOT NULL DEFAULT false,
    proxima_execucao_em TIMESTAMPTZ,
    ultima_execucao_em  TIMESTAMPTZ,
    ultimo_status       TEXT,
    criado_por    BIGINT REFERENCES funcionario(id),
    criado_em     TIMESTAMPTZ NOT NULL DEFAULT now(),
    atualizado_em TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX ai_automacao_devidas_idx
    ON ai_automacao (proxima_execucao_em)
    WHERE ativo AND proxima_execucao_em IS NOT NULL;

ALTER TABLE ai_execucao
    ADD COLUMN idautomacao BIGINT REFERENCES ai_automacao(id);

CREATE INDEX ai_execucao_idautomacao_idx
    ON ai_execucao (idautomacao)
    WHERE idautomacao IS NOT NULL;

-- Seed: resumo matinal das chegadas/saídas — desativado por padrão;
-- o admin habilita depois de configurar o provedor do agente.
INSERT INTO ai_automacao
    (nome, descricao, idagente, gatilho, config, instrucao, proxima_execucao_em)
SELECT
    'resumo_diario',
    'Resumo operacional das 7h: chegadas, saídas, ocupação e tarefas de governança do dia.',
    a.id,
    'diaria',
    '{"hora":"07:00"}'::jsonb,
    'Gere o resumo operacional de hoje para a equipe: reservas chegando (check-ins), saídas (check-outs), disponibilidade do dia e tarefas de governança pendentes. Formate em tópicos curtos.',
    now() + interval '1 day'
FROM ai_agente a
WHERE a.nome = 'assistente'
ON CONFLICT (nome) DO NOTHING;
