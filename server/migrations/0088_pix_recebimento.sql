-- Chave Pix do dono para recebimento DIRETO (sem gateway — o hóspede paga
-- na conta da pousada e a recepção confirma manualmente com comprovante).
--
-- pix_tipo: cpf | cnpj | email | telefone | aleatoria — orienta máscara e
-- validação na UI; a chave em si é texto livre (EVP aleatória é UUID).
-- pix_beneficiario/cidade alimentam o payload BR Code (EMV) do copia-e-cola;
-- cidade tem fallback no endereço do estabelecimento.
ALTER TABLE estabelecimento
    ADD COLUMN IF NOT EXISTS pix_chave        TEXT,
    ADD COLUMN IF NOT EXISTS pix_tipo         TEXT,
    ADD COLUMN IF NOT EXISTS pix_beneficiario TEXT,
    ADD COLUMN IF NOT EXISTS pix_banco        TEXT;

COMMENT ON COLUMN estabelecimento.pix_chave IS
    'Chave Pix de recebimento direto — exibida no link de pagamento e no balcão.';
