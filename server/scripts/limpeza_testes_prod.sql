CREATE TABLE IF NOT EXISTS backup_20261201_limpeza_cliente AS SELECT * FROM cliente;
CREATE TABLE IF NOT EXISTS backup_20261201_limpeza_reserva AS SELECT * FROM reserva;
CREATE TABLE IF NOT EXISTS backup_20261201_limpeza_consumo AS SELECT * FROM consumo;
CREATE TABLE IF NOT EXISTS backup_20261201_limpeza_lancamento AS SELECT * FROM lancamento;
CREATE TABLE IF NOT EXISTS backup_20261201_limpeza_baixa AS SELECT * FROM baixa_lancamento;
CREATE TABLE IF NOT EXISTS backup_20261201_limpeza_pagamento AS SELECT * FROM pagamento;

BEGIN;
DELETE FROM conciliacao;
DELETE FROM extrato_item WHERE idbaixa IN (SELECT id FROM baixa_lancamento);
DELETE FROM baixa_lancamento;

DELETE FROM estoque_nfe WHERE idlancamento IN (SELECT id FROM lancamento);
DELETE FROM lavanderia_lote WHERE idlancamento IN (SELECT id FROM lancamento);
DELETE FROM pedido_compra_item WHERE idpedido IN (SELECT id FROM pedido_compra);
DELETE FROM pedido_compra WHERE idlancamento IN (SELECT id FROM lancamento);
DELETE FROM pdv_comissao;
DELETE FROM pdv_comanda_item;
DELETE FROM pdv_comanda;

DELETE FROM pagamento_auditoria;
DELETE FROM pagamento_reembolso;
DELETE FROM pagamento_tentativa;
DELETE FROM pagamento;

DELETE FROM adicional_consumo;
DELETE FROM item_consumido;
DELETE FROM reembolso;
DELETE FROM consumo;

DELETE FROM lancamento;

DELETE FROM distribuicao_reserva;
DELETE FROM inna_mensagem;
DELETE FROM lgpd_solicitacao;

DELETE FROM reserva;

DELETE FROM cliente;

ALTER SEQUENCE reserva_id_seq RESTART WITH 1;
ALTER SEQUENCE cliente_id_seq RESTART WITH 1;
ALTER SEQUENCE consumo_id_seq RESTART WITH 1;
ALTER SEQUENCE lancamento_id_seq RESTART WITH 1;
ALTER SEQUENCE baixa_lancamento_id_seq RESTART WITH 1;

COMMIT;
