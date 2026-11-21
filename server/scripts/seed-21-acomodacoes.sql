-- =============================================================================
-- Seed REAL — Pousada Espírito do Mar (mapa de camas + tarifário enviados
-- pela pousada):
--
--   Térreo (andar 0):      quartos 01–10  · 35 lugares
--   Pavimento superior (1): quartos 11–21 · 34 lugares
--   Total: 21 quartos · 69 lugares
--
-- Configurações (capacidade pela planilha — casal/king = 2, beliche = 2):
--   Casal + Solteiro            Q 01–04, 13, 17–21  (cap 3)
--   Três Solteiros              Q 06, 08, 12        (cap 3)
--   Quatro Solteiros            Q 05                (cap 4)
--   Casal + Beliche             Q 07, 09, 14        (cap 4)
--   Casal + Beliche + Solteiro  Q 10, 15            (cap 5)
--   Casal King                  Q 11, 16            (cap 2)
--
-- Tarifário (diária com café da manhã):
--   · permanente (a partir de 01/12/2026), domingo–quinta e sexta–sábado
--   · janela de lançamento 23–30/11/2026 (inicio/fim na faixa)
--   Resolução por noite: tarifa_periodo > faixa da janela > faixa
--   permanente (fds/dom–qui conforme o dia) > acomodacao.valor.
--
-- Idempotente: ON CONFLICT pula o que já existir.
-- Uso: psql "$DATABASE_URL" -v ON_ERROR_STOP=1 -f server/scripts/seed-21-acomodacoes.sql
-- =============================================================================
BEGIN;

-- tipos por configuração de camas -------------------------------------------
INSERT INTO tipo_acomodacao (nome) VALUES
    ('Casal + Solteiro'),
    ('Três Solteiros'),
    ('Quatro Solteiros'),
    ('Casal + Beliche'),
    ('Casal + Beliche + Solteiro'),
    ('Casal King')
ON CONFLICT (nome) DO NOTHING;

-- tipos do catálogo antigo que ficaram sem unidade ---------------------------
DELETE FROM tipo_acomodacao t
 WHERE t.nome IN ('Standard', 'Luxo', 'Suíte Master', 'Superior Vista Mar',
                  'Suíte Família')
   AND NOT EXISTS (SELECT 1 FROM acomodacao a WHERE a.idtipo_acomodacao = t.id);

-- quartos --------------------------------------------------------------------
WITH tipos(nome, cap, valor_base, cor, camas, sub, curta) AS (VALUES
    ('Casal + Solteiro',           3, 350.00, '#5B8A9C',
        '1 cama de casal + 1 cama de solteiro',
        'Casal ou até 3 hóspedes com conforto e praticidade',
        'Quarto com 1 cama de casal e 1 cama de solteiro, ideal para casais e pequenas famílias.'),
    ('Três Solteiros',             3, 350.00, '#0F4C5C',
        '3 camas de solteiro',
        'Três camas de solteiro para amigos ou família',
        'Quarto com 3 camas de solteiro para até 3 hóspedes.'),
    ('Quatro Solteiros',           4, 350.00, '#8A5A1E',
        '4 camas de solteiro',
        'Quatro camas de solteiro para grupos e famílias',
        'Quarto com 4 camas de solteiro para até 4 hóspedes.'),
    ('Casal + Beliche',            4, 350.00, '#0F766E',
        '1 cama de casal + 1 beliche',
        'Casal mais beliche — ótimo para famílias de até 4',
        'Quarto com 1 cama de casal e 1 beliche para até 4 hóspedes.'),
    ('Casal + Beliche + Solteiro', 5, 350.00, '#B45309',
        '1 cama de casal + 1 beliche + 1 cama de solteiro',
        'O quarto da família toda — até 5 hóspedes',
        'Quarto com 1 cama de casal, 1 beliche e 1 cama de solteiro para até 5 hóspedes.'),
    ('Casal King',                 2, 400.00, '#6D28D9',
        '1 cama king de casal',
        'Cama king para duas pessoas',
        'Quarto com 1 cama king de casal para 2 hóspedes.')
),
quartos(numero, tipo) AS (VALUES
    (1,  'Casal + Solteiro'),           (2,  'Casal + Solteiro'),
    (3,  'Casal + Solteiro'),           (4,  'Casal + Solteiro'),
    (5,  'Quatro Solteiros'),           (6,  'Três Solteiros'),
    (7,  'Casal + Beliche'),            (8,  'Três Solteiros'),
    (9,  'Casal + Beliche'),            (10, 'Casal + Beliche + Solteiro'),
    (11, 'Casal King'),                 (12, 'Três Solteiros'),
    (13, 'Casal + Solteiro'),           (14, 'Casal + Beliche'),
    (15, 'Casal + Beliche + Solteiro'), (16, 'Casal King'),
    (17, 'Casal + Solteiro'),           (18, 'Casal + Solteiro'),
    (19, 'Casal + Solteiro'),           (20, 'Casal + Solteiro'),
    (21, 'Casal + Solteiro')
)
INSERT INTO acomodacao (idtipo_acomodacao, nome, numero, valor, capacidade,
                        descricao, cor, andar)
