WITH filtradas AS (
    SELECT c.ordem, c.reserva, c.comanda, c.descricao, c.status, c.metodo, c.parcelas,
           c.centavos, c.paga, c.estornada, c.transacao, c.recibo, c.slug, cl.nome AS hospede
    FROM infinitepay_cobranca c
    LEFT JOIN reserva r ON r.id = c.reserva
    LEFT JOIN pdv_comanda p ON p.id = c.comanda
    LEFT JOIN cliente cl ON cl.id = coalesce(r.idcliente, p.idcliente) AND cl.anonimizado_em IS NULL
    WHERE c.status IN ('paga','estornada') AND c.paga IS NOT NULL
      AND ($1::date IS NULL OR c.paga >= ($1::date::timestamp AT TIME ZONE 'America/Sao_Paulo'))
      AND ($2::date IS NULL OR c.paga < (($2::date + 1)::timestamp AT TIME ZONE 'America/Sao_Paulo'))
      AND ($3::text IS NULL OR c.metodo = $3)
      AND ($4::text IS NULL OR c.status = $4)
      AND ($5::text IS NULL OR strpos(lower(concat_ws(' ', cl.nome, c.descricao, c.ordem,
          c.transacao, c.reserva, c.comanda)), lower($5)) > 0)
), pagina AS (
    SELECT * FROM filtradas ORDER BY paga DESC, ordem DESC LIMIT 25 OFFSET $6
), detalhes AS (
    SELECT p.ordem, p.reserva, p.comanda, p.descricao, p.hospede, p.metodo, p.parcelas,
           p.centavos, p.paga, p.estornada, p.transacao, p.status,
           coalesce(p.recibo, (
               SELECT e.recibo FROM infinitepay_evento e
               WHERE e.ordem = p.ordem AND e.transacao = p.transacao AND e.slug = p.slug
                 AND e.evento IN ('paid','settled') AND e.recibo IS NOT NULL
               ORDER BY e.evento LIMIT 1
           )) AS recibo
    FROM pagina p
)
SELECT jsonb_build_object(
    'total', count(*),
    'pagos', coalesce(sum(centavos) FILTER (WHERE status = 'paga'), 0),
    'estornados', coalesce(sum(centavos) FILTER (WHERE status = 'estornada'), 0),
    'itens', coalesce((SELECT jsonb_agg(d ORDER BY paga DESC, ordem DESC) FROM detalhes d), '[]'::jsonb)
) FROM filtradas
