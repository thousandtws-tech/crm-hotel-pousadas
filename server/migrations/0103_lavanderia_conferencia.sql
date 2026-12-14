-- Existing lots remain readable. Do not guess a supplier for historical free-text names.
ALTER TABLE lavanderia_lote ADD COLUMN idfornecedor BIGINT REFERENCES fornecedor (id);
ALTER TABLE lavanderia_lote ADD COLUMN qtd_separada INTEGER NOT NULL DEFAULT 0 CHECK (qtd_separada >= 0);
CREATE INDEX idx_lav_fornecedor_comp ON lavanderia_lote (idfornecedor, competencia);
CREATE TABLE lavanderia_devolucao (
    id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    idlote BIGINT NOT NULL REFERENCES lavanderia_lote (id) ON DELETE CASCADE,
    quantidade INT NOT NULL CHECK (quantidade > 0),
    separadas INT NOT NULL DEFAULT 0 CHECK (separadas BETWEEN 0 AND quantidade),
    motivo_separacao TEXT,
    total_apos INT NOT NULL CHECK (total_apos >= quantidade),
    registrado_por BIGINT REFERENCES funcionario (id) ON DELETE SET NULL,
    registrado_em TIMESTAMPTZ NOT NULL DEFAULT now(),
    UNIQUE (idlote, total_apos)
);
CREATE TABLE lavanderia_reinspecao (
    id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    idlote BIGINT NOT NULL REFERENCES lavanderia_lote (id) ON DELETE CASCADE,
    quantidade INT NOT NULL CHECK (quantidade > 0),
    motivo TEXT NOT NULL CHECK (length(trim(motivo)) BETWEEN 1 AND 300),
    registrado_por BIGINT REFERENCES funcionario (id) ON DELETE SET NULL,
    registrado_em TIMESTAMPTZ NOT NULL DEFAULT now()
);
