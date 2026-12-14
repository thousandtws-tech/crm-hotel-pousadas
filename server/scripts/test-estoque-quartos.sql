-- Execute somente num banco descartável que já tenha as migrações aplicadas.
BEGIN;
DO $$
DECLARE
  a bigint; b bigint; item bigint; ator bigint;
  transfer uuid := '14900327-d1fc-4d90-bce2-37d0f6df7730';
BEGIN
  INSERT INTO acomodacao(nome,numero,valor,capacidade) VALUES ('Teste A',210001,0,2) RETURNING id INTO a;
  INSERT INTO acomodacao(nome,numero,valor,capacidade) VALUES ('Teste B',210002,0,2) RETURNING id INTO b;
  INSERT INTO estoque(nome,quantidade) VALUES ('Toalha teste estoque quarto',10) RETURNING id INTO item;
  INSERT INTO funcionario(nome,login,senha_hash,cargo_id)
  VALUES ('Teste','teste-estoque-quarto','nao-usar',(SELECT id FROM cargo ORDER BY id LIMIT 1))
  RETURNING id INTO ator;
  INSERT INTO estoque_quarto(idquarto,iditem,saldo,meta) VALUES (a,item,4,4),(b,item,2,2);
  PERFORM registrar_estoque_quarto(gen_random_uuid(),a,NULL,item,'consumo',1,'',ator);
  IF (SELECT saldo FROM estoque_quarto WHERE idquarto=a AND iditem=item) <> 3
     OR (SELECT saldo FROM estoque_quarto WHERE idquarto=b AND iditem=item) <> 2
     OR (SELECT count(*) FROM estoque_quarto WHERE iditem=item AND saldo<meta) <> 1 THEN
    RAISE EXCEPTION 'Consumo isolado ou alerta incorreto';
  END IF;

  PERFORM registrar_estoque_quarto(transfer,a,b,item,'transferencia',2,'',ator);
  PERFORM registrar_estoque_quarto(transfer,a,b,item,'transferencia',2,'',ator);
  IF (SELECT saldo FROM estoque_quarto WHERE idquarto=a AND iditem=item) <> 1
     OR (SELECT saldo FROM estoque_quarto WHERE idquarto=b AND iditem=item) <> 4
     OR (SELECT count(*) FROM estoque_quarto_movimento WHERE operacao=transfer AND iddestino=b AND idquarto=a) <> 1 THEN
    RAISE EXCEPTION 'Transferência ou retry incorreto';
  END IF;

  BEGIN
    PERFORM registrar_estoque_quarto(gen_random_uuid(),a,b,item,'transferencia',2,'',ator);
    RAISE EXCEPTION 'Aceitou saldo negativo';
  EXCEPTION WHEN invalid_parameter_value THEN NULL;
  END;
  BEGIN
    PERFORM registrar_estoque_quarto(gen_random_uuid(),b,NULL,item,'conferencia',3,'   ',ator);
    RAISE EXCEPTION 'Aceitou conferência sem justificativa';
  EXCEPTION WHEN invalid_parameter_value THEN NULL;
  END;
  BEGIN
    PERFORM registrar_estoque_quarto(gen_random_uuid(),b,a,item,'transferencia',1,'',-1);
    RAISE EXCEPTION 'Aceitou ator inexistente';
  EXCEPTION WHEN foreign_key_violation THEN NULL;
  END;
  IF (SELECT saldo FROM estoque_quarto WHERE idquarto=a AND iditem=item) <> 1
     OR (SELECT saldo FROM estoque_quarto WHERE idquarto=b AND iditem=item) <> 4
     OR (SELECT count(*) FROM estoque_quarto_movimento WHERE iditem=item) <> 2 THEN
    RAISE EXCEPTION 'Rejeição mudou saldos ou histórico';
  END IF;

  PERFORM registrar_estoque_quarto(gen_random_uuid(),b,NULL,item,'conferencia',3,'Contagem física',ator);
  IF (SELECT saldo FROM estoque_quarto WHERE idquarto=b AND iditem=item) <> 3
     OR NOT EXISTS (SELECT FROM estoque_quarto_movimento WHERE idquarto=b AND iditem=item AND delta=-1 AND idfuncionario=ator)
     OR (SELECT quantidade FROM estoque WHERE id=item) <> 10 THEN
    RAISE EXCEPTION 'Conferência, auditoria ou independência do estoque central incorreta';
  END IF;
END;
$$;
ROLLBACK;
