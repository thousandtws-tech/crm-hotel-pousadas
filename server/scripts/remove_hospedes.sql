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

COMMIT;
