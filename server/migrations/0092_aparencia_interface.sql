ALTER TABLE identidade_visual
    ADD COLUMN aparencia JSONB NOT NULL DEFAULT '{}'::jsonb;
