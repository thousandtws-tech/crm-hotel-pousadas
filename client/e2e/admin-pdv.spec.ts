import { expect, test, type Page } from '@playwright/test';

const API = '**/api/v1';

const MESAS = [
  { id: 1, numero: '1', lugares: 4, ativo: true, idcomanda: 9, total_aberto: '45.50', garcom_nome: 'Ana' },
  { id: 2, numero: '2', lugares: 4, ativo: true, idcomanda: null, total_aberto: null, garcom_nome: null },
  { id: 3, numero: '3', lugares: 2, ativo: true, idcomanda: null, total_aberto: null, garcom_nome: null },
  { id: 4, numero: '4', lugares: 6, ativo: true, idcomanda: null, total_aberto: null, garcom_nome: null },
  { id: 5, numero: '5', lugares: 4, ativo: false, idcomanda: null, total_aberto: null, garcom_nome: null },
];

const COMANDA_9 = {
  id: 9, tipo: 'mesa', idmesa: 1, mesa_numero: '1', idquarto: null, quarto_numero: null,
  idreserva: null, idcliente: null, cliente_nome: null, idgarcom: 1, garcom_nome: 'Ana',
  rotulo: null, status: 'aberta', total_itens: '45.50', itens_pendentes: 2,
  desconto: '0', total: '45.50', idlancamento: null,
  aberto_em: '2025-11-16T14:30:00Z', fechado_em: null, version: 1,
};

const COMANDAS_ABERTAS = [
  COMANDA_9,
  { ...COMANDA_9, id: 10, tipo: 'balcao', idmesa: null, mesa_numero: null,
    rotulo: 'Balcão 1', total_itens: '12.00', total: '12.00', itens_pendentes: 1 },
];

const ITENS_9 = [
  { id: 1, idcomanda: 9, iditem: 11, item_nome: 'Caipirinha', categoria_nome: 'Bebidas',
    quantidade: 2, valor_unit: '18.00', valor_total: '36.00', status: 'entregue',
    lancado_por: 1, lancado_por_nome: 'Ana', cancelado_por_nome: null,
    motivo_cancelamento: null, criado_em: '2025-11-16T14:35:00Z' },
  { id: 2, idcomanda: 9, iditem: 12, item_nome: 'Água mineral', categoria_nome: 'Bebidas',
    quantidade: 1, valor_unit: '9.50', valor_total: '9.50', status: 'pendente',
    lancado_por: 1, lancado_por_nome: 'Ana', cancelado_por_nome: null,
    motivo_cancelamento: null, criado_em: '2025-11-16T14:40:00Z' },
];

const ITENS_VENDA = [
  { id: 11, nome: 'Caipirinha', categoria_nome: 'Bebidas', quantidade: 30, valor_unitario: '18.00' },
  { id: 12, nome: 'Água mineral', categoria_nome: 'Bebidas', quantidade: 20, valor_unitario: '9.50' },
  { id: 13, nome: 'Porção de peixe', categoria_nome: 'Cozinha', quantidade: 15, valor_unitario: '42.00' },
];

