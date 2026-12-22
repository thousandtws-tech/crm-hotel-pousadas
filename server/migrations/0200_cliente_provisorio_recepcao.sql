-- Cadastro provisório da recepção: sem CPF nem data inventados.
-- Preserva a regra de CPF para cadastro nacional completo.
ALTER TABLE cliente
    ALTER COLUMN data_nascimento DROP NOT NULL,
    DROP CONSTRAINT cliente_cpf_ou_internacional,
    ADD CONSTRAINT cliente_identificacao_ou_provisorio CHECK (
        (data_nascimento IS NULL AND cpf IS NULL AND NOT internacional)
        OR (data_nascimento IS NOT NULL AND (cpf IS NOT NULL OR internacional))
    );
