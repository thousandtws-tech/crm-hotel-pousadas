-- Internacional não exige CPF e reaproveita o cadastro/documentos existentes.
ALTER TABLE cliente
  ALTER COLUMN cpf DROP NOT NULL,
  ADD COLUMN internacional BOOLEAN NOT NULL DEFAULT false,
  ADD CONSTRAINT cliente_cpf_ou_internacional CHECK (cpf IS NOT NULL OR internacional);
ALTER TABLE cliente_documento
  ADD COLUMN identidade_internacional BOOLEAN NOT NULL DEFAULT false,
  ADD CONSTRAINT documento_internacional_passaporte CHECK (
    NOT identidade_internacional OR (
      tipo = 'passaporte' AND pais_emissor IS NOT NULL AND
      pais_emissor ~ '^[A-Za-z]{2}$' AND regexp_replace(numero, '[ -]', '', 'g') ~ '^[A-Za-z0-9]{1,24}$'
    )
  );
CREATE UNIQUE INDEX idx_passaporte_internacional_uniq
  ON cliente_documento (upper(pais_emissor), upper(regexp_replace(numero, '[ -]', '', 'g')))
  WHERE identidade_internacional;
CREATE INDEX idx_cliente_internacional_nome ON cliente (nome, id) WHERE internacional;
