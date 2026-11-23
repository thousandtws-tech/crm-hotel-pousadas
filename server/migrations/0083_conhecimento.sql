-- 0083: Base de conhecimento dos agentes (RAG).
-- Documentos internos da pousada (políticas, roteiros, FAQ, procedimentos)
-- indexados por FTS nativo em português — sem extensão externa: funciona
-- em qualquer Postgres e com qualquer provedor de IA. A tool
-- `conhecimento.buscar` devolve trechos rankeados pro contexto do modelo.

CREATE TABLE ai_documento (
    id           BIGSERIAL PRIMARY KEY,
    titulo       TEXT NOT NULL,
    origem       TEXT NOT NULL DEFAULT 'manual'
                 CHECK (origem IN ('manual', 'upload')),
    conteudo     TEXT NOT NULL DEFAULT '',
    ativo        BOOLEAN NOT NULL DEFAULT true,
    criado_por   BIGINT REFERENCES funcionario(id),
    criado_em    TIMESTAMPTZ NOT NULL DEFAULT now(),
    atualizado_em TIMESTAMPTZ NOT NULL DEFAULT now(),
    busca        TSVECTOR GENERATED ALWAYS AS
                 (to_tsvector('portuguese', titulo || ' ' || conteudo)) STORED
);

CREATE INDEX ai_documento_busca_idx ON ai_documento USING GIN (busca);

-- Os agentes padrão passam a poder consultar a base de conhecimento.
UPDATE ai_agente
   SET ferramentas = ferramentas || '"conhecimento.buscar"'::jsonb,
       atualizado_em = now()
 WHERE nome IN ('assistente', 'recepcao')
   AND NOT ferramentas @> '"conhecimento.buscar"'::jsonb;
