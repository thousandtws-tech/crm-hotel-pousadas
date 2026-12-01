-- Backup pré-limpeza (rollback possível via essas tabelas)
CREATE TABLE IF NOT EXISTS backup_20261201_limpeza_cliente AS SELECT * FROM cliente;
CREATE TABLE IF NOT EXISTS backup_20261201_limpeza_reserva AS SELECT * FROM reserva;
CREATE TABLE IF NOT EXISTS backup_20261201_limpeza_consumo AS SELECT * FROM consumo;
CREATE TABLE IF NOT EXISTS backup_20261201_limpeza_lancamento AS SELECT * FROM lancamento;
CREATE TABLE IF NOT EXISTS backup_20261201_limpeza_baixa AS SELECT * FROM baixa_lancamento;
CREATE TABLE IF NOT EXISTS backup_20261201_limpeza_pagamento AS SELECT * FROM pagamento;

BEGIN;
-- ============================================================================
-- Remoção completa de hóspedes — produção (Railway, db railway)
-- Escopo: 3 clientes e todo o grafo dependente
--   cliente(3) <- reserva(6) <- consumo(6), pagamento(4), lancamento(1)
--              <- baixa_lancamento(1), pagamento_auditoria(5)
-- fila_envio/fiscal_documento: FKs SET NULL — linhas preservadas.
-- log (auditoria): sem FK — trilha de auditoria preservada.
-- Ordem: folhas -> raiz, tudo numa transação.
-- ============================================================================


-- conciliação/extrato dependem da baixa do lançamento
DELETE FROM conciliacao;
DELETE FROM extrato_item WHERE idbaixa IN (SELECT id FROM baixa_lancamento);
DELETE FROM baixa_lancamento;

-- dependentes de lancamento (estoque/pdv/compras/lavanderia)
DELETE FROM estoque_nfe WHERE idlancamento IN (SELECT id FROM lancamento);
DELETE FROM lavanderia_lote WHERE idlancamento IN (SELECT id FROM lancamento);
DELETE FROM pedido_compra_item WHERE idpedido IN (SELECT id FROM pedido_compra);
DELETE FROM pedido_compra WHERE idlancamento IN (SELECT id FROM lancamento);
DELETE FROM pdv_comissao;
DELETE FROM pdv_comanda_item;
DELETE FROM pdv_comanda;

-- pagamentos online (filhos de pagamento, depois pagamento)
DELETE FROM pagamento_auditoria;
DELETE FROM pagamento_reembolso;
DELETE FROM pagamento_tentativa;
DELETE FROM pagamento;

-- consumo e filhos
DELETE FROM adicional_consumo;
DELETE FROM item_consumido;
DELETE FROM reembolso;
DELETE FROM consumo;

-- lançamento financeiro (refs cliente + reserva, NO ACTION)
DELETE FROM lancamento;

-- demais dependentes NO ACTION de reserva
DELETE FROM distribuicao_reserva;
DELETE FROM inna_mensagem;
DELETE FROM lgpd_solicitacao;

-- reservas: CASCADE leva avaliacao, cafe_presenca, fnrh, fnrh_transmissao,
-- reserva_acompanhante; SET NULL em fila_envio.idreserva, fiscal_documento
DELETE FROM reserva;

-- clientes: CASCADE leva cliente_documento, cliente_fidelidade;
-- SET NULL em fila_envio.idcliente
DELETE FROM cliente;



-- Sequências zeradas — primeira reserva real lança como Nº 1
ALTER SEQUENCE reserva_id_seq RESTART WITH 1;
ALTER SEQUENCE cliente_id_seq RESTART WITH 1;
ALTER SEQUENCE consumo_id_seq RESTART WITH 1;
ALTER SEQUENCE lancamento_id_seq RESTART WITH 1;
ALTER SEQUENCE baixa_lancamento_id_seq RESTART WITH 1;

COMMIT;
