-- Realtime: mudancas em `pagamento` (confirmacao webhook, sync manual,
-- conciliacao, reembolso) nunca chegavam ao barramento — a tela do
-- financeiro e o dashboard so atualizavam com refresh manual.
-- O payload e apenas {tabela,acao,id} — nenhum dado de linha sai.
-- Idempotente: a trigger pode já existir se foi criada manualmente (psql)
-- antes do deploy — DROP garante que a migration sempre converja.
DROP TRIGGER IF EXISTS trg_delta_pagamento ON pagamento;
CREATE TRIGGER trg_delta_pagamento AFTER INSERT OR UPDATE OR DELETE ON pagamento
    FOR EACH ROW EXECUTE FUNCTION notify_delta();
