-- Mensagem de "pagamento na recepcao" exibida no link de pagamento quando o
-- checkout online esta indisponivel. O dono pode editar o texto ou desativar
-- o aviso nas configuracoes da pousada — NULL = texto padrao do site.
ALTER TABLE estabelecimento
    ADD COLUMN IF NOT EXISTS pagamento_recepcao_ativo BOOLEAN NOT NULL DEFAULT TRUE,
    ADD COLUMN IF NOT EXISTS pagamento_recepcao_msg   TEXT;

COMMENT ON COLUMN estabelecimento.pagamento_recepcao_ativo IS
    'Exibe o aviso de pagamento na recepcao no link publico quando o checkout online esta offline.';
COMMENT ON COLUMN estabelecimento.pagamento_recepcao_msg IS
    'Texto personalizado do aviso — NULL usa o padrao do site.';
