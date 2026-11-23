-- Catálogo real da Pousada Espírito do Mar — 21 quartos + "Pousada completa".
-- Idempotente: pode rodar quantas vezes quiser; converge tipos, quartos, CMS e
-- tarifas para o estado aprovado na tabela "Valores para aprovação".
--
-- Tarifas (tarifa_ocupacao, resolvidas noite a noite):
--   Janela A — cobranças de 23 a 30/11/2026
--   Janela B — cobranças a partir de 01/12/2026
--   fim_semana = sexta e sábado; caso contrário domingo a quinta.
--
-- Uso:
--   psql "$DATABASE_URL" -f server/load/seed-espirito-do-mar.sql

BEGIN;

-- ============================================================
-- Tipos de acomodação (categorias comerciais da tabela de tarifas)
-- ============================================================
INSERT INTO tipo_acomodacao (nome)
SELECT v.nome FROM (VALUES
    ('Casal + solteiro'),
    ('Casal + beliche'),
    ('Casal king'),
    ('Quarto padrão'),
    ('Três solteiros'),
    ('Quatro solteiros'),
    ('Casal + beliche + solteiro'),
    ('Pousada completa')
) AS v(nome)
WHERE NOT EXISTS (SELECT 1 FROM tipo_acomodacao t WHERE t.nome = v.nome);

-- ============================================================
-- Quartos — numero, tipo, capacidade, andar, cor, diária base.
-- A diária base é o "a partir de" exibido e o fallback quando
-- nenhuma tarifa cobre a noite: dom–qui da janela vigente
-- (cobranças de 23 a 30/11/2026). A cobrança real sai de
-- tarifa_ocupacao/tarifa_periodo.
-- ============================================================
INSERT INTO acomodacao (idtipo_acomodacao, nome, numero, valor, capacidade, andar, cor, descricao)
SELECT tipo.id, v.nome, v.numero, v.valor, v.cap, v.andar, v.cor,
       'Quarto ' || tipo.nome || ' para até ' || v.cap || ' hóspedes.'
  FROM (VALUES
    ('Casal + solteiro',           'Quarto 01',  1, 390.00, 3, 0, '#5B8A9C'),
    ('Casal + solteiro',           'Quarto 02',  2, 390.00, 3, 0, '#5B8A9C'),
    ('Casal + solteiro',           'Quarto 03',  3, 390.00, 3, 0, '#5B8A9C'),
    ('Casal + solteiro',           'Quarto 04',  4, 390.00, 3, 0, '#5B8A9C'),
    ('Quatro solteiros',           'Quarto 05',  5, 480.00, 4, 0, '#B45309'),
    ('Três solteiros',             'Quarto 06',  6, 390.00, 3, 0, '#5B8A9C'),
    ('Casal + beliche',            'Quarto 07',  7, 480.00, 4, 0, '#B45309'),
    ('Três solteiros',             'Quarto 08',  8, 390.00, 3, 0, '#5B8A9C'),
    ('Casal + beliche',            'Quarto 09',  9, 480.00, 4, 0, '#B45309'),
    ('Casal + beliche + solteiro', 'Quarto 10', 10, 570.00, 5, 0, '#B45309'),
    ('Casal king',                 'Quarto 11', 11, 350.00, 2, 1, '#6D28D9'),
    ('Três solteiros',             'Quarto 12', 12, 390.00, 3, 1, '#5B8A9C'),
    ('Casal + solteiro',           'Quarto 13', 13, 390.00, 3, 1, '#5B8A9C'),
    ('Casal + beliche',            'Quarto 14', 14, 480.00, 4, 1, '#B45309'),
    ('Casal + beliche + solteiro', 'Quarto 15', 15, 570.00, 5, 1, '#B45309'),
    ('Casal king',                 'Quarto 16', 16, 350.00, 2, 1, '#6D28D9'),
    ('Casal + solteiro',           'Quarto 17', 17, 390.00, 3, 1, '#5B8A9C'),
    ('Casal + solteiro',           'Quarto 18', 18, 390.00, 3, 1, '#5B8A9C'),
    ('Casal + solteiro',           'Quarto 19', 19, 390.00, 3, 1, '#5B8A9C'),
    ('Casal + solteiro',           'Quarto 20', 20, 390.00, 3, 1, '#5B8A9C'),
    ('Casal + solteiro',           'Quarto 21', 21, 390.00, 3, 1, '#5B8A9C'),
    ('Pousada completa', 'Pousada completa',   100, 9000.00, 69, 0, '#075067')
  ) AS v(tipo, nome, numero, valor, cap, andar, cor)
  JOIN tipo_acomodacao tipo ON tipo.nome = v.tipo
