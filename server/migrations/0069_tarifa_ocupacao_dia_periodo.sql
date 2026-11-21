-- tarifa_ocupacao ganha dia da semana e janela de vigência — permite
-- modelar a tabela real da pousada (ocupação × dia da semana × período):
--   · fim_semana = TRUE  → noites de sexta e sábado (extract(isodow) IN 5,6)
--   · fim_semana = FALSE → domingo a quinta (comportamento atual)
--   · inicio/fim NULL    → regra permanente
--   · inicio/fim datas   → janela (promo/temporada) que sobrepõe a
--                          permanente nas noites cobertas, antes da
--                          tarifa base; tarifa_periodo continua no topo.
ALTER TABLE tarifa_ocupacao
    ADD COLUMN fim_semana BOOLEAN NOT NULL DEFAULT FALSE,
    ADD COLUMN inicio     DATE,
    ADD COLUMN fim        DATE,
    ADD COLUMN rotulo     TEXT,
    ADD CONSTRAINT tarifa_ocupacao_periodo_ck
        CHECK (inicio IS NULL OR fim IS NULL OR fim >= inicio);

ALTER TABLE tarifa_ocupacao
    DROP CONSTRAINT tarifa_ocupacao_idtipo_acomodacao_hospedes_key;

-- A faixa única passa a considerar grupo de dias e janela — duas janelas
-- distintas para a mesma ocupação coexistem (ex.: promo nov e alta dez).
CREATE UNIQUE INDEX ux_tarifa_ocupacao_faixa
    ON tarifa_ocupacao (
        idtipo_acomodacao,
        hospedes,
        fim_semana,
        COALESCE(inicio, DATE '0001-01-01'),
        COALESCE(fim,    DATE '9999-12-31')
    );

COMMENT ON COLUMN tarifa_ocupacao.fim_semana IS
    'TRUE = noites de sexta e sábado; FALSE = domingo a quinta (padrão).';
COMMENT ON COLUMN tarifa_ocupacao.inicio IS
    'Início da vigência da faixa; NULL = regra permanente.';
COMMENT ON COLUMN tarifa_ocupacao.fim IS
    'Fim da vigência (inclusivo); NULL = sem término.';
COMMENT ON COLUMN tarifa_ocupacao.rotulo IS
    'Rótulo livre da regra — ex.: "Lançamento 23–30/11", "Alta temporada".';

-- Mudanças na tarifa por ocupação também empurram delta pro realtime
-- (grade de preços do tape chart e disponibilidade pública).
CREATE TRIGGER trg_delta_tarifa_ocupacao
    AFTER INSERT OR UPDATE OR DELETE ON tarifa_ocupacao
    FOR EACH ROW EXECUTE FUNCTION notify_delta();
