BEGIN;

ALTER TABLE funcionario DROP CONSTRAINT funcionario_nivel_check;
ALTER TABLE funcionario ADD CONSTRAINT funcionario_nivel_check CHECK (nivel BETWEEN 1 AND 4);

ALTER TABLE cargo DROP CONSTRAINT cargo_nivel_check;
ALTER TABLE cargo ADD CONSTRAINT cargo_nivel_check CHECK (nivel BETWEEN 1 AND 4);

INSERT INTO cargo (nome, descricao, nivel, sistema)
VALUES ('Contador · Portal contábil', 'Consulta e download de relatórios e notas fiscais', 4, true);

COMMIT;
