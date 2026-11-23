-- Unidade que abrange todas as acomodações físicas (ex.: "Pousada completa").
-- Reservá-la indisponibiliza todas as unidades no período — e qualquer
-- reserva/bloqueio em unidade física a indisponibiliza. A checagem de
-- overlap expande `idacomodacao` com esta flag em disponibilidade/mapa.
ALTER TABLE acomodacao
    ADD COLUMN IF NOT EXISTS abrange_todas boolean NOT NULL DEFAULT false;

-- Unidade sintética de fechamento da pousada inteira (número 100 no cadastro
-- oficial da Pousada Espírito do Mar).
UPDATE acomodacao SET abrange_todas = true WHERE numero = 100;