async function mockAdminApi(page: Page): Promise<void> {
  let etapa = 'pendente';
  let pessoasServidas = 0;
  await page.route(`${API}/auth/login`, (route) =>
    route.fulfill({
      status: 200, contentType: 'application/json',
      body: JSON.stringify({
        access_token: 'e2e-access', refresh_token: 'e2e-refresh',
        token_type: 'Bearer', expira_em: 3600,
        funcionario: { id: 1, nome: 'Admin E2E', login: 'admin', nivel: 1, financeiro: true, ativo: true },
      }),
    })
  );

  await page.route(`${API}/**`, (route) => {
    const url = route.request().url();
    if (url.includes('/auth/login')) return route.fallback();
    let body: unknown;
    if (url.includes('/pdv/painel'))
      body = {
        mesas: MESAS,
        comandas: { items: COMANDAS_ABERTAS, total: COMANDAS_ABERTAS.length },
        comandas_abertas: COMANDAS_ABERTAS,
        garcons: [{ id: 1, idfuncionario: 1, funcionario_nome: 'Ana', percentual: '10', ativo: true }],
        itens_venda: ITENS_VENDA,
        contas: [],
        formas: [],
        funcionarios: [{ id: 1, nome: 'Ana' }],
        reservas_estadia: [],
      };
    else if (url.includes('/pdv/cozinha/fila')) body = [{
      ...ITENS_9[1], status: etapa, comanda_tipo: 'mesa', mesa_numero: '1',
      comanda_aberto_em: COMANDA_9.aberto_em, garcom_nome: 'Ana',
    }];
    else if (url.endsWith('/pdv/comandas/9/itens/2/preparar')) {
      etapa = 'em_preparo';
      body = { ...ITENS_9[1], status: etapa };
    }
    else if (/\/pdv\/comandas\/\d+\/itens/.test(url)) body = [ITENS_9[0], { ...ITENS_9[1], status: etapa }];
    else if (/\/pdv\/comandas\/\d+/.test(url)) body = COMANDA_9;
    else if (url.includes('/pdv/estadias')) body = [];
    else if (url.includes('/pdv/mesas')) body = MESAS;
    else if (url.includes('/pdv/comandas/abertas')) body = COMANDAS_ABERTAS;
    else if (url.includes('/pdv/comandas')) body = { items: COMANDAS_ABERTAS, total: COMANDAS_ABERTAS.length };
    else if (url.includes('/pdv/itens-venda')) body = ITENS_VENDA;
    else if (url.includes('/pdv/garcons')) body = [{ id: 1, idfuncionario: 1, funcionario_nome: 'Ana', percentual: '10', ativo: true }];
    else if (url.includes('/financeiro/contas') || url.includes('/formas-pagamento')) body = [];
    else if (url.includes('/funcionarios')) body = { items: [{ id: 1, nome: 'Ana' }], total: 1 };
    else if (url.includes('/reservas')) body = { items: [], total: 0 };
    else if (url.includes('/comissoes')) body = { items: [], total: 0 };
    else if (url.includes('/cafe/quadro')) body = [{
      idreserva: 20, cliente_nome: 'Joana Dias', quantidade_hospedes: 2,
      quarto_numero: '12', acomodacao_nome: 'Suíte 12',
      presenca_id: pessoasServidas ? 1 : null, presenca_quantidade: pessoasServidas || null,
      presenca_em: pessoasServidas ? new Date().toISOString() : null, registrado_por_nome: 'Ana',
    }];
    else if (url.endsWith('/cafe/presencas') && route.request().method() === 'POST') {
      pessoasServidas = route.request().postDataJSON().quantidade;
      body = { id: 1, idreserva: 20, quantidade: pessoasServidas };
    }
    else if (url.includes('/dashboard'))
      body = { cards: { total_acomodacoes: 1, acomodacoes_disponiveis: 1, acomodacoes_ocupadas: 0, hospedes_atuais: 0, checkins_hoje: 0, checkouts_hoje: 0, checkins_pendentes_hoje: 0, checkouts_pendentes_hoje: 0 }, checkins_pendentes: [], checkouts_pendentes: [], ultimas_reservas: [], acomodacoes_disponiveis: [], acomodacoes_ocupadas: [] };
    else if (url.includes('/series/') || url.includes('/eventos')) body = [];
    else body = { items: [], total: 0 };
    return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(body) });
  });
}

test.use({ viewport: { width: 1920, height: 1080 } });

