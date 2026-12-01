-- =============================================================================
-- Migração ONE-OFF — alinhamento das categorias oficiais em produção.
--
-- Produção ficou na taxonomia antiga de tipos (configuração de camas); o seed
-- seed-21-acomodacoes.sql é insert-only e nunca reclassificou os quartos
-- existentes. Este script leva o banco ao estado-alvo do seed:
--
--   · tipos oficiais: Standard (01-04,06,08,12,13,17-21), Família (05,07,09,
--     10,14,15), King (11,16)
--   · acomodacao.nome = categoria (pedido do dono — o número já aparece
--     ao lado do nome em toda a UI: "Standard Nº 02")
--   · tarifa_ocupacao permanente nas categorias oficiais (dom-qui / sex-sáb)
--   · CMS (subtitulo/descricao_curta/camas) e descricao no padrão do seed
--   · tipos antigos sem quarto são DESATIVADOS (não deletados — reversível;
--     as faixas de tarifa antigas ficam preservadas como histórico)
--
-- Desvios conscientes do seed:
--   · janela de lançamento 23–30/11/2026 NÃO é criada — expirou em 30/11,
--     linhas mortas que nunca casariam com noite alguma
--   · tipos antigos não são deletados (o seed deletaria) — delete é
--     irreversível e a desativação já os some da operação
--
-- Segurança: transação única com validação por DO blocks — qualquer desvio
-- aborta e faz rollback de tudo. Rode APÓS o backup das 4 tabelas.
-- Uso: psql "$DATABASE_URL" -v ON_ERROR_STOP=1 -f alinhar-categorias-oficiais.sql
-- =============================================================================
BEGIN;

-- precondições ---------------------------------------------------------------
DO $$
DECLARE n int;
BEGIN
    SELECT COUNT(*) INTO n FROM acomodacao WHERE numero BETWEEN 1 AND 21;
    IF n <> 21 THEN
        RAISE EXCEPTION 'precondição falhou: esperados 21 quartos 1-21, achei %', n;
    END IF;
    IF NOT EXISTS (SELECT 1 FROM acomodacao WHERE numero = 100) THEN
        RAISE EXCEPTION 'precondição falhou: unidade 100 (Pousada completa) ausente';
    END IF;
END $$;

-- mapa oficial (fonte única de verdade — mesmo do seed) -----------------------
CREATE TEMP TABLE mapa_quartos(
    numero int PRIMARY KEY, tipo text, cap int, camas text, cor text
) ON COMMIT DROP;
INSERT INTO mapa_quartos VALUES
    (1,  'Standard', 3, '1 cama de casal + 1 cama de solteiro',            '#5B8A9C'),
    (2,  'Standard', 3, '1 cama de casal + 1 cama de solteiro',            '#5B8A9C'),
    (3,  'Standard', 3, '1 cama de casal + 1 cama de solteiro',            '#5B8A9C'),
    (4,  'Standard', 3, '1 cama de casal + 1 cama de solteiro',            '#5B8A9C'),
    (5,  'Família',  4, '4 camas de solteiro',                             '#B45309'),
    (6,  'Standard', 3, '3 camas de solteiro',                             '#5B8A9C'),
    (7,  'Família',  4, '1 cama de casal + 1 beliche',                     '#B45309'),
    (8,  'Standard', 3, '3 camas de solteiro',                             '#5B8A9C'),
    (9,  'Família',  4, '1 cama de casal + 1 beliche',                     '#B45309'),
    (10, 'Família',  5, '1 cama de casal + 1 beliche + 1 cama de solteiro','#B45309'),
    (11, 'King',     2, '1 cama king de casal',                            '#6D28D9'),
    (12, 'Standard', 3, '3 camas de solteiro',                             '#5B8A9C'),
    (13, 'Standard', 3, '1 cama de casal + 1 cama de solteiro',            '#5B8A9C'),
    (14, 'Família',  4, '1 cama de casal + 1 beliche',                     '#B45309'),
    (15, 'Família',  5, '1 cama de casal + 1 beliche + 1 cama de solteiro','#B45309'),
    (16, 'King',     2, '1 cama king de casal',                            '#6D28D9'),
    (17, 'Standard', 3, '1 cama de casal + 1 cama de solteiro',            '#5B8A9C'),
    (18, 'Standard', 3, '1 cama de casal + 1 cama de solteiro',            '#5B8A9C'),
    (19, 'Standard', 3, '1 cama de casal + 1 cama de solteiro',            '#5B8A9C'),
    (20, 'Standard', 3, '1 cama de casal + 1 cama de solteiro',            '#5B8A9C'),
    (21, 'Standard', 3, '1 cama de casal + 1 cama de solteiro',            '#5B8A9C');

-- 1) tipos oficiais ------------------------------------------------------------
INSERT INTO tipo_acomodacao (nome) VALUES
    ('Standard'), ('Família'), ('King')
ON CONFLICT (nome) DO NOTHING;
-- se já existirem desativados, reativa
UPDATE tipo_acomodacao SET ativo = TRUE WHERE nome IN ('Standard','Família','King');

-- 2) tarifa por ocupação permanente nas categorias oficiais -------------------
--    (sem janela de lançamento — expirada; resolução: fds = sex/sáb)
WITH cfg(nome, cap, p2_sem, p2_fds) AS (VALUES
    ('Standard', 3, 350, 450),
    ('Família',  5, 350, 450),
    ('King',     2, 400, 500)),
perm_sem(h, valor) AS (VALUES (3, 440), (4, 530), (5, 620)),
perm_fds(h, valor) AS (VALUES (3, 560), (4, 670), (5, 780)),
faixas AS (
    SELECT c.nome, g.h, FALSE AS fds, COALESCE(p.valor, c.p2_sem) AS valor
      FROM cfg c CROSS JOIN generate_series(2, c.cap) AS g(h)
      LEFT JOIN perm_sem p ON p.h = g.h
    UNION ALL
    SELECT c.nome, g.h, TRUE, COALESCE(p.valor, c.p2_fds)
      FROM cfg c CROSS JOIN generate_series(2, c.cap) AS g(h)
      LEFT JOIN perm_fds p ON p.h = g.h
)
INSERT INTO tarifa_ocupacao
    (idtipo_acomodacao, hospedes, valor, fim_semana, inicio, fim, rotulo)
SELECT t.id, f.h, f.valor, f.fds, NULL, NULL,
       CASE WHEN f.fds THEN 'Sexta e sábado' ELSE 'Domingo a quinta' END
FROM faixas f
JOIN tipo_acomodacao t ON t.nome = f.nome
ON CONFLICT DO NOTHING;

-- 3) quartos: tipo oficial + nome = categoria + ficha do seed ------------------
UPDATE acomodacao a
SET idtipo_acomodacao = t.id,
    nome              = m.tipo,
    valor             = CASE WHEN m.tipo = 'King' THEN 400.00 ELSE 350.00 END,
    capacidade        = m.cap,
    descricao         = 'Quarto ' || m.tipo || ' para até ' || m.cap || ' hóspedes.',
    cor               = m.cor,
    andar             = CASE WHEN a.numero <= 10 THEN 0 ELSE 1 END,
    atualizado_em     = now()
FROM mapa_quartos m
JOIN tipo_acomodacao t ON t.nome = m.tipo
WHERE a.numero = m.numero;

-- 4) CMS — subtitulo/descricao_curta/camas no padrão oficial -------------------
UPDATE acomodacao_cms c
SET subtitulo       = m.tipo || ' · até ' || m.cap || ' hóspedes',
    descricao_curta = 'Quarto ' || m.tipo || ' para até ' || m.cap || ' hóspedes.',
    camas           = m.camas
FROM mapa_quartos m
JOIN acomodacao a ON a.numero = m.numero
WHERE c.idacomodacao = a.id;

-- 5) tipos antigos sem quarto → desativados (reversível; faixas preservadas) --
UPDATE tipo_acomodacao t
SET ativo = FALSE
WHERE t.nome NOT IN ('Standard', 'Família', 'King', 'Pousada completa')
  AND NOT EXISTS (SELECT 1 FROM acomodacao a WHERE a.idtipo_acomodacao = t.id);

-- validação final — qualquer desvio aborta a transação -------------------------
DO $$
DECLARE
    n int;
    dist text;
BEGIN
    SELECT COUNT(*) INTO n FROM acomodacao a
    JOIN tipo_acomodacao t ON t.id = a.idtipo_acomodacao
    WHERE a.numero BETWEEN 1 AND 21 AND a.nome = t.nome
      AND t.nome IN ('Standard','Família','King');
    IF n <> 21 THEN
        RAISE EXCEPTION 'validação falhou: % quartos com nome=categoria oficial (esperado 21)', n;
    END IF;

    SELECT string_agg(par, ' ' ORDER BY par) INTO dist
    FROM (SELECT t.nome || '=' || COUNT(*)::text AS par
          FROM acomodacao a
          JOIN tipo_acomodacao t ON t.id = a.idtipo_acomodacao
          WHERE a.numero BETWEEN 1 AND 21
          GROUP BY t.nome) s;
    IF dist <> 'Família=6 King=2 Standard=13' THEN
        RAISE EXCEPTION 'validação falhou: distribuição % (esperado Família=6 King=2 Standard=13)', dist;
    END IF;

    SELECT COUNT(*) INTO n FROM tarifa_ocupacao o
    JOIN tipo_acomodacao t ON t.id = o.idtipo_acomodacao
    WHERE t.nome IN ('Standard','Família','King') AND o.inicio IS NULL;
    IF n <> 14 THEN
        RAISE EXCEPTION 'validação falhou: % faixas permanentes oficiais (esperado 14)', n;
    END IF;
END $$;

COMMIT;

-- conferência -----------------------------------------------------------------
SELECT t.nome AS categoria, t.ativo, COUNT(a.id) AS quartos,
       string_agg(lpad(a.numero::text, 2, '0'), ', ' ORDER BY a.numero) AS nums
  FROM tipo_acomodacao t LEFT JOIN acomodacao a ON a.idtipo_acomodacao = t.id
 GROUP BY t.nome, t.ativo ORDER BY t.ativo DESC, t.nome;

SELECT t.nome, o.hospedes, o.valor, o.fim_semana
  FROM tarifa_ocupacao o JOIN tipo_acomodacao t ON t.id = o.idtipo_acomodacao
 WHERE t.nome IN ('Standard','Família','King')
 ORDER BY t.nome, o.fim_semana, o.hospedes;
