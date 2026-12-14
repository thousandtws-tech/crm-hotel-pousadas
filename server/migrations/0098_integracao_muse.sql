-- Expand only provider constraints. No data or defaults changed.
ALTER TABLE integracao DROP CONSTRAINT integracao_provedor_check;
ALTER TABLE integracao ADD CONSTRAINT integracao_provedor_check CHECK (provedor IN
('stripe','pagbank','mercadopago','zapi','spedy','didit','channex','infobip','serpro','resend','google','openai','anthropic','xai','muse'));
ALTER TABLE ai_modelo DROP CONSTRAINT ai_modelo_provedor_check;
ALTER TABLE ai_modelo ADD CONSTRAINT ai_modelo_provedor_check CHECK (provedor IN ('openai','anthropic','xai','muse'));
ALTER TABLE ai_conversa DROP CONSTRAINT ai_conversa_provedor_check;
ALTER TABLE ai_conversa ADD CONSTRAINT ai_conversa_provedor_check CHECK (provedor IN ('openai','anthropic','xai','muse'));
ALTER TABLE ai_uso DROP CONSTRAINT ai_uso_provedor_check;
ALTER TABLE ai_uso ADD CONSTRAINT ai_uso_provedor_check CHECK (provedor IN ('openai','anthropic','xai','muse'));
ALTER TABLE ai_agente DROP CONSTRAINT ai_agente_provedor_check;
ALTER TABLE ai_agente ADD CONSTRAINT ai_agente_provedor_check CHECK (provedor IN ('openai','anthropic','xai','muse'));