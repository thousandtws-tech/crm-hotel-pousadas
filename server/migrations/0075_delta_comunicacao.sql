-- Realtime: deltas do módulo Comunicação (inbox, fila, LGPD, FNRH, atendimentos).
-- Idempotente: DROP IF EXISTS antes de CREATE (padrão pós-incidente 0071).

DROP TRIGGER IF EXISTS trg_delta_atendimento ON atendimento;
CREATE TRIGGER trg_delta_atendimento
  AFTER INSERT OR UPDATE OR DELETE ON atendimento
  FOR EACH ROW EXECUTE FUNCTION notify_delta();

DROP TRIGGER IF EXISTS trg_delta_atendimento_nota ON atendimento_nota;
CREATE TRIGGER trg_delta_atendimento_nota
  AFTER INSERT OR UPDATE OR DELETE ON atendimento_nota
  FOR EACH ROW EXECUTE FUNCTION notify_delta();

DROP TRIGGER IF EXISTS trg_delta_notificacao_matriz ON notificacao_matriz;
CREATE TRIGGER trg_delta_notificacao_matriz
  AFTER INSERT OR UPDATE OR DELETE ON notificacao_matriz
  FOR EACH ROW EXECUTE FUNCTION notify_delta();

DROP TRIGGER IF EXISTS trg_delta_lgpd_solicitacao ON lgpd_solicitacao;
CREATE TRIGGER trg_delta_lgpd_solicitacao
  AFTER INSERT OR UPDATE OR DELETE ON lgpd_solicitacao
  FOR EACH ROW EXECUTE FUNCTION notify_delta();

DROP TRIGGER IF EXISTS trg_delta_lgpd_incidente ON lgpd_incidente;
CREATE TRIGGER trg_delta_lgpd_incidente
  AFTER INSERT OR UPDATE OR DELETE ON lgpd_incidente
  FOR EACH ROW EXECUTE FUNCTION notify_delta();

DROP TRIGGER IF EXISTS trg_delta_fnrh_transmissao ON fnrh_transmissao;
CREATE TRIGGER trg_delta_fnrh_transmissao
  AFTER INSERT OR UPDATE OR DELETE ON fnrh_transmissao
  FOR EACH ROW EXECUTE FUNCTION notify_delta();

DROP TRIGGER IF EXISTS trg_delta_notificacao ON notificacao;
CREATE TRIGGER trg_delta_notificacao
  AFTER INSERT OR UPDATE OR DELETE ON notificacao
  FOR EACH ROW EXECUTE FUNCTION notify_delta();

DROP TRIGGER IF EXISTS trg_delta_notificacao_lida ON notificacao_lida;
CREATE TRIGGER trg_delta_notificacao_lida
  AFTER INSERT OR UPDATE OR DELETE ON notificacao_lida
  FOR EACH ROW EXECUTE FUNCTION notify_delta();