SELECT t.id,
       'Quarto ' || lpad(q.numero::text, 2, '0'),
       q.numero,
       c.valor_base,
       c.cap,
       c.curta,
       c.cor,
       CASE WHEN q.numero <= 10 THEN 0 ELSE 1 END
FROM quartos q
JOIN tipos c ON c.nome = q.tipo
JOIN tipo_acomodacao t ON t.nome = q.tipo
ON CONFLICT (numero) DO NOTHING;

-- páginas CMS (Site / Quartos) — uma por quarto, já publicadas ---------------
WITH tipos(nome, camas, sub, curta) AS (VALUES
    ('Casal + Solteiro',           '1 cama de casal + 1 cama de solteiro',
        'Casal ou até 3 hóspedes com conforto e praticidade',
        'Quarto com 1 cama de casal e 1 cama de solteiro, ideal para casais e pequenas famílias.'),
    ('Três Solteiros',             '3 camas de solteiro',
        'Três camas de solteiro para amigos ou família',
        'Quarto com 3 camas de solteiro para até 3 hóspedes.'),
    ('Quatro Solteiros',           '4 camas de solteiro',
        'Quatro camas de solteiro para grupos e famílias',
        'Quarto com 4 camas de solteiro para até 4 hóspedes.'),
    ('Casal + Beliche',            '1 cama de casal + 1 beliche',
        'Casal mais beliche — ótimo para famílias de até 4',
        'Quarto com 1 cama de casal e 1 beliche para até 4 hóspedes.'),
    ('Casal + Beliche + Solteiro', '1 cama de casal + 1 beliche + 1 cama de solteiro',
        'O quarto da família toda — até 5 hóspedes',
        'Quarto com 1 cama de casal, 1 beliche e 1 cama de solteiro para até 5 hóspedes.'),
    ('Casal King',                 '1 cama king de casal',
        'Cama king para duas pessoas',
        'Quarto com 1 cama king de casal para 2 hóspedes.')
)
INSERT INTO acomodacao_cms (
    idacomodacao, slug, subtitulo, descricao_curta, camas, banheiros,
    vista, andar, comodidades, status, destaque, ordem, publicado_em
)
SELECT a.id,
       'quarto-' || lpad(a.numero::text, 2, '0'),
       c.sub,
       c.curta,
       c.camas,
       1,
       CASE WHEN a.andar = 0 THEN 'Acesso direto ao pátio e à piscina'
            ELSE 'Vista para o pátio' END,
       CASE WHEN a.andar = 0 THEN 'Térreo' ELSE 'Pavimento superior' END,
       '["Wi-Fi","Ar-condicionado","TV","Frigobar","Café da manhã incluso"]'::jsonb,
       'publicado',
       a.numero IN (1, 5, 11, 15),   -- vitrine: um representante por perfil
       a.numero,
       now()
