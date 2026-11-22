-- Realtime: mudancas em `pagamento` (confirmacao webhook, sync manual,
-- conciliacao, reembolso) nunca chegavam ao barramento — a tela do
-- financeiro e o dashboard so atualizavam com refresh manual.
-- O payload e apenas {tabela,acao,id} — nenhum dado de linha sai.
CREATE TRIGGER trg_delta_pagamento AFTER INSERT OR UPDATE OR DELETE ON pagamento
    FOR EACH ROW EXECUTE FUNCTION notify_delta();
