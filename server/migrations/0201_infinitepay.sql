-- A chave permanece no ambiente do servidor. Configuração inicialmente desativada.
ALTER TYPE reserva_pagamento_site ADD VALUE IF NOT EXISTS 'infinitepay';
ALTER TABLE pagamento DROP CONSTRAINT pagamento_provedor_check,
 ADD CONSTRAINT pagamento_provedor_check CHECK(provedor IN ('stripe','pagbank','mercadopago','infinitepay'));

CREATE TABLE infinitepay_config (
 unica boolean PRIMARY KEY DEFAULT true CHECK(unica),
 ativo boolean NOT NULL DEFAULT false, handle text NOT NULL DEFAULT '',
 parcelas integer NOT NULL DEFAULT 0 CHECK(parcelas BETWEEN 0 AND 12),
 pix boolean NOT NULL DEFAULT true, unico boolean NOT NULL DEFAULT true,
 horas integer NOT NULL DEFAULT 24 CHECK(horas BETWEEN 1 AND 8760),
 minutos integer NOT NULL DEFAULT 30 CHECK(minutos BETWEEN 5 AND 1440),
 conciliar integer NOT NULL DEFAULT 5 CHECK(conciliar BETWEEN 1 AND 60)
);
INSERT INTO infinitepay_config DEFAULT VALUES;

CREATE FUNCTION infinitepay_prazo() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
 IF NEW.pagamento_site::text='infinitepay' THEN
  NEW.expira_em:=now()+make_interval(mins=>(SELECT minutos FROM infinitepay_config));
 END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER prazo_checkout BEFORE INSERT ON reserva FOR EACH ROW EXECUTE FUNCTION infinitepay_prazo();

CREATE TABLE infinitepay_cobranca (
 ordem text PRIMARY KEY, handle text NOT NULL, reserva bigint REFERENCES reserva,
 comanda bigint REFERENCES pdv_comanda, operador bigint REFERENCES funcionario,
 confirmar_em timestamptz, reabrir boolean NOT NULL DEFAULT false, site boolean NOT NULL, descricao text NOT NULL, centavos bigint NOT NULL CHECK(centavos>=100),
 status text NOT NULL DEFAULT 'criada' CHECK(status IN
 ('criada','aguardando','paga','expirada','cancelada','falhou','estornada')),
 criada timestamptz NOT NULL DEFAULT now(), vence timestamptz NOT NULL,
 url text, slug text, transacao text UNIQUE, recibo text, metodo text, parcelas integer,
 paga timestamptz, pagamento bigint UNIQUE REFERENCES pagamento,
 lancamento bigint UNIQUE REFERENCES lancamento, estorno text, estornada timestamptz,
 CHECK(num_nonnulls(reserva,comanda)=1), CHECK(NOT site OR reserva IS NOT NULL)
);
CREATE UNIQUE INDEX infinitepay_reserva ON infinitepay_cobranca(reserva) WHERE status IN ('criada','aguardando');
CREATE UNIQUE INDEX infinitepay_comanda ON infinitepay_cobranca(comanda) WHERE status IN ('criada','aguardando');
CREATE INDEX infinitepay_confirmar ON infinitepay_cobranca(confirmar_em) WHERE confirmar_em IS NOT NULL;
CREATE INDEX infinitepay_vencimento ON infinitepay_cobranca(vence) WHERE status IN ('criada','aguardando');

CREATE TABLE infinitepay_evento (
 ordem text NOT NULL REFERENCES infinitepay_cobranca, evento text NOT NULL,
 transacao text NOT NULL, slug text NOT NULL, recibo text,
 proxima timestamptz DEFAULT now(), tentativas integer NOT NULL DEFAULT 0,
 PRIMARY KEY(ordem,transacao,evento)
);
CREATE INDEX infinitepay_fila ON infinitepay_evento(proxima) WHERE proxima IS NOT NULL;
CREATE TABLE infinitepay_alerta (
 ordem text NOT NULL, motivo text NOT NULL, data timestamptz NOT NULL DEFAULT now(),
 PRIMARY KEY(ordem,motivo)
);