test('pdv — estadia sem quarto legado, consumo no folio sem pagamento separado', async ({ page }) => {
  await mockAdminApi(page);
  await page.routeWebSocket('**/socket/**', ws => ws.close());
  const estadia = {
    id: 72, idacomodacao: 989, acomodacao_numero: 300, acomodacao_nome: 'Standard Teste',
    idquarto: null, quarto_numero: null, idcliente: 99, cliente_nome: 'João Simulação',
    status: 'i',
  };
  const quarto = {
    ...COMANDA_9, id: 80, tipo: 'quarto', idmesa: null, mesa_numero: null,
    idquarto: null, quarto_numero: '300', idreserva: 72, idcliente: 99,
    cliente_nome: estadia.cliente_nome, total_itens: '10.00', itens_pendentes: 1,
  };
  const cafe = { ...ITENS_9[0], id: 80, idcomanda: 80, iditem: 80, item_nome: 'Café Teste',
    quantidade: 1, valor_unit: '10.00', valor_total: '10.00' };
  let aberta = false;
  let transferida = false;
  let temItem = false;
  let liberarResumo!: () => void;
  const resumoLiberado = new Promise<void>(resolve => { liberarResumo = resolve; });
  const snapshot = () => ({
    ...estadia,
    idcomanda_aberta: aberta && !transferida ? 80 : null,
    itens_abertos: temItem && !transferida ? 1 : 0,
    valor_aberto: temItem && !transferida ? '10.00' : '0.00',
    consumo_lancado: transferida,
    valor_lancado: transferida ? '10.00' : '0.00',
  });
  await page.route(`${API}/**`, async route => {
    const request = route.request();
    const path = new URL(request.url()).pathname;
    if (path.endsWith('/pdv/painel')) return route.fulfill({ json: {
      mesas: [], comandas: { items: [], total: 0 }, comandas_abertas: [],
      reservas_estadia: [snapshot()], garcons: [], funcionarios: [],
      itens_venda: [{ id: 80, nome: 'Café Teste', categoria_nome: 'Bebidas', quantidade: 10, valor_unitario: '10.00' }],
      contas: [], formas: [],
    } });
    if (path.endsWith('/pdv/estadias')) {
      if (transferida) await resumoLiberado;
      return route.fulfill({ json: [snapshot()] });
    }
    if (path.endsWith('/pdv/mesas')) return route.fulfill({ json: [] });
    if (path.endsWith('/pdv/comandas') && request.method() === 'POST') {
      expect(request.postDataJSON()).toMatchObject({ tipo: 'quarto', idreserva: 72 });
      aberta = true;
      return route.fulfill({ status: 201, json: quarto });
    }
    if (path.endsWith('/pdv/comandas')) {
      const items = aberta && !transferida ? [quarto] : [];
      return route.fulfill({ json: { items, total: items.length } });
    }
    if (path.endsWith('/pdv/comandas/80')) {
      return route.fulfill({ json: temItem ? quarto : { ...quarto, total_itens: '0.00' } });
    }
    if (path.endsWith('/pdv/comandas/80/itens')) {
      if (request.method() === 'POST') {
        expect(request.postDataJSON()).toEqual({ iditem: 80, quantidade: 1 });
        temItem = true;
        return route.fulfill({ status: 201, json: cafe });
      }
      return route.fulfill({ json: temItem ? [cafe] : [] });
    }
    if (path.endsWith('/pdv/comandas/80/fechar')) {
      expect(request.postDataJSON()).toEqual({
        modo: 'faturar', desconto: null, idconta_financeira: null, idforma_pagamento: null,
      });
      transferida = true;
      return route.fulfill({ json: { ...quarto, status: 'fechada', total: '10.00' } });
    }
    if (path.endsWith('/pdv/itens-venda')) {
      return route.fulfill({ json: [{ id: 80, nome: 'Café Teste', categoria_nome: 'Bebidas', quantidade: 9, valor_unitario: '10.00' }] });
    }
    return route.fallback();
  });
  await page.addInitScript(() => {
    localStorage.setItem('clarituz.access', 'qa-e2e');
    localStorage.setItem('clarituz.user', JSON.stringify({ id: 1, nome: 'Admin QA', login: 'qa', nivel: 1 }));
  });
  await page.goto('/pdv');
  await expect(page.getByText(/Nenhuma mesa cadastrada/)).toBeVisible();
  await page.getByRole('button', { name: 'Quartos', exact: true }).click();
  await page.getByRole('searchbox', { name: 'Buscar mesa, quarto ou comanda' }).fill('Joao Simulacao');
  await page.getByRole('button', { name: /^Quarto 300 — em estadia/i }).click();
  await page.locator('.quick').getByRole('button', { name: 'Abrir', exact: true }).click();
  const transferir = page.getByRole('button', { name: 'Lançar na conta do quarto' });
  await expect(transferir).toBeDisabled();
  await page.getByRole('button', { name: 'Comandas', exact: true }).click();
  const comandaAberta = page.locator('.ag-row').filter({ hasText: 'Quarto 300' });
  await expect(comandaAberta).toHaveCount(1);
  await comandaAberta.getByText('Quarto 300', { exact: true }).click();
  await expect(transferir).toBeDisabled();
  await page.getByRole('button', { name: 'Adicionar Café Teste' }).click();
  await expect(transferir).toBeEnabled();
  await transferir.click();
  const dialog = page.getByRole('dialog', { name: /Fechamento — Quarto 300/ });
  await expect(dialog.getByRole('combobox', { name: 'Forma de pagamento' })).toHaveCount(0);
  await dialog.getByRole('button', { name: 'Confirmar lançamento no quarto' }).click();
  await expect(page.getByText(/lançado na reserva Nº72/).first()).toBeVisible();
  expect(aberta && temItem && transferida).toBe(true);
  await expect(dialog).toBeVisible(); // ainda espera o snapshot confirmado do quarto
  liberarResumo();

  const filtro = page.getByRole('combobox', { name: 'Filtrar atendimentos' });
  await filtro.selectOption('ocupada');
  const quartoComConsumo = page.getByRole('button', { name: /^Quarto 300 — com consumo/i });
  await expect(quartoComConsumo).toContainText(/Na conta:.*10,00/);
  await expect(quartoComConsumo).not.toContainText('Na comanda:');
  await filtro.selectOption('livre');
  await expect(quartoComConsumo).toHaveCount(0);

  // Reabrir o PDV usa o mesmo estado persistido, não o estado do clique anterior.
  await page.reload();
  await page.getByRole('button', { name: 'Quartos', exact: true }).click();
  await expect(quartoComConsumo).toContainText(/Na conta:.*10,00/);
  await quartoComConsumo.click();
  await expect(page.locator('.quick')).toContainText('Abrir comanda — Quarto 300');
});

