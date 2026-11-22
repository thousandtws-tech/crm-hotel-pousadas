-- Realtime: módulo financeiro inteiro — lançamentos, baixas, extrato,
-- conciliação, split e caixa agora emitem delta (idempotente, padrão 0071).
DROP TRIGGER IF EXISTS trg_delta_lancamento ON lancamento;
CREATE TRIGGER trg_delta_lancamento AFTER INSERT OR UPDATE OR DELETE ON lancamento
    FOR EACH ROW EXECUTE FUNCTION notify_delta();

DROP TRIGGER IF EXISTS trg_delta_baixa_lancamento ON baixa_lancamento;
CREATE TRIGGER trg_delta_baixa_lancamento AFTER INSERT OR UPDATE OR DELETE ON baixa_lancamento
    FOR EACH ROW EXECUTE FUNCTION notify_delta();

DROP TRIGGER IF EXISTS trg_delta_extrato_item ON extrato_item;
CREATE TRIGGER trg_delta_extrato_item AFTER INSERT OR UPDATE OR DELETE ON extrato_item
    FOR EACH ROW EXECUTE FUNCTION notify_delta();

DROP TRIGGER IF EXISTS trg_delta_conciliacao ON conciliacao;
CREATE TRIGGER trg_delta_conciliacao AFTER INSERT OR UPDATE OR DELETE ON conciliacao
    FOR EACH ROW EXECUTE FUNCTION notify_delta();

DROP TRIGGER IF EXISTS trg_delta_split_payment ON split_payment;
CREATE TRIGGER trg_delta_split_payment AFTER INSERT OR UPDATE OR DELETE ON split_payment
    FOR EACH ROW EXECUTE FUNCTION notify_delta();

DROP TRIGGER IF EXISTS trg_delta_caixa_movimento ON caixa_movimento;
CREATE TRIGGER trg_delta_caixa_movimento AFTER INSERT OR UPDATE OR DELETE ON caixa_movimento
    FOR EACH ROW EXECUTE FUNCTION notify_delta();

DROP TRIGGER IF EXISTS trg_delta_conta_financeira ON conta_financeira;
CREATE TRIGGER trg_delta_conta_financeira AFTER INSERT OR UPDATE OR DELETE ON conta_financeira
    FOR EACH ROW EXECUTE FUNCTION notify_delta();

DROP TRIGGER IF EXISTS trg_delta_plano_conta ON plano_conta;
CREATE TRIGGER trg_delta_plano_conta AFTER INSERT OR UPDATE OR DELETE ON plano_conta
    FOR EACH ROW EXECUTE FUNCTION notify_delta();
