-- Orçamentos de hospedagem — cotação consultiva da recepção.
-- NUNCA bloqueia inventário: itens referenciam categoria + quantidade,
-- não unidades; nada aqui entra na engine de disponibilidade.

CREATE TABLE IF NOT EXISTS orcamento (
    id              BIGSERIAL PRIMARY KEY,
    numero          BIGINT NOT NULL,
    titulo          TEXT NOT NULL,
    destinatario    TEXT,
    inicio          DATE NOT NULL,
    fim             DATE NOT NULL,
    noites          INT NOT NULL,
    hospedes_total  INT NOT NULL,
    quartos_total   INT NOT NULL,
    pavimento       TEXT,
    modo_preco      TEXT NOT NULL DEFAULT 'pessoa_noite'
                    CHECK (modo_preco IN ('pessoa_noite', 'quarto_noite')),
    valor_unitario  NUMERIC(12,2) NOT NULL,
    total           NUMERIC(12,2) NOT NULL,
    inclui_cafe     BOOLEAN NOT NULL DEFAULT TRUE,
    condicoes       TEXT,
    nota_acomodacoes TEXT,
    valido_ate      DATE,
    status          TEXT NOT NULL DEFAULT 'rascunho'
                    CHECK (status IN ('rascunho','enviado','aceito','expirado','cancelado')),
    usuario_id      BIGINT,
    criado_em       TIMESTAMPTZ NOT NULL DEFAULT now(),
    atualizado_em   TIMESTAMPTZ NOT NULL DEFAULT now(),
    version         BIGINT NOT NULL DEFAULT 1,
    CHECK (fim > inicio),
    CHECK (noites > 0)
);
CREATE UNIQUE INDEX IF NOT EXISTS orcamento_numero_uq ON orcamento(numero);
CREATE INDEX IF NOT EXISTS orcamento_status_idx ON orcamento(status, criado_em DESC);
CREATE INDEX IF NOT EXISTS orcamento_periodo_idx ON orcamento(inicio, fim);

-- Itens: snapshot da configuração cotada — categoria/ocupação em texto,
-- sem vínculo com unidade física e sem reservar tarifa.
CREATE TABLE IF NOT EXISTS orcamento_item (
    id                  BIGSERIAL PRIMARY KEY,
    orcamento_id        BIGINT NOT NULL REFERENCES orcamento(id) ON DELETE CASCADE,
    tipo_acomodacao_id  BIGINT REFERENCES tipo_acomodacao(id),
    categoria           TEXT NOT NULL,
    ocupacao            TEXT,
    quantidade          INT NOT NULL CHECK (quantidade > 0),
    pessoas             INT NOT NULL CHECK (pessoas > 0),
    ordem               INT NOT NULL DEFAULT 0
);
CREATE INDEX IF NOT EXISTS orcamento_item_orc_idx ON orcamento_item(orcamento_id, ordem);