test('pdv — visão salão com tiles e visão pedido', async ({ page }) => {
  await mockAdminApi(page);
  await page.routeWebSocket('**/socket/**', () => {});

  await page.goto('/login');
  await page.locator('input[formcontrolname="login"]').fill('admin');
  await page.locator('input[formcontrolname="senha"]').fill('senha-sintetica');
  await page.locator('button[type="submit"]').click();
  await expect(page).not.toHaveURL(/\/login/, { timeout: 15_000 });

  await page.goto('/pdv');
  await expect(page.locator('h2.titulo')).toContainText('PDV', { timeout: 15_000 });

  // ---- visão salão: toolbar + grade de tiles
  await expect(page.locator('.salao-tools')).toBeVisible();
  await expect(page.locator('.salao .tile:not(.inativa)')).toHaveCount(4);
  await expect(page.locator('.tile.ocupada')).toHaveCount(1); // mesa 1 com consumo
  await expect(page.locator('.tile.ocupada .tile-val')).toContainText('45,50');
  await expect(page.locator('.inativas')).toContainText('Mesas inativas (1)');
  await expect(page.getByRole('navigation', { name: 'Navegação principal' })
    .getByRole('link', { name: 'PDV do restaurante' })).toHaveCount(1);

  await page.getByRole('button', { name: 'Nova venda no balcão' }).click();
  await expect(page.getByRole('textbox', { name: 'Nome da comanda de balcão' })).toBeFocused();
  await page.locator('.quick-acoes .btn-gray').click();
  await page.getByRole('button', { name: 'Mesas', exact: true }).click();

  // ---- toque em mesa livre → abertura rápida
  await page.locator('.tile:not(.ocupada) .tile-num', { hasText: '2' }).click();
  await expect(page.locator('.quick')).toBeVisible();
  await expect(page.locator('.quick-t')).toContainText('Abrir comanda — Mesa 2');
  await page.locator('.quick-acoes .btn-gray').click(); // voltar
  await expect(page.locator('.quick')).toBeHidden();

  // busca filtra a grade
  await page.locator('.salao-inp').fill('3');
  await expect(page.locator('.salao .tile:not(.inativa)')).toHaveCount(1);
  await page.locator('.salao-inp').fill('');

  await page.screenshot({ path: 'capturas-crm/pdv-salao-1920.png' });

  // ---- toque na mesa ocupada → visão pedido (catálogo + comanda)
  await page.locator('.tile.ocupada').click();
  await expect(page.locator('.atend')).toBeVisible();
  await expect(page.locator('.voltar-salao')).toBeVisible();
  await expect(page.locator('.cat-col')).toBeVisible();
  await expect(page.locator('.com-card')).toBeVisible();
  await expect(page.locator('.cc-head h3')).toContainText('Mesa 1');
  await expect(page.locator('.cc-itens li')).toHaveCount(2);
  await expect(page.locator('.cc-itens')).toContainText('Caipirinha');
  await expect(page.locator('.produtos .prod')).toHaveCount(3);
  await expect(page.locator('.salao')).toBeHidden(); // salão some na visão pedido
  await page.screenshot({ path: 'capturas-crm/pdv-pedido-1920.png' });

  const areas = page.getByRole('navigation', { name: 'Áreas do PDV' });
  await areas.getByRole('link', { name: 'Cozinha' }).click();
  await expect(page).toHaveURL(/\/pdv\/cozinha$/);
  await expect(page.locator('.ticket')).toContainText('Água mineral');
  await expect(page.locator('.atend')).toBeHidden();
  await page.getByRole('button', { name: 'Iniciar preparo' }).click();
  await expect(page.locator('.col-em_preparo .ticket')).toBeVisible();

  await areas.getByRole('link', { name: 'Café da manhã' }).click();
  await expect(page).toHaveURL(/\/pdv\/cafe$/);
  await expect(page.locator('.q-nome')).toContainText('Joana Dias');
  await page.getByRole('button', { name: 'Marcar presença' }).click();
  await page.getByRole('dialog', { name: 'Marcar presença' }).getByRole('button', { name: 'Confirmar presença', exact: true }).click();
  await expect(page.locator('.q-presenca')).toContainText('2/2');

  await page.getByRole('button', { name: 'Retomar Mesa 1' }).click();
  await expect(page).toHaveURL(/\/pdv$/);
  await expect(page.locator('.cc-head h3')).toContainText('Mesa 1');
  await expect(page.locator('.cc-itens')).toContainText('em preparo');

  // ---- volta ao salão
  await page.locator('.voltar-salao').click();
  await expect(page.locator('.salao-tools')).toBeVisible();

  const leiturasAtendimento: string[] = [];
  page.on('request', (req) => {
    if (req.url().includes('/api/v1/pdv/painel')) leiturasAtendimento.push(req.url());
  });
  await page.goto('/cozinha');
  await expect(page).toHaveURL(/\/pdv\/cozinha$/);
  await expect(page.locator('.ticket')).toBeVisible();
  await page.goto('/cafe');
  await expect(page).toHaveURL(/\/pdv\/cafe$/);
  await expect(page.locator('.q-presenca')).toContainText('2/2');
  expect(leiturasAtendimento).toHaveLength(0);
});


