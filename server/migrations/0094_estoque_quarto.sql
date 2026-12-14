-- Contagem física por acomodação: catálogo compartilhado, saldos independentes.
CREATE TABLE estoque_quarto (
    idquarto bigint NOT NULL REFERENCES acomodacao(id),
    iditem bigint NOT NULL REFERENCES estoque(id),
    saldo integer NOT NULL DEFAULT 0 CHECK (saldo >= 0),
    meta integer NOT NULL CHECK (meta >= 0),
    PRIMARY KEY (idquarto, iditem)
);

CREATE TABLE estoque_quarto_movimento (
    operacao uuid PRIMARY KEY,
    idquarto bigint NOT NULL,
    iddestino bigint,
    iditem bigint NOT NULL,
    tipo text NOT NULL CHECK (tipo IN ('reposicao','consumo','perda','transferencia','conferencia')),
    quantidade integer NOT NULL CHECK (quantidade >= 0),
    delta integer NOT NULL,
    motivo text NOT NULL,
    idfuncionario bigint NOT NULL REFERENCES funcionario(id),
    criado_em timestamptz NOT NULL DEFAULT now(),
    FOREIGN KEY (idquarto,iditem) REFERENCES estoque_quarto(idquarto,iditem),
    FOREIGN KEY (iddestino,iditem) REFERENCES estoque_quarto(idquarto,iditem),
    CHECK ((tipo = 'transferencia') = (iddestino IS NOT NULL)),
    CHECK (iddestino IS NULL OR iddestino <> idquarto)
);
CREATE INDEX estoque_quarto_mov_origem_idx ON estoque_quarto_movimento(idquarto, criado_em DESC);
CREATE INDEX estoque_quarto_mov_destino_idx ON estoque_quarto_movimento(iddestino, criado_em DESC);

CREATE FUNCTION registrar_estoque_quarto(
    p_operacao uuid, p_quarto bigint, p_destino bigint, p_item bigint,
    p_tipo text, p_qtd integer, p_motivo text, p_ator bigint
) RETURNS void LANGUAGE plpgsql AS $$
DECLARE
    anterior estoque_quarto_movimento%ROWTYPE;
    origem integer;
    destino integer;
    ajuste integer;
    saldo_bloqueado record;
    motivo_limpo text := btrim(coalesce(p_motivo, ''));
BEGIN
    IF p_tipo IS NULL OR p_qtd IS NULL OR p_qtd < 0
       OR (p_tipo <> 'conferencia' AND p_qtd = 0)
       OR p_tipo NOT IN ('reposicao','consumo','perda','transferencia','conferencia')
       OR (p_tipo = 'transferencia') <> (p_destino IS NOT NULL)
       OR p_destino = p_quarto OR char_length(motivo_limpo) > 500
       OR (p_tipo = 'conferencia' AND motivo_limpo !~ '[^[:space:]]') THEN
        RAISE EXCEPTION USING ERRCODE = '22023', MESSAGE = 'Movimentação inválida; confira a quantidade, o destino e o motivo.';
    END IF;
    -- Serializa retries da mesma operação antes de bloquear os saldos.
    PERFORM pg_advisory_xact_lock(hashtextextended('estoque-quarto:' || p_operacao::text, 0));
    SELECT * INTO anterior FROM estoque_quarto_movimento WHERE operacao = p_operacao;
    IF FOUND THEN
        IF ROW(anterior.idquarto, anterior.iddestino, anterior.iditem, anterior.tipo,
               anterior.quantidade, anterior.motivo, anterior.idfuncionario)
           IS DISTINCT FROM ROW(p_quarto, p_destino, p_item, p_tipo, p_qtd, motivo_limpo, p_ator) THEN
            RAISE EXCEPTION USING ERRCODE = '23505', MESSAGE = 'A operação já foi usada com outros dados.';
        END IF;
        RETURN;
    END IF;

    -- Quartos e item devem pertencer ao catálogo ativo; bloqueio em ordem fixa.
    FOR saldo_bloqueado IN
        SELECT eq.idquarto, eq.saldo FROM estoque_quarto eq
        JOIN acomodacao a ON a.id = eq.idquarto AND a.ativo
        JOIN estoque e ON e.id = eq.iditem AND e.ativo
        WHERE eq.iditem = p_item AND (eq.idquarto = p_quarto OR eq.idquarto = p_destino)
        ORDER BY eq.idquarto FOR UPDATE OF eq
    LOOP
        IF saldo_bloqueado.idquarto = p_quarto THEN
            origem := saldo_bloqueado.saldo;
        ELSE
            destino := saldo_bloqueado.saldo;
        END IF;
    END LOOP;
    IF origem IS NULL THEN
        RAISE EXCEPTION USING ERRCODE = 'P0002', MESSAGE = 'Configure o item em um quarto ativo antes de movimentar.';
    END IF;
    IF p_destino IS NOT NULL AND destino IS NULL THEN
        RAISE EXCEPTION USING ERRCODE = 'P0002', MESSAGE = 'Configure o item no quarto de destino antes de transferir.';
    END IF;

    ajuste := CASE p_tipo
        WHEN 'conferencia' THEN p_qtd - origem
        WHEN 'reposicao' THEN p_qtd
        ELSE -p_qtd
    END;
    IF origem::bigint + ajuste NOT BETWEEN 0 AND 2147483647
       OR (destino IS NOT NULL AND destino::bigint + p_qtd > 2147483647) THEN
        RAISE EXCEPTION USING ERRCODE = '22023', MESSAGE = 'Saldo insuficiente ou acima do limite.';
    END IF;

    UPDATE estoque_quarto SET saldo = origem + ajuste WHERE idquarto = p_quarto AND iditem = p_item;
    IF p_destino IS NOT NULL THEN
        UPDATE estoque_quarto SET saldo = destino + p_qtd WHERE idquarto = p_destino AND iditem = p_item;
    END IF;
    INSERT INTO estoque_quarto_movimento
        (operacao,idquarto,iddestino,iditem,tipo,quantidade,delta,motivo,idfuncionario)
    VALUES (p_operacao,p_quarto,p_destino,p_item,p_tipo,p_qtd,ajuste,motivo_limpo,p_ator);
END;
$$;