ON CONFLICT (numero) DO UPDATE SET
    idtipo_acomodacao = EXCLUDED.idtipo_acomodacao,
    nome = EXCLUDED.nome,
    valor = EXCLUDED.valor,
    capacidade = EXCLUDED.capacidade,
    andar = EXCLUDED.andar,
    cor = EXCLUDED.cor,
    descricao = EXCLUDED.descricao,
    atualizado_em = now();

UPDATE acomodacao
   SET descricao = 'Fechamento dos 21 quartos para grupos e excursões — até 69 hóspedes.',
       abrange_todas = true
 WHERE numero = 100;

-- ============================================================
-- CMS público — slug, textos e configuração de camas de cada quarto.
-- ============================================================
INSERT INTO acomodacao_cms (idacomodacao, slug, subtitulo, descricao_curta,
                            camas, banheiros, vista, andar, comodidades,
                            status, destaque, ordem, publicado_em)
SELECT a.id,
       v.slug,
       tipo.nome || ' · até ' || a.capacidade || ' hóspedes',
       'Quarto ' || tipo.nome || ' para até ' || a.capacidade || ' hóspedes.',
       v.camas, 1, v.vista, v.andar_txt,
       '["Wi-Fi","Ar-condicionado","TV","Frigobar","Café da manhã incluso"]'::jsonb,
       'publicado', v.destaque, v.numero, now()
  FROM (VALUES
    ( 1, 'quarto-01', '1 cama de casal + 1 cama de solteiro',           'Acesso direto ao pátio e à piscina', 'Térreo',            true),
    ( 2, 'quarto-02', '1 cama de casal + 1 cama de solteiro',           'Acesso direto ao pátio e à piscina', 'Térreo',            false),
    ( 3, 'quarto-03', '1 cama de casal + 1 cama de solteiro',           'Acesso direto ao pátio e à piscina', 'Térreo',            false),
    ( 4, 'quarto-04', '1 cama de casal + 1 cama de solteiro',           'Acesso direto ao pátio e à piscina', 'Térreo',            false),
    ( 5, 'quarto-05', '4 camas de solteiro',                            'Acesso direto ao pátio e à piscina', 'Térreo',            true),
    ( 6, 'quarto-06', '3 camas de solteiro',                            'Acesso direto ao pátio e à piscina', 'Térreo',            false),
    ( 7, 'quarto-07', '1 cama de casal + 1 beliche',                    'Acesso direto ao pátio e à piscina', 'Térreo',            false),
    ( 8, 'quarto-08', '3 camas de solteiro',                            'Acesso direto ao pátio e à piscina', 'Térreo',            false),
    ( 9, 'quarto-09', '1 cama de casal + 1 beliche',                    'Acesso direto ao pátio e à piscina', 'Térreo',            false),
    (10, 'quarto-10', '1 cama de casal + 1 beliche + 1 cama de solteiro','Acesso direto ao pátio e à piscina', 'Térreo',            false),
    (11, 'quarto-11', '1 cama king de casal',                           'Vista para o pátio',                 'Pavimento superior', true),
    (12, 'quarto-12', '3 camas de solteiro',                            'Vista para o pátio',                 'Pavimento superior', false),
    (13, 'quarto-13', '1 cama de casal + 1 cama de solteiro',           'Vista para o pátio',                 'Pavimento superior', false),
    (14, 'quarto-14', '1 cama de casal + 1 beliche',                    'Vista para o pátio',                 'Pavimento superior', false),
    (15, 'quarto-15', '1 cama de casal + 1 beliche + 1 cama de solteiro','Vista para o pátio',                'Pavimento superior', true),
    (16, 'quarto-16', '1 cama king de casal',                           'Vista para o pátio',                 'Pavimento superior', false),
    (17, 'quarto-17', '1 cama de casal + 1 cama de solteiro',           'Vista para o pátio',                 'Pavimento superior', false),
    (18, 'quarto-18', '1 cama de casal + 1 cama de solteiro',           'Vista para o pátio',                 'Pavimento superior', false),
    (19, 'quarto-19', '1 cama de casal + 1 cama de solteiro',           'Vista para o pátio',                 'Pavimento superior', false),
    (20, 'quarto-20', '1 cama de casal + 1 cama de solteiro',           'Vista para o pátio',                 'Pavimento superior', false),
    (21, 'quarto-21', '1 cama de casal + 1 cama de solteiro',           'Vista para o pátio',                 'Pavimento superior', false)
  ) AS v(numero, slug, camas, vista, andar_txt, destaque)
  JOIN acomodacao a ON a.numero = v.numero
  JOIN tipo_acomodacao tipo ON tipo.id = a.idtipo_acomodacao
ON CONFLICT (idacomodacao) DO UPDATE SET
    slug = EXCLUDED.slug,
    subtitulo = EXCLUDED.subtitulo,
    descricao_curta = EXCLUDED.descricao_curta,
    camas = EXCLUDED.camas,
    vista = EXCLUDED.vista,
    andar = EXCLUDED.andar,
    status = EXCLUDED.status,
    destaque = EXCLUDED.destaque,
    ordem = EXCLUDED.ordem,
    atualizado_em = now();