FROM acomodacao a
JOIN tipo_acomodacao t ON t.id = a.idtipo_acomodacao
JOIN tipos c ON c.nome = t.nome
ON CONFLICT (idacomodacao) DO NOTHING;

-- tarifas por ocupação --------------------------------------------------------
-- Escada por nº de hóspedes; hóspede a menos cai na faixa inferior e 1
-- hóspede paga a faixa de 2 (resolução "maior faixa <= N / menor faixa").
WITH cfg(nome, cap, p2_sem, p2_fds, pr2_sem, pr2_fds) AS (VALUES
    -- tipo, capacidade, 2p permanente semana/fds, 2p lançamento semana/fds
    ('Casal + Solteiro',           3, 350, 450, 300, 400),
    ('Três Solteiros',             3, 350, 450, 300, 400),
    ('Quatro Solteiros',           4, 350, 450, 300, 400),
    ('Casal + Beliche',            4, 350, 450, 300, 400),
    ('Casal + Beliche + Solteiro', 5, 350, 450, 300, 400),
    ('Casal King',                 2, 400, 500, 350, 450)),
-- degraus 3..5 hóspedes — iguais para todos os tipos não-king
perm_sem(h, valor) AS (VALUES (3, 440), (4, 530), (5, 620)),
perm_fds(h, valor) AS (VALUES (3, 560), (4, 670), (5, 780)),
promo_sem(h, valor) AS (VALUES (3, 390), (4, 480), (5, 570)),
promo_fds(h, valor) AS (VALUES (3, 510), (4, 620), (5, 730)),
faixas AS (
    SELECT c.nome, g.h, FALSE AS fds, COALESCE(p.valor, c.p2_sem) AS valor,
           NULL::date AS ini, NULL::date AS fim,
           'Domingo a quinta' AS rot
      FROM cfg c CROSS JOIN generate_series(2, c.cap) AS g(h)
      LEFT JOIN perm_sem p ON p.h = g.h
    UNION ALL
    SELECT c.nome, g.h, TRUE, COALESCE(p.valor, c.p2_fds), NULL, NULL,
           'Sexta e sábado'
      FROM cfg c CROSS JOIN generate_series(2, c.cap) AS g(h)
      LEFT JOIN perm_fds p ON p.h = g.h
    UNION ALL
    SELECT c.nome, g.h, FALSE, COALESCE(p.valor, c.pr2_sem),
           DATE '2026-11-23', DATE '2026-11-30',
           'Lançamento 23–30/11 · domingo a quinta'
      FROM cfg c CROSS JOIN generate_series(2, c.cap) AS g(h)
      LEFT JOIN promo_sem p ON p.h = g.h
    UNION ALL
    SELECT c.nome, g.h, TRUE, COALESCE(p.valor, c.pr2_fds),
           DATE '2026-11-23', DATE '2026-11-30',
           'Lançamento 23–30/11 · sexta e sábado'
      FROM cfg c CROSS JOIN generate_series(2, c.cap) AS g(h)
      LEFT JOIN promo_fds p ON p.h = g.h
)
INSERT INTO tarifa_ocupacao
    (idtipo_acomodacao, hospedes, valor, fim_semana, inicio, fim, rotulo)
SELECT t.id, f.h, f.valor, f.fds, f.ini, f.fim, f.rot
FROM faixas f
JOIN tipo_acomodacao t ON t.nome = f.nome
ON CONFLICT DO NOTHING;

COMMIT;

-- conferência -----------------------------------------------------------------
SELECT t.nome AS tipo, COUNT(*) AS quartos,
       string_agg(lpad(a.numero::text, 2, '0'), ', ' ORDER BY a.numero) AS nums,
       SUM(a.capacidade) AS lugares
  FROM acomodacao a JOIN tipo_acomodacao t ON t.id = a.idtipo_acomodacao
 GROUP BY t.nome ORDER BY t.nome;

SELECT COUNT(*) AS total_quartos, SUM(capacidade) AS total_lugares
  FROM acomodacao;

SELECT COUNT(*) AS faixas_tarifa FROM tarifa_ocupacao;
