-- Comprovante anexado ao recebimento manual (Pix direto ao dono,
-- dinheiro, transferência) — chave do arquivo no object store.
ALTER TABLE baixa_lancamento
    ADD COLUMN IF NOT EXISTS comprovante TEXT;

COMMENT ON COLUMN baixa_lancamento.comprovante IS
    'Chave no object store do comprovante do recebimento manual.';