INSERT INTO acomodacao_cms (idacomodacao, slug, subtitulo, descricao_curta,
                            descricao_longa, camas, status, ordem, publicado_em)
SELECT a.id, 'pousada-completa',
       'Até 69 hóspedes — os 21 quartos da pousada',
       'Fechamento dos 21 quartos para grupos e excursões.',
       'Pousada completa para excursões e grupos: os 21 quartos da casa, acomodando até 69 hóspedes, com tarifa única por diária. Consulte a recepção para fechar datas.',
       'Distribuídas nos 21 quartos', 'publicado', 22, now()
  FROM acomodacao a WHERE a.numero = 100
ON CONFLICT (idacomodacao) DO UPDATE SET
    slug = EXCLUDED.slug,
    subtitulo = EXCLUDED.subtitulo,
    descricao_curta = EXCLUDED.descricao_curta,
    descricao_longa = EXCLUDED.descricao_longa,
    camas = EXCLUDED.camas,
    status = EXCLUDED.status,
    ordem = EXCLUDED.ordem,
    atualizado_em = now();

-- ============================================================
-- Tarifas — tabela "Valores para aprovação".
-- Uma linha por nível de ocupação (1..capacidade): o quarto tem
-- preço fixo independente de quantos hóspedes ocupam.
-- ============================================================
DELETE FROM tarifa_ocupacao;

INSERT INTO tarifa_ocupacao (idtipo_acomodacao, hospedes, fim_semana, inicio, fim, valor, rotulo)
SELECT tipo.id, g.n, fs.fds, w.ini, w.fim,
       CASE fs.fds
            WHEN true  THEN CASE WHEN w.ini = DATE '2026-11-23' THEN t.a_fds ELSE t.b_fds END
            ELSE            CASE WHEN w.ini = DATE '2026-11-23' THEN t.a_sem ELSE t.b_sem END
       END,
       fs.rot
  FROM (VALUES
    -- tipo                        cap   A sem   A fds   B sem   B fds
    ('Quarto padrão',               2, 300.00, 400.00, 350.00, 450.00),
    ('Casal king',                  2, 350.00, 450.00, 400.00, 500.00),
    ('Casal + solteiro',            3, 390.00, 510.00, 440.00, 560.00),
    ('Três solteiros',              3, 390.00, 510.00, 440.00, 560.00),
    ('Quatro solteiros',            4, 480.00, 620.00, 530.00, 670.00),
    ('Casal + beliche',             4, 480.00, 620.00, 530.00, 670.00),
    ('Casal + beliche + solteiro',  5, 570.00, 730.00, 620.00, 780.00)
  ) AS t(nome, cap, a_sem, a_fds, b_sem, b_fds)
  JOIN tipo_acomodacao tipo ON tipo.nome = t.nome
  CROSS JOIN generate_series(1, t.cap) AS g(n)
  CROSS JOIN (VALUES (false, 'Domingo a quinta'), (true, 'Sexta e sábado')) AS fs(fds, rot)
  CROSS JOIN (VALUES (DATE '2026-11-23', DATE '2026-11-30'),
                     (DATE '2026-12-01', NULL::date)) AS w(ini, fim);

-- Pousada completa — tarifa única por diária (qualquer ocupação).
INSERT INTO tarifa_ocupacao (idtipo_acomodacao, hospedes, fim_semana, inicio, fim, valor, rotulo)
SELECT tipo.id, 1, fs.fds, w.ini, w.fim,
       CASE fs.fds
            WHEN true  THEN CASE WHEN w.ini = DATE '2026-11-23' THEN 11500.00 ELSE 11900.00 END
            ELSE            CASE WHEN w.ini = DATE '2026-11-23' THEN  9000.00 ELSE  9400.00 END
       END,
       fs.rot
  FROM tipo_acomodacao tipo
  CROSS JOIN (VALUES (false, 'Domingo a quinta'), (true, 'Sexta e sábado')) AS fs(fds, rot)
  CROSS JOIN (VALUES (DATE '2026-11-23', DATE '2026-11-30'),
                     (DATE '2026-12-01', NULL::date)) AS w(ini, fim)
 WHERE tipo.nome = 'Pousada completa';

COMMIT;

-- Conferência rápida:
SELECT t.nome AS tipo, count(a.id) AS quartos, string_agg(a.numero::text, ',' ORDER BY a.numero) AS nums
FROM tipo_acomodacao t
LEFT JOIN acomodacao a ON a.idtipo_acomodacao = t.id AND a.ativo
GROUP BY t.id, t.nome ORDER BY t.id;
SELECT count(*) AS tarifas FROM tarifa_ocupacao;