test('pdv - atalhos, filtros e total legíveis no celular', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await mockAdminApi(page);
  await page.routeWebSocket('**/socket/**', ws => ws.close());
  await page.goto('/login');
  await page.locator('input[formcontrolname="login"]').fill('admin');
  await page.locator('input[formcontrolname="senha"]').fill('senha-sintetica');
  await page.locator('button[type="submit"]').click();
  await expect(page).not.toHaveURL(/\/login/);
  await page.goto('/pdv');
  const nav = page.getByRole('navigation', { name: 'Áreas do PDV' });
  await expect(nav.getByRole('button', { name: 'Mesas' })).toHaveAttribute('aria-pressed', 'true');
  await expect(nav.getByRole('button', { name: 'Nova venda no balcão' })).toBeVisible();
  await expect(nav.locator('.pdv-area')).toHaveCount(8);
  await nav.getByRole('button', { name: 'Quartos' }).click();
  await expect(page.getByRole('heading', { name: 'Consumo nos quartos' })).toBeVisible();
  await nav.getByRole('button', { name: 'Balcão', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Balcão', exact: true })).toBeVisible();
  await nav.getByRole('button', { name: 'Mesas' }).click();
  await expect(page.getByText('3 livres')).toBeVisible();
  const tones = await nav.locator('.pdv-area').evaluateAll(nodes =>
    nodes.flatMap(n => [getComputedStyle(n).color, getComputedStyle(n).backgroundColor,
      getComputedStyle(n.querySelector('mat-icon')!).color]));
  expect(tones.every(t => { const rgb = t.match(/\d+/g) ?? []; return rgb[0] === rgb[1] && rgb[1] === rgb[2]; })).toBe(true);
  await expect(page.getByText('1 com consumo', { exact: true })).toBeVisible();
  await page.getByRole('combobox', { name: 'Filtrar atendimentos' }).selectOption('ocupada');
  const mesa = page.locator('.salao .tile.ocupada .tile-main');
  await expect(mesa).toBeVisible();
  await expect(mesa).toHaveAttribute('aria-label', /Mesa 1.*com consumo/);
  await expect(page.locator('.salao .tile:not(.inativa) > .tile-main')).toHaveCount(1);
  const semRolagemLateral = () => page.evaluate(() => document.documentElement.scrollWidth <= innerWidth);
  expect(await semRolagemLateral()).toBe(true);
  await page.screenshot({ path: 'capturas-crm/pdv-salao-390.png' });
  await mesa.focus();
  await page.keyboard.press('Enter');
  await expect(page.getByRole('heading', { name: 'Catálogo de produtos' })).toBeVisible();
  const bebidas = page.getByRole('button', { name: 'Bebidas', exact: true });
  await bebidas.click();
  await expect(bebidas).toHaveAttribute('aria-pressed', 'true');
  await expect(page.getByRole('button', { name: 'Adicionar Porção de peixe' })).toHaveCount(0);
  await page.getByRole('button', { name: /Ver comanda/ }).click();
  await expect(page.locator('#pdv-comanda')).toBeFocused();
  await expect(page.locator('.cc-total-vl')).toHaveText(/45,50/);
  expect(await semRolagemLateral()).toBe(true);
  await page.screenshot({ path: 'capturas-crm/pdv-pedido-390.png' });
});


test('café - acomodação inteira, nomes repetidos e presença parcial em tela pequena', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await mockAdminApi(page);
  await page.routeWebSocket('**/socket/**', ws => ws.close());
  const nomeAcomodacao = 'Suíte Família com varanda para o jardim';
  const registros = [
    { idreserva: 70, cliente_nome: 'Ana Simulação', quarto_numero: null, acomodacao_nome: nomeAcomodacao, quantidade_hospedes: 2, presenca_id: null, presenca_quantidade: null, presenca_em: null },
    { idreserva: 71, cliente_nome: 'Ana Simulação', quarto_numero: '105', acomodacao_nome: 'Suíte King', quantidade_hospedes: 3, presenca_id: 17, presenca_quantidade: 3, presenca_em: '2026-12-14T11:00:00Z' },
  ];
  let enviado: unknown;
  let tentativas = 0;
  let removido: string | undefined;
  await page.route(`${API}/cafe/quadro**`, r => r.fulfill({json:registros}));
  await page.route(`${API}/cafe/presencas`, r => {
    if(r.request().method()!=='POST')return r.abort();
    const body=r.request().postDataJSON();
    enviado=body;
    if (++tentativas === 1) return r.fulfill({status:409, json:{erro:'Teste de falha de gravação'}});
    registros[0].presenca_id=18;
    registros[0].presenca_quantidade=body.quantidade;
    return r.fulfill({json:{id:18}});
  });
  await page.route(`${API}/cafe/presencas/18`, r => {
    if (r.request().method()!=='DELETE') return r.abort();
    removido='18'; registros[0].presenca_id=null; registros[0].presenca_quantidade=null;
    return r.fulfill({status:204});
  });
  await page.goto('/login');
  await page.locator('input[formcontrolname="login"]').fill('admin');
  await page.locator('input[formcontrolname="senha"]').fill('senha-sintetica');
  await page.locator('button[type="submit"]').click();
  await expect(page).not.toHaveURL(/\/login/);
  await page.goto('/pdv/cafe');
  await expect(page.getByRole('heading',{name:'Presença por reserva'})).toBeVisible();
  const linhas=page.locator('.q-tr');
  await expect(linhas).toHaveCount(2);
  const pendente=linhas.filter({hasText:'Reserva nº 70'});
  await expect(pendente.getByText(nomeAcomodacao,{exact:true})).toBeVisible();
  await expect(pendente).not.toContainText('Acomodação não informada');
  const noOverflow = () => page.evaluate(() => document.documentElement.scrollWidth <= innerWidth);
  expect(await noOverflow()).toBe(true);
  expect(await pendente.locator('.q-acomodacao').evaluate(node=>node.scrollWidth <= node.clientWidth)).toBe(true);
  expect(await pendente.locator('.q-acomodacao').evaluate(node=>getComputedStyle(node).textOverflow)).not.toBe('ellipsis');
  await expect(linhas.filter({hasText:'Reserva nº 71'}).getByText('Quarto 105',{exact:true})).toBeVisible();
  await page.getByRole('searchbox',{name:'Buscar reserva'}).fill('105');
  await expect(linhas).toHaveCount(1);
  await expect(linhas.first()).toContainText('Reserva nº 71');
  await page.getByRole('searchbox',{name:'Buscar reserva'}).clear();
  await page.evaluate(() => window.scrollTo(0,0));
  await page.screenshot({ path:'capturas-crm/cafe-refino-390.png', fullPage: true });
  await pendente.getByRole('button',{name:'Marcar presença'}).click();
  const marcar=page.getByRole('dialog',{name:'Marcar presença'});
  await expect(marcar).toContainText('Reserva nº 70');
  await expect(marcar).not.toContainText('Reserva nº 71');
  await expect(marcar.getByRole('heading',{name:'Marcar presença'})).toBeFocused();
  await page.keyboard.press('Escape');
  await expect(marcar).toHaveCount(0);
  await expect(page.getByRole('searchbox',{name:'Buscar reserva'})).toBeFocused();
  expect(tentativas).toBe(0);
  await pendente.getByRole('button',{name:'Marcar presença'}).click();
  await expect(marcar.getByRole('button',{name:'Mais uma pessoa'})).toBeDisabled();
  await marcar.getByRole('button',{name:'Menos uma pessoa'}).click();
  await expect(marcar.getByRole('button',{name:'Menos uma pessoa'})).toBeDisabled();
  await page.screenshot({path:'capturas-crm/cafe-sheet-390.png'});
  await marcar.getByRole('button',{name:'Confirmar presença',exact:true}).click();
  await expect(marcar.getByRole('alert')).toContainText('Teste de falha de gravação');
  await expect(marcar.getByText('1',{exact:true})).toBeVisible();
  await marcar.getByRole('button',{name:'Confirmar presença',exact:true}).click();
  await expect(marcar).toHaveCount(0);
  await expect(pendente.locator('.q-presenca')).toContainText('Parcial');
  await expect(pendente.locator('.q-presenca')).toContainText('1/2 servidos');
  expect(enviado).toMatchObject({idreserva:70, quantidade:1});
  await page.getByRole('button',{name:/Aguardando/}).click();
  await expect(page.getByText('Nenhuma reserva corresponde à busca ou ao filtro.')).toBeVisible();
  await page.getByRole('button',{name:/Todas/}).click();
  await pendente.getByRole('button',{name:'Desmarcar presença'}).click();
  const desfazer=page.getByRole('dialog',{name:'Desfazer presença'});
  await expect(desfazer).toContainText('Reserva nº 70');
  await desfazer.getByRole('button',{name:'Cancelar',exact:true}).click();
  await expect(pendente.locator('.q-presenca')).toContainText('Parcial');
  expect(removido).toBeUndefined();
  await pendente.getByRole('button',{name:'Desmarcar presença'}).click();
  await desfazer.getByRole('button',{name:'Desfazer presença',exact:true}).click();
  await expect(pendente.locator('.q-presenca')).toContainText('Aguardando');
  expect(removido).toBe('18');
  await page.setViewportSize({width:1440,height:980});
  await pendente.getByRole('button',{name:'Marcar presença'}).click();
  await expect(marcar).toBeVisible();
  await page.screenshot({path:'capturas-crm/cafe-sheet-1440.png'});
  await marcar.getByRole('button',{name:'Cancelar',exact:true}).click();
  await page.locator('.cafe').screenshot({ path:'capturas-crm/cafe-refino-1440.png' });
});

