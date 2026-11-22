-- 0078 — estabelecimento/endereco_estabelecimento como singleton real
--
-- salvar_dados fazia INSERT sem `id` (GENERATED ALWAYS AS IDENTITY), então o
-- `ON CONFLICT (id)` nunca conflitava: cada save criava uma linha nova e
-- `obter()` lia `ORDER BY id LIMIT 1` = a mais antiga — edições "sumiam" no
-- reload (F5), em especial os campos do concierge adicionados depois.
-- salvar_endereco tinha o mesmo padrão (INSERT puro, acumulando linhas).
--
-- Consolidação: mantém a linha MAIS RECENTE (maior id = último save gravado),
-- re-aponta o endereço para ela e trava o vínculo com UNIQUE.

-- Endereço: tabela é single-tenant — sobrevive apenas a linha mais nova.
DELETE FROM endereco_estabelecimento
 WHERE id < (SELECT max(id) FROM endereco_estabelecimento);

-- Re-aponta o endereço para a linha que vai sobreviver do estabelecimento.
UPDATE endereco_estabelecimento
   SET idestabelecimento = (SELECT max(id) FROM estabelecimento)
 WHERE EXISTS (SELECT 1 FROM estabelecimento);

-- Estabelecimento: remove as cópias antigas geradas pelo bug.
DELETE FROM estabelecimento
 WHERE id < (SELECT max(id) FROM estabelecimento);

-- Upsert de endereço por vínculo — pré-condição do ON CONFLICT.
ALTER TABLE endereco_estabelecimento
  ADD CONSTRAINT endereco_estabelecimento_uk UNIQUE (idestabelecimento);