-- A mesma consulta é aplicada ao criar e ao liquidar. O espelho online
-- pagamento-N já está nas baixas e não pode ser contado duas vezes.
CREATE VIEW infinitepay_saldo AS
SELECT r.id reserva, NULL::bigint comanda,
 ('Reserva '||r.id||' · '||a.nome||' · '||r.entradaprevista||' a '||r.saidaprevista) descricao,
 (c.valor_estadia*100)::bigint
 - coalesce((SELECT sum(p.valor_centavos) FROM pagamento p WHERE p.idreserva=r.id AND p.status='pago'),0)::bigint
 - coalesce((SELECT sum(b.valor*100) FROM lancamento l JOIN baixa_lancamento b ON b.idlancamento=l.id
    WHERE l.idreserva=r.id AND l.tipo='receber' AND l.status<>'cancelado'
    AND coalesce(l.documento,'') NOT LIKE 'pagamento-%' AND coalesce(l.documento,'') NOT LIKE 'comanda-%'),0)::bigint centavos
FROM reserva r JOIN consumo c ON c.idreserva=r.id JOIN acomodacao a ON a.id=r.idacomodacao
WHERE r.status IN ('p','i') AND (r.expira_em IS NULL OR r.expira_em>now())
UNION ALL SELECT NULL::bigint,id,'Comanda '||id,((subtotal-desconto)*100)::bigint
FROM pdv_comanda WHERE status='aberta';

-- Somente o worker interno chama esta rotina depois de validar payment_check.
CREATE FUNCTION infinitepay_baixar(o text,t text,m text,n integer,v bigint,s text,rec text)
RETURNS boolean LANGUAGE plpgsql AS $$
DECLARE
 x infinitepay_cobranca; cf bigint; fp bigint; pid bigint; lid bigint;
 cliente_id bigint; doc text; valor_pago numeric; detalhe text;
BEGIN
 SELECT * INTO STRICT x FROM infinitepay_cobranca WHERE ordem=o FOR UPDATE;
 IF x.transacao=t THEN RETURN false; END IF;
 IF x.reserva IS NOT NULL THEN
   SELECT idcliente INTO cliente_id FROM reserva WHERE id=x.reserva FOR UPDATE;
 ELSE
   SELECT idcliente INTO cliente_id FROM pdv_comanda WHERE id=x.comanda FOR UPDATE;
 END IF;
 IF x.status NOT IN ('criada','aguardando') OR x.vence<=now() OR v<>x.centavos
    OR m NOT IN ('pix','credit_card') OR n NOT BETWEEN 1 AND 12
    OR NOT EXISTS(SELECT FROM infinitepay_saldo WHERE (reserva=x.reserva OR comanda=x.comanda) AND centavos=v)
    OR EXISTS(SELECT FROM infinitepay_cobranca WHERE transacao=t) THEN
   INSERT INTO infinitepay_alerta(ordem,motivo) VALUES(o,'Pagamento divergente, tardio ou adicional. Conferir no app.') ON CONFLICT DO NOTHING;
   RETURN false;
 END IF;
 SELECT id INTO STRICT cf FROM conta_financeira WHERE ativo ORDER BY (tipo='banco') DESC,id LIMIT 1;
 detalhe := 'InfinitePay '||CASE WHEN m='pix' THEN 'Pix' ELSE 'Crédito '||n||'x' END;
 INSERT INTO forma_pagamento(nome,especie) VALUES ('InfinitePay '||CASE WHEN m='pix' THEN 'Pix' ELSE 'Crédito' END,false)
 ON CONFLICT(nome) DO UPDATE SET nome=excluded.nome RETURNING id INTO fp;
 valor_pago:=v::numeric/100;
 IF x.reserva IS NOT NULL THEN
   INSERT INTO pagamento(idreserva,tipo,status,valor_centavos,provedor,metodo,paid_em)
    VALUES(x.reserva,'integral','pago',v,'infinitepay',m,now()) RETURNING id INTO pid;
   doc:='pagamento-'||pid;
   UPDATE reserva SET expira_em=NULL WHERE id=x.reserva;
 ELSE
   doc:='comanda-'||x.comanda;
 END IF;
 INSERT INTO lancamento(tipo,descricao,idplano_conta,idconta_financeira,documento,idcliente,idreserva,valor,
 emissao,vencimento,competencia,status,valor_liquidado,observacao,idfuncionario)
 VALUES('receber',detalhe||' · '||x.descricao,(SELECT id FROM plano_conta WHERE codigo=CASE WHEN x.reserva IS NULL THEN '1.02' ELSE '1.01' END AND ativo LIMIT 1),
 cf,doc,cliente_id,x.reserva,valor_pago,current_date,current_date,current_date,'liquidado',valor_pago,o,x.operador)
 RETURNING id INTO lid;
 INSERT INTO baixa_lancamento(idlancamento,idconta_financeira,valor,data,idforma_pagamento,observacao,idfuncionario)
 VALUES(lid,cf,valor_pago,current_date,fp,detalhe,x.operador);
 IF x.comanda IS NOT NULL THEN
   UPDATE pdv_comanda SET status='fechada',total=valor_pago,idforma_pagamento=fp,idlancamento=lid,
    fechado_em=now(),atualizado_em=now() WHERE id=x.comanda;
   INSERT INTO pdv_comissao(idgarcom,idcomanda,percentual,base,valor)
   SELECT c.idgarcom,c.id,g.percentual,valor_pago,round(valor_pago*g.percentual/100,2)
   FROM pdv_comanda c JOIN pdv_garcom g ON g.idfuncionario=c.idgarcom
   WHERE c.id=x.comanda AND g.ativo AND g.percentual>0;
 END IF;
 UPDATE infinitepay_cobranca SET status='paga',metodo=m,parcelas=n,paga=now(),transacao=t,
 slug=s,recibo=rec,pagamento=pid,lancamento=lid,
 confirmar_em=CASE WHEN x.reserva IS NOT NULL THEN now() END WHERE ordem=o;
 RETURN true;
