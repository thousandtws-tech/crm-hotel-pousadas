-- Orçamento por unidade — vínculo snapshot com a acomodação física e
-- valor da estadia por linha (soma automática pela tarifa do período).
-- O vínculo é apenas de referência para a proposta: NÃO bloqueia a
-- unidade nem entra na engine de disponibilidade.

ALTER TABLE orcamento DROP CONSTRAINT IF EXISTS orcamento_modo_preco_check;
ALTER TABLE orcamento ADD CONSTRAINT orcamento_modo_preco_check
    CHECK (modo_preco IN ('pessoa_noite', 'quarto_noite', 'por_unidade'));

ALTER TABLE orcamento_item
    ADD COLUMN IF NOT EXISTS idacomodacao BIGINT REFERENCES acomodacao(id),
    ADD COLUMN IF NOT EXISTS valor NUMERIC(12,2);
CREATE INDEX IF NOT EXISTS orcamento_item_acom_idx ON orcamento_item(idacomodacao);
