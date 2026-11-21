-- Janelas de alta temporada configuradas em "Dados da Pousada".
-- Early check-in / late checkout NÃO são ofertados em estadias que
-- sobreponham qualquer janela (validado no servidor, não só na UI).
-- Formato: [{"inicio":"2026-12-15","fim":"2027-03-01","rotulo":"Verão"},…]
-- Janela é [inicio, fim) — mesma convenção de tarifa_periodo.
ALTER TABLE estabelecimento
    ADD COLUMN IF NOT EXISTS temporada_alta JSONB;
COMMENT ON COLUMN estabelecimento.temporada_alta IS
    'Janelas de alta temporada [{inicio,fim,rotulo}] — bloqueiam early/late check-in.';
