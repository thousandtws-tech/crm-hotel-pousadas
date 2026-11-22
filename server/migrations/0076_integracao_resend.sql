-- A integração Resend (e-mail transacional) entra no módulo de
-- Integrações — API key + webhook_secret no cofre, remetente/domínio
-- na config. Mesmo padrão das 0055/0065: estende o CHECK de
-- integracao.provedor.

ALTER TABLE integracao DROP CONSTRAINT integracao_provedor_check;
ALTER TABLE integracao ADD CONSTRAINT integracao_provedor_check
    CHECK (provedor IN ('stripe', 'pagbank', 'mercadopago', 'zapi', 'spedy', 'didit', 'channex', 'infobip', 'serpro', 'resend'));
