-- =============================================================================
-- Seed REAL — Pousada Espírito do Mar (mapa oficial de acomodações enviado
-- pela pousada):
--
--   Térreo (andar 0):      quartos 01–10  · 35 lugares
--   Pavimento superior (1): quartos 11–21 · 34 lugares
--   Total: 21 quartos · 69 lugares
--
-- Categorias oficiais (o que hóspede e recepção veem):
--   Standard · 13 quartos · até 3 pessoas   01–04, 06, 08, 12, 13, 17–21
--   Família  ·  6 quartos · 4 ou 5 pessoas  05, 07, 09, 10, 14, 15
--   King     ·  2 quartos · até 2 pessoas   11, 16
--
-- A configuração de camas é texto descritivo por quarto (CMS `camas`), não
-- mais o "tipo" — o tipo agora é a categoria do mapa.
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

-- categorias oficiais ---------------------------------------------------------
INSERT INTO tipo_acomodacao (nome) VALUES
    ('Standard'), ('Família'), ('King')
ON CONFLICT (nome) DO NOTHING;

-- quartos (numero, categoria, capacidade, camas, cor) ---------------------------
WITH quartos(numero, tipo, cap, camas, cor) AS (VALUES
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
    (21, 'Standard', 3, '1 cama de casal + 1 cama de solteiro',            '#5B8A9C')
)
INSERT INTO acomodacao (idtipo_acomodacao, nome, numero, valor, capacidade,
                        descricao, cor, andar)
SELECT t.id,
       'Quarto ' || lpad(q.numero::text, 2, '0'),
       q.numero,
       CASE WHEN q.tipo = 'King' THEN 400.00 ELSE 350.00 END,
       q.cap,
       'Quarto ' || q.tipo || ' para até ' || q.cap || ' hóspedes.',
       q.cor,
       CASE WHEN q.numero <= 10 THEN 0 ELSE 1 END
FROM quartos q
JOIN tipo_acomodacao t ON t.nome = q.tipo
ON CONFLICT (numero) DO NOTHING;

-- páginas CMS (Site / Quartos) — uma por quarto, já publicadas ---------------
WITH quartos(numero, tipo, cap, camas) AS (VALUES
    (1,  'Standard', 3, '1 cama de casal + 1 cama de solteiro'),
    (2,  'Standard', 3, '1 cama de casal + 1 cama de solteiro'),
    (3,  'Standard', 3, '1 cama de casal + 1 cama de solteiro'),
    (4,  'Standard', 3, '1 cama de casal + 1 cama de solteiro'),
    (5,  'Família',  4, '4 camas de solteiro'),
    (6,  'Standard', 3, '3 camas de solteiro'),
    (7,  'Família',  4, '1 cama de casal + 1 beliche'),
    (8,  'Standard', 3, '3 camas de solteiro'),
    (9,  'Família',  4, '1 cama de casal + 1 beliche'),
    (10, 'Família',  5, '1 cama de casal + 1 beliche + 1 cama de solteiro'),
    (11, 'King',     2, '1 cama king de casal'),
    (12, 'Standard', 3, '3 camas de solteiro'),
    (13, 'Standard', 3, '1 cama de casal + 1 cama de solteiro'),
    (14, 'Família',  4, '1 cama de casal + 1 beliche'),
    (15, 'Família',  5, '1 cama de casal + 1 beliche + 1 cama de solteiro'),
    (16, 'King',     2, '1 cama king de casal'),
    (17, 'Standard', 3, '1 cama de casal + 1 cama de solteiro'),
    (18, 'Standard', 3, '1 cama de casal + 1 cama de solteiro'),
    (19, 'Standard', 3, '1 cama de casal + 1 cama de solteiro'),
    (20, 'Standard', 3, '1 cama de casal + 1 cama de solteiro'),
    (21, 'Standard', 3, '1 cama de casal + 1 cama de solteiro')
)
INSERT INTO acomodacao_cms (
    idacomodacao, slug, subtitulo, descricao_curta, camas, banheiros,
    vista, andar, comodidades, status, destaque, ordem, publicado_em
)
SELECT a.id,
       'quarto-' || lpad(a.numero::text, 2, '0'),
       q.tipo || ' · até ' || q.cap || ' hóspedes',
       'Quarto ' || q.tipo || ' para até ' || q.cap || ' hóspedes.',
       q.camas,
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
JOIN quartos q ON q.numero = a.numero
ON CONFLICT (idacomodacao) DO NOTHING;

-- tarifas por ocupação --------------------------------------------------------
-- Escada por nº de hóspedes; hóspede a menos cai na faixa inferior e 1
-- hóspede paga a faixa de 2 (resolução "maior faixa <= N / menor faixa").
WITH cfg(nome, cap, p2_sem, p2_fds, pr2_sem, pr2_fds) AS (VALUES
    -- categoria, ocupação máx., 2p permanente semana/fds, 2p lançamento
    ('Standard', 3, 350, 450, 300, 400),
    ('Família',  5, 350, 450, 300, 400),
    ('King',     2, 400, 500, 350, 450)),
-- degraus 3..5 hóspedes — iguais para Standard e Família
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

-- tipos de catálogos anteriores que ficaram sem unidade ------------------------
DELETE FROM tipo_acomodacao t
 WHERE t.nome IN ('Luxo', 'Suíte Master', 'Superior Vista Mar', 'Suíte Família',
                  'Casal + Solteiro', 'Três Solteiros', 'Quatro Solteiros',
                  'Casal + Beliche', 'Casal + Beliche + Solteiro', 'Casal King')
   AND NOT EXISTS (SELECT 1 FROM acomodacao a WHERE a.idtipo_acomodacao = t.id)
   AND NOT EXISTS (SELECT 1 FROM tarifa_ocupacao o WHERE o.idtipo_acomodacao = t.id);

COMMIT;

-- conferência -----------------------------------------------------------------
SELECT t.nome AS categoria, COUNT(*) AS quartos,
       string_agg(lpad(a.numero::text, 2, '0'), ', ' ORDER BY a.numero) AS nums,
       SUM(a.capacidade) AS lugares
  FROM acomodacao a JOIN tipo_acomodacao t ON t.id = a.idtipo_acomodacao
 GROUP BY t.nome ORDER BY t.nome;

SELECT COUNT(*) AS total_quartos, SUM(capacidade) AS total_lugares
  FROM acomodacao;

SELECT COUNT(*) AS faixas_tarifa FROM tarifa_ocupacao;
