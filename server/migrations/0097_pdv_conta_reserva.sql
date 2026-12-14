-- A reserva identifica a estadia também quando a acomodação não usa a tabela
-- legada quarto. Preserva comandas antigas e as validações dos outros tipos.
ALTER TABLE pdv_comanda
    DROP CONSTRAINT pdv_comanda_check,
    ADD CONSTRAINT pdv_comanda_destino_check CHECK (
        (tipo = 'mesa' AND idmesa IS NOT NULL)
        OR (tipo = 'quarto' AND (idquarto IS NOT NULL OR idreserva IS NOT NULL))
        OR tipo = 'balcao'
    );
