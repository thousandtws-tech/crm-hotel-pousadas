-- Conversas vinculadas ao protocolo, sem importar histórico antigo.
CREATE TABLE atendimento_wa_mensagem (
 id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
 idatendimento bigint NOT NULL REFERENCES atendimento(id) ON DELETE CASCADE,
 texto text NOT NULL,
 direcao text NOT NULL CHECK (direcao IN ('entrada','saida')),
 wamid text UNIQUE,
 idenvio bigint UNIQUE REFERENCES fila_envio(id) ON DELETE CASCADE,
 criado_em timestamptz NOT NULL DEFAULT now(),
 CHECK ((direcao='entrada' AND wamid IS NOT NULL AND idenvio IS NULL)
     OR (direcao='saida' AND wamid IS NULL AND idenvio IS NOT NULL))
);
CREATE INDEX atendimento_wa_protocolo_id ON atendimento_wa_mensagem(idatendimento, id DESC);
CREATE INDEX atendimento_wa_telefone ON atendimento(telefone)
 WHERE origem='whatsapp' AND status IN ('aberto','escalado','em_atendimento');
CREATE TABLE atendimento_wa_leitura (
 idatendimento bigint NOT NULL REFERENCES atendimento(id) ON DELETE CASCADE,
 idfuncionario bigint NOT NULL REFERENCES funcionario(id) ON DELETE CASCADE,
 ultimo_id bigint NOT NULL,
 PRIMARY KEY(idatendimento,idfuncionario)
);