END $$;

-- Registro assistido de uma devolução integral já concluída no app.
-- Não há requisição de estorno ao provedor.
CREATE FUNCTION infinitepay_estorno(o text,protocolo text,ator bigint)
RETURNS boolean LANGUAGE plpgsql AS $$
DECLARE
 x infinitepay_cobranca; entrada lancamento; saida bigint; rid bigint;
BEGIN
 SELECT * INTO x FROM infinitepay_cobranca WHERE ordem=o AND status='paga' FOR UPDATE;
 IF NOT FOUND THEN RETURN false; END IF;
 SELECT * INTO STRICT entrada FROM lancamento WHERE id=x.lancamento AND status='liquidado' FOR UPDATE;
 IF x.pagamento IS NOT NULL THEN
   UPDATE pagamento SET status='reembolsado',atualizado_em=now() WHERE id=x.pagamento AND status='pago';
   IF NOT FOUND THEN RETURN false; END IF;
   INSERT INTO pagamento_reembolso(idpagamento,refund_id,valor_centavos,motivo,status)
    VALUES(x.pagamento,'infinitepay-'||protocolo,x.centavos,'Estorno manual InfinitePay','concluido') RETURNING id INTO rid;
 END IF;
 INSERT INTO lancamento(tipo,descricao,idplano_conta,idconta_financeira,documento,idcliente,idreserva,valor,
 emissao,vencimento,competencia,status,valor_liquidado,observacao,idfuncionario)
 VALUES('pagar','Estorno InfinitePay · '||x.descricao,(SELECT id FROM plano_conta WHERE codigo='2.01' AND ativo LIMIT 1),
 entrada.idconta_financeira,coalesce('reembolso-'||rid,'estorno-'||o),entrada.idcliente,x.reserva,entrada.valor,
 current_date,current_date,current_date,'liquidado',entrada.valor,protocolo,ator) RETURNING id INTO saida;
 INSERT INTO baixa_lancamento(idlancamento,idconta_financeira,valor,data,idforma_pagamento,observacao,idfuncionario)
 SELECT saida,entrada.idconta_financeira,entrada.valor,current_date,idforma_pagamento,'Estorno manual InfinitePay',ator
 FROM baixa_lancamento WHERE idlancamento=entrada.id LIMIT 1;
 IF NOT FOUND THEN RAISE EXCEPTION 'Recebimento original ausente'; END IF;
 UPDATE infinitepay_cobranca SET estorno=protocolo||' / operador '||ator,estornada=now(),status='estornada' WHERE ordem=o;
 RETURN true;
END $$;
