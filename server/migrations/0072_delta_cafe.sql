-- Realtime: `cafe_presenca` (check-in do cafe da manha) nao tinha delta —
-- a tela assinava `rt.delta('cafe_presenca')` mas nada chegava.
-- Idempotente (mesmo padrao da 0071).
DROP TRIGGER IF EXISTS trg_delta_cafe_presenca ON cafe_presenca;
CREATE TRIGGER trg_delta_cafe_presenca AFTER INSERT OR UPDATE OR DELETE ON cafe_presenca
    FOR EACH ROW EXECUTE FUNCTION notify_delta();
