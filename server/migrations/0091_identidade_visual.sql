CREATE TABLE identidade_visual (
    unica BOOLEAN PRIMARY KEY DEFAULT TRUE CHECK (unica),
    nome VARCHAR(80),
    primaria VARCHAR(7),
    secundaria VARCHAR(7),
    destaque VARCHAR(7),
    version BIGINT NOT NULL DEFAULT 1
);

INSERT INTO identidade_visual DEFAULT VALUES;
