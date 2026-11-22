-- Realtime: fechamento da cobertura operacional para dashboards e telas
-- que já assinavam deltas de tabelas sem trigger (bloqueio era assinado
-- pela recepção mas nunca emitia — ponta morta). Idempotente.
DROP TRIGGER IF EXISTS trg_delta_bloqueio ON bloqueio;
CREATE TRIGGER trg_delta_bloqueio AFTER INSERT OR UPDATE OR DELETE ON bloqueio
    FOR EACH ROW EXECUTE FUNCTION notify_delta();

DROP TRIGGER IF EXISTS trg_delta_avaliacao ON avaliacao;
CREATE TRIGGER trg_delta_avaliacao AFTER INSERT OR UPDATE OR DELETE ON avaliacao
    FOR EACH ROW EXECUTE FUNCTION notify_delta();

DROP TRIGGER IF EXISTS trg_delta_fnrh ON fnrh;
CREATE TRIGGER trg_delta_fnrh AFTER INSERT OR UPDATE OR DELETE ON fnrh
    FOR EACH ROW EXECUTE FUNCTION notify_delta();

DROP TRIGGER IF EXISTS trg_delta_reserva_acompanhante ON reserva_acompanhante;
CREATE TRIGGER trg_delta_reserva_acompanhante AFTER INSERT OR UPDATE OR DELETE ON reserva_acompanhante
    FOR EACH ROW EXECUTE FUNCTION notify_delta();

DROP TRIGGER IF EXISTS trg_delta_fila_envio ON fila_envio;
CREATE TRIGGER trg_delta_fila_envio AFTER INSERT OR UPDATE OR DELETE ON fila_envio
    FOR EACH ROW EXECUTE FUNCTION notify_delta();

DROP TRIGGER IF EXISTS trg_delta_comunicacao_evento ON comunicacao_evento;
CREATE TRIGGER trg_delta_comunicacao_evento AFTER INSERT OR UPDATE OR DELETE ON comunicacao_evento
    FOR EACH ROW EXECUTE FUNCTION notify_delta();

DROP TRIGGER IF EXISTS trg_delta_pagamento_tentativa ON pagamento_tentativa;
CREATE TRIGGER trg_delta_pagamento_tentativa AFTER INSERT OR UPDATE OR DELETE ON pagamento_tentativa
    FOR EACH ROW EXECUTE FUNCTION notify_delta();

DROP TRIGGER IF EXISTS trg_delta_pagamento_reembolso ON pagamento_reembolso;
CREATE TRIGGER trg_delta_pagamento_reembolso AFTER INSERT OR UPDATE OR DELETE ON pagamento_reembolso
    FOR EACH ROW EXECUTE FUNCTION notify_delta();

DROP TRIGGER IF EXISTS trg_delta_lavanderia_lote ON lavanderia_lote;
CREATE TRIGGER trg_delta_lavanderia_lote AFTER INSERT OR UPDATE OR DELETE ON lavanderia_lote
    FOR EACH ROW EXECUTE FUNCTION notify_delta();

DROP TRIGGER IF EXISTS trg_delta_enxoval_mov ON enxoval_mov;
CREATE TRIGGER trg_delta_enxoval_mov AFTER INSERT OR UPDATE OR DELETE ON enxoval_mov
    FOR EACH ROW EXECUTE FUNCTION notify_delta();

DROP TRIGGER IF EXISTS trg_delta_funcionario_jornada ON funcionario_jornada;
CREATE TRIGGER trg_delta_funcionario_jornada AFTER INSERT OR UPDATE OR DELETE ON funcionario_jornada
    FOR EACH ROW EXECUTE FUNCTION notify_delta();
