-- 0077: Google entra como provedor gerenciado (OAuth 2.0) no módulo de
-- Integrações — Google Integration Hub (Marketing, Maps, Produtividade).
ALTER TABLE integracao DROP CONSTRAINT integracao_provedor_check;
ALTER TABLE integracao ADD CONSTRAINT integracao_provedor_check
  CHECK (provedor IN (
    'stripe', 'pagbank', 'mercadopago', 'zapi', 'spedy', 'didit',
    'channex', 'infobip', 'serpro', 'resend', 'google'
  ));
