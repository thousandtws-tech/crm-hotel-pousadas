import { expect, test, type Page } from '@playwright/test';

const API = '**/api/v1';
// data local (não toISOString/UTC): entre 21h–23h59 em Brasília o painel
// filtra o dia local — o mock precisa bater com o `hoje` da tela.
const isoLocal = (t: number): string => {
  const d = new Date(t);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
};
const HOJE = isoLocal(Date.now());
const ONTEM = isoLocal(Date.now() - 864e5);
const DEPOIS = isoLocal(Date.now() + 3 * 864e5);

const CHEGADA = (id: number, nome: string) => ({
  id, cliente_nome: nome, acomodacao_nome: 'Suíte', acomodacao_numero: id,
  quantidade_hospedes: 2, entradaprevista: HOJE, saidaprevista: DEPOIS, status: 'p',
});
const NACASA = (id: number, nome: string, saida: string) => ({
  id, cliente_nome: nome, acomodacao_nome: 'Chalé', acomodacao_numero: id,
  quantidade_hospedes: 1, entradaprevista: isoLocal(Date.now() - 3 * 864e5), saidaprevista: saida, status: 'i',
});

const MAPA = [
  { id: 1, numero: 1, nome: 'Quarto 01', andar: 0, status_hoje: 'l', bloqueado: false, limpeza_pendente: 0, manut_aberta: 0, idreserva_hoje: null },
  { id: 2, numero: 2, nome: 'Quarto 02', andar: 0, status_hoje: 'i', bloqueado: false, limpeza_pendente: 1, manut_aberta: 0, idreserva_hoje: 90 },
  { id: 3, numero: 3, nome: 'Quarto 03', andar: 0, status_hoje: 'p', bloqueado: false, limpeza_pendente: 0, manut_aberta: 1, idreserva_hoje: 42 },
  { id: 4, numero: 4, nome: 'Quarto 04', andar: 0, status_hoje: 'l', bloqueado: true, limpeza_pendente: 0, manut_aberta: 0, idreserva_hoje: null },
];

async function mockAdminApi(page: Page, nivel = 1): Promise<void> {
  await page.route(`${API}/auth/login`, (route) =>
    route.fulfill({
      status: 200, contentType: 'application/json',
      body: JSON.stringify({
        access_token: 'e2e-access', refresh_token: 'e2e-refresh',
        token_type: 'Bearer', expira_em: 3600,
        funcionario: { id: 1, nome: 'Admin E2E', login: 'admin', nivel, financeiro: true, ativo: true },
      }),
    })
  );

  await page.route(`${API}/**`, (route) => {
    const url = route.request().url();
    const caminho = new URL(url).pathname;
    if (url.includes('/auth/login')) return route.fallback();
    let body: unknown;
    if (url.includes('/reservas/painel-recepcao'))
      body = {
        chegadas: [CHEGADA(42, 'Ana Souza'), CHEGADA(43, 'Diego Melo')],
        na_casa: [NACASA(90, 'Bruno Lima', ONTEM), NACASA(91, 'Carla Nunes', DEPOIS)],
        mapa: MAPA,
      };
    else if (caminho.endsWith('/reservas/90')) body = {
      ...NACASA(90, 'Bruno Lima', ONTEM),
      idacomodacao: 2, idcliente: 90, checkin_em: ONTEM, valordiaria: '180',
      consumo: { status: 'aberto', valor_estadia: '360', valor_itens: '0', valor_adicional: '0', desconto: '0' },
    };
    else if (caminho.includes('/reservas/90/')) body = [];
    else if (caminho.endsWith('/formas-pagamento')) body = [{ id: 1, nome: 'Pix', ativo: true }];
    else if (caminho.endsWith('/financeiro/pagamentos/resumo')) body = {
      recebido_centavos: 0, pendente_centavos: 0, reembolsado_centavos: 0,
      total_pagos: 0, total_pendentes: 0, total_recusados: 0, card_centavos: 0, pix_centavos: 0,
    };
    else if (caminho.endsWith('/financeiro/pagamentos/receita-acomodacoes')) body = [];
    else if (url.includes('/reservas/mapa')) body = MAPA;
    else if (url.includes('/acomodacoes'))
      body = {
        items: MAPA.map((q) => ({
          id: q.id, nome: q.nome, numero: q.numero, andar: q.andar,
          cor: '#1a6f8a', ativo: true, capacidade: 2,
        })),
        total: MAPA.length,
      };
    else if (url.includes('/reservas') && url.includes('status=i'))
      body = { items: [NACASA(90, 'Bruno Lima', HOJE), NACASA(91, 'Carla Nunes', DEPOIS)], total: 2 };
    else if (url.includes('/reservas') && url.includes('status=p'))
      body = { items: [CHEGADA(42, 'Ana Souza'), CHEGADA(43, 'Diego Melo')], total: 2 };
    else if (url.includes('/series/') || url.includes('/eventos')) body = [];
    else if (url.includes('/bloqueios') || url.includes('/precos-grade')) body = [];
    else if (url.includes('/operadoras') || url.includes('/grupos')) body = [];
    else if (url.includes('/resumo')) body = {};
    else body = { items: [], total: 0 };
    return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(body) });
  });
}

test.use({ viewport: { width: 1920, height: 1080 } });

test('recepção — visual minimalista', async ({ page }) => {
  await mockAdminApi(page);
  await page.routeWebSocket('**/socket/**', () => {});

  await page.goto('/login');
  await page.locator('input[formcontrolname="login"]').fill('admin');
  await page.locator('input[formcontrolname="senha"]').fill('senha-sintetica');
  await page.locator('button[type="submit"]').click();
  await expect(page).not.toHaveURL(/\/login/, { timeout: 15_000 });

  await page.goto('/recepcao');
  await expect(page.locator('h2.titulo')).toContainText('Recepção', { timeout: 15_000 });

  const turno = page.getByRole('tab', { name: 'Turno' });
  await expect(turno).toHaveAttribute('aria-selected', 'true');
  await expect(page.locator('#tour-stats')).toContainText('25% de ocupação');
  await expect(page.locator('#tour-stats')).toContainText('2 quartos em atenção');
  await expect(page.getByRole('region', { name: 'Chegadas' }).getByRole('button', { name: /Check-in de/ })).toHaveCount(2);
  const saidas = page.getByRole('region', { name: 'Saídas' });
  await expect(saidas).toContainText('Saída em atraso desde');
  await expect(page.getByRole('region', { name: 'Na casa' })).toContainText('2 hóspedes');
  await expect(page.locator('app-fin-pagamentos-online')).toHaveCount(0);

  await expect(page.locator('#tape')).toBeVisible();
  await expect(page.locator('#tape .tape-row').first()).toBeVisible();

  const fdWidth = await page.locator('.fd').evaluate((el) => el.getBoundingClientRect().width);
  expect(fdWidth).toBeGreaterThan(1500);

  await page.screenshot({ path: 'capturas-crm/recepcao-min-1920.png' });

  await saidas.getByRole('link', { name: 'Check-out de Bruno Lima' }).click();
  await expect(page).toHaveURL(/\/recepcao\/reserva\/90\?acao=checkout$/);
  await expect(page.getByRole('dialog', { name: 'Realizar Check-out' })).toBeVisible();
  await page.goto('/recepcao');

  const reservas = page.getByRole('tab', { name: 'Reservas' });
  await turno.focus();
  await page.keyboard.press('ArrowRight');
  await expect(reservas).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(reservas).toHaveAttribute('aria-selected', 'true');
  await expect(page.getByRole('searchbox', { name: 'Buscar reserva' })).toBeVisible();
  await expect(page.locator('#tape')).toBeHidden();

  await page.getByRole('tab', { name: 'Pagamentos' }).click();
  await expect(page.getByText('Nenhuma transação neste período.')).toBeVisible();
  await expect(page.locator('app-fin-pagamentos-online app-data-grid')).toHaveCount(0);

  await page.getByRole('tab', { name: 'Grupos' }).click();
  const form = page.getByRole('textbox', { name: 'Nome do grupo' });
  await expect(form).toBeHidden();
  await page.getByRole('button', { name: 'Novo grupo' }).click();
  await expect(form).toBeVisible();
  await form.fill('Retiro de dezembro');
  await page.getByRole('button', { name: 'Fechar formulário' }).click();
  await page.getByRole('button', { name: 'Novo grupo' }).click();
  await expect(form).toHaveValue('Retiro de dezembro');
});

for (const nivel of [1, 3]) {
  test(`atalhos do turno navegam sem recarregar o sistema (nível ${nivel})`, async ({ page, context }) => {
    await context.route(`${API}/**`, (route) => route.fulfill({ json: { items: [], total: 0 } }));
    await context.routeWebSocket('**/socket/**', () => {});
    await mockAdminApi(page, nivel);
    await page.setViewportSize({ width: nivel === 1 ? 1440 : 390, height: 900 });
    await page.goto('/login');
    await page.locator('[formcontrolname="login"]').fill('admin');
    await page.locator('[formcontrolname="senha"]').fill('senha-sintetica');
    await page.locator('button[type="submit"]').click();
    await expect(page).not.toHaveURL(/\/login/);
    await page.goto('/recepcao');

    const aba = page.getByRole('tab', { name: 'Reservas', exact: true });
    await aba.click();
    const abrir = page.getByRole('button', { name: 'Atalhos do turno' });
    const menu = page.getByRole('menu', { name: 'Atalhos do turno' });
    await abrir.focus();
    await page.keyboard.press('Enter');
    await expect(menu).toBeVisible();
    await expect(menu.getByRole('menuitem')).toHaveCount(nivel === 1 ? 5 : 3);

    for (const [rotulo, rota] of [
      ['Suprimentos', '/suprimentos'], ['Operadoras', '/operadoras'], ['Contratos', '/contratos'],
      ...(nivel === 1 ? [['Sistema de Operação', '/operacao'], ['Comunicação', '/comunicacao']] : []),
    ]) {
      const atalho = menu.getByRole('menuitem', { name: rotulo, exact: true });
      await expect(atalho).toHaveAttribute('href', rota);
      await expect(atalho).not.toHaveAttribute('target', '_blank');
    }

    await page.keyboard.press('Escape');
    await expect(menu).toBeHidden();
    await expect(abrir).toBeFocused();
    await page.evaluate(() => document.documentElement.setAttribute('data-atalhos-documento', 'original'));
    await abrir.click();
    await menu.getByRole('menuitem', { name: 'Operadoras', exact: true }).click();
    await expect(page).toHaveURL(/\/operadoras$/);
    expect(context.pages()).toEqual([page]);
    await expect(page.locator('html')).toHaveAttribute('data-atalhos-documento', 'original');

    await page.goBack();
    await expect(page).toHaveURL(/\/recepcao$/);
    await expect(abrir).toBeVisible();
    await expect(page.locator('html')).toHaveAttribute('data-atalhos-documento', 'original');
  });
}

test('Recepção abre Nova reserva e Orçamento por baixo e preserva a aba de trabalho', async ({ page }) => {
  await mockAdminApi(page);
  await page.routeWebSocket('**/socket/**', () => {});
  await page.route(`${API}/clientes?**`, (route) => route.fulfill({
    json: { items: [{ id: 21, nome: 'Cliente de teste', cpf: '000.000.000-00' }], total: 1 },
  }));
  await page.route(`${API}/reservas/disponibilidade?**`, (route) => route.fulfill({
    json: { disponivel: true, quantidade: 1, diarias: 2,
      acomodacoes: [{ id: 31, nome: 'Suíte de teste', numero: 31, capacidade: 2, valor: 180 }] },
  }));
  const reservas: unknown[] = [];
  await page.route(`${API}/reservas`, (route) => {
    if (route.request().method() !== 'POST') return route.fallback();
    reservas.push(route.request().postDataJSON());
    return route.fulfill({ status: 201, json: { id: 31 } });
  });
  await page.route(`${API}/tipos-acomodacao?**`, (route) => route.fulfill({
    json: [{ id: 1, nome: 'Suíte de teste', ativo: true }],
  }));
  await page.route(`${API}/orcamentos/cotacao`, (route) => route.fulfill({
    json: { verificacao: [{ atende: true }], categorias_livres: [{ tipo_acomodacao_id: 1, livres: 3 }] },
  }));
  const orcamentos: unknown[] = [];
  await page.route(`${API}/orcamentos`, (route) => {
    if (route.request().method() !== 'POST') return route.fallback();
    orcamentos.push(route.request().postDataJSON());
    return route.fulfill({ status: 201, json: { id: 8, numero: 8, titulo: 'Proposta de teste' } });
  });
  await page.route(`${API}/orcamentos/8/pdf`, (route) => route.fulfill({
    contentType: 'application/pdf', body: '%PDF-1.4\n%%EOF',
  }));

  await page.goto('/login');
  await page.locator('[formcontrolname="login"]').fill('admin');
  await page.locator('[formcontrolname="senha"]').fill('senha-sintetica');
  await page.locator('button[type="submit"]').click();
  await expect(page).not.toHaveURL(/\/login/);
  await page.goto('/recepcao');
  const aba = page.getByRole('tab', { name: 'Reservas', exact: true });
  await aba.click();
  await page.setViewportSize({ width: 390, height: 820 });

  const abrirReserva = page.getByRole('button', { name: 'Cadastrar e reservar', exact: true });
  await abrirReserva.click();
  const reserva = page.getByRole('dialog', { name: 'Nova reserva', exact: true });
  await expect(reserva).toBeVisible();
  const rBox = (await reserva.boundingBox())!;
  expect(Math.abs(rBox.y + rBox.height - 820)).toBeLessThan(2);
  const criar = reserva.getByRole('button', { name: 'Criar reserva', exact: true });
  await expect(criar).toBeInViewport();
  await expect(criar).toBeDisabled();
  await expect(reserva.getByRole('heading', { name: /1\. Escolha o h.spede/ })).toBeVisible();
  await expect(reserva.getByRole('heading', { name: /2\. Informe as datas/ })).toBeVisible();
  await expect(reserva.getByText('Selecione ou cadastre o hóspede', { exact: true })).toBeVisible();
  await expect(reserva.locator('details', { hasText: 'Detalhes opcionais' })).toHaveJSProperty('open', false);
  await reserva.getByRole('searchbox', { name: 'Buscar cliente por nome ou CPF' }).fill('Cliente');
  await reserva.getByRole('option', { name: /Cliente de teste/ }).click();
  await reserva.getByRole('textbox', { name: 'Data de entrada da reserva' }).fill('20/12/2026');
  await reserva.getByRole('textbox', { name: 'Data de saída da reserva' }).fill('22/12/2026');
  await reserva.getByRole('button', { name: 'Verificar disponibilidade' }).click();
  await expect(reserva.getByRole('radio', { name: /Suíte de teste/ })).toHaveAttribute('aria-checked', 'true');
  await expect(reserva.getByRole('heading', { name: /3\. Escolha o quarto/ })).toBeVisible();
  await expect(reserva.getByText('estimados em diárias', { exact: true })).toBeVisible();
  await criar.click();
  await expect(reserva).toBeHidden();
  await expect(abrirReserva).toBeFocused();
  expect(reservas).toHaveLength(1);
  expect(reservas[0]).toMatchObject({ idcliente: 21, idacomodacao: 31 });

  const abrirOrcamento = page.getByRole('button', { name: 'Orçamento', exact: true });
  await abrirOrcamento.click();
  const orc = page.getByRole('dialog', { name: 'Orçamento de hospedagem' });
  await expect(orc).toBeVisible();
  const qBox = (await orc.boundingBox())!;
  expect(Math.abs(qBox.y + qBox.height - 820)).toBeLessThan(2);
  const salvar = orc.getByRole('button', { name: 'Salvar e gerar PDF' });
  await expect(salvar).toBeInViewport();
  await expect(salvar).toBeDisabled();
  await orc.getByLabel('Título da proposta').fill('Proposta de teste');
  await orc.getByLabel('Categoria', { exact: true }).first().selectOption('1');
  await orc.getByLabel(/Valor por pessoa/).fill('110');
  await orc.getByRole('button', { name: 'Verificar disponibilidade' }).click();
  await expect(orc.getByText('3', { exact: true }).first()).toBeVisible();
  const pdf = page.waitForEvent('download');
  await salvar.click();
  expect((await pdf).suggestedFilename()).toContain('.pdf');
  expect(orcamentos).toHaveLength(1);
  expect(orcamentos[0]).toMatchObject({ titulo: 'Proposta de teste' });
  expect(reservas).toHaveLength(1);

  await page.keyboard.press('Escape');
  await expect(orc).toBeHidden();
  await expect(page).toHaveURL(/\/recepcao$/);
  await expect(aba).toHaveAttribute('aria-selected', 'true');
  await expect(abrirOrcamento).toBeFocused();

  await page.setViewportSize({ width: 1440, height: 900 });
  await abrirOrcamento.click();
  await expect(orc).toBeVisible();
  const desktop = (await orc.boundingBox())!;
  expect(Math.abs(desktop.y + desktop.height - 900)).toBeLessThan(2);
  expect(Math.abs(desktop.x + desktop.width / 2 - 720)).toBeLessThan(2);
  await orc.getByRole('button', { name: 'Fechar', exact: true }).click();
  await expect(orc).toBeHidden();
});

test('QA: check-out mostra duas diárias, liquida o saldo e fecha para a Recepção', async ({ page }) => {
  await mockAdminApi(page);
  await page.routeWebSocket('**/socket/**', (socket) => socket.close());
  let finalizada = false;
  let reqCheckout: Record<string, unknown> | null = null;
  const errors: string[] = [];
  page.on('pageerror', e => errors.push(e.message));
  await page.route(u => ['/api/v1/frigobares', '/api/v1/fiscal/reserva/90'].includes(u.pathname) || /^\/api\/v1\/reservas\/90\/(recebimentos|itens-consumidos|adicionais|acompanhantes|fnrh)$/.test(u.pathname), route => route.fulfill({ json: [] }));
  await page.route(`${API}/financeiro/contas?*`, route =>
    route.fulfill({ json: [{ id: 7, nome: 'Caixa QA', tipo: 'caixa', ativo: true }] }));
  await page.route(u => u.pathname === '/api/v1/reservas/90', route => route.fulfill({ json: {
    ...NACASA(90, 'Hóspede QA', DEPOIS),
    status: finalizada ? 'f' : 'i',
    idacomodacao: 2, idcliente: 90, checkin_em: HOJE + 'T14:00:00-03:00',
    entradaprevista: HOJE, saidaprevista: isoLocal(Date.now() + 2 * 864e5),
    acomodacao_numero: 2, valordiaria: '350',
    consumo: { status: 'aberto', valor_estadia: '700', valor_itens: '10',
      valor_adicional: '0', total_desconto: '0', valor_final: finalizada ? '710' : null },
  } }));
  await page.route(`${API}/reservas/90/check-out`, route => {
    reqCheckout = route.request().postDataJSON();
    finalizada = true;
    return route.fulfill({ json: {} });
  });

  await page.addInitScript(() => {
    localStorage.setItem('clarituz.access', 'qa-test-token');
    localStorage.setItem('clarituz.user', JSON.stringify({ id: 1, nome: 'QA', nivel: 1 }));
  });
  await page.goto('/recepcao/reserva/90?acao=checkout');
  const checkout = page.getByRole('dialog', { name: 'Realizar Check-out' });
  await expect(checkout.locator('.f').filter({ hasText: 'Total de diárias' }).locator('input')).toHaveValue('2');
  await expect(checkout.locator('.f').filter({ hasText: 'Valor total das diárias' }).locator('input')).toHaveValue(/700,00/);
  await checkout.locator('select[formcontrolname=idforma_pagamento]').selectOption({ label: 'Pix' });
  await checkout.getByRole('checkbox', { name: /Registrar R\$ 710,00 no caixa/ }).check();
  await checkout.getByLabel('Conta financeira').selectOption({ label: 'Caixa QA' });
  await checkout.getByRole('button', { name: 'Registrar recebimento e fechar' }).click();
  await expect(checkout).toBeHidden();
  expect(reqCheckout).toMatchObject({ recebimento: { idconta_financeira: 7, saldo_confirmado: '710.00' } });
  await page.getByRole('button', { name: 'Fechar detalhe' }).click();
  await expect(page).toHaveURL(/\/recepcao$/);
  expect(errors).toEqual([]);
});
test('QA: troca de reserva não exibe dados ou recebimentos da reserva anterior', async ({ page }) => {
  await mockAdminApi(page);
  await page.routeWebSocket('**/*', socket => socket.close());
  await page.route(`${API}/frigobares`, route => route.fulfill({ json: [] }));
  await page.route(`${API}/fiscal/reserva/*`, route => route.fulfill({ json: [] }));
  await page.route(u => u.pathname === '/api/v1/reservas/90/recebimentos', route => route.fulfill({ json: [{
    id: 1, idlancamento: 1, data: HOJE, valor: '105', observacao: 'Recebimento exclusivo da reserva anterior',
  }] }));
  let liberarDetalhe!: () => void;
  const aguardaDetalhe = new Promise<void>((resolve) => { liberarDetalhe = resolve; });
  let liberarRecebimentos!: () => void;
  const aguardaRecebimentos = new Promise<void>((resolve) => { liberarRecebimentos = resolve; });
  await page.route(u => u.pathname === '/api/v1/reservas/91', async route => {
    await aguardaDetalhe;
    await route.fulfill({ json: {
      ...NACASA(91, 'Novo hóspede QA', DEPOIS), idacomodacao: 3, idcliente: 91,
      acomodacao_numero: 3, checkin_em: HOJE + 'T14:00:00-03:00', valordiaria: '350',
      consumo: { status: 'pendente', valor_estadia: '700', valor_itens: '10', valor_adicional: '0' },
    } });
  });
  await page.route(`${API}/reservas/91/*`, async route => {
    if (route.request().url().endsWith('/recebimentos')) await aguardaRecebimentos;
    await route.fulfill({ json: [] });
  });
  await page.addInitScript(() => {
    localStorage.setItem('clarituz.access', 'qa-test-token');
    localStorage.setItem('clarituz.user', JSON.stringify({ id: 1, nome: 'QA', nivel: 1 }));
  });

  await page.goto('/recepcao/reserva/90');
  const detalhe = page.getByRole('dialog', { name: 'Detalhe da reserva' });
  const antigo = detalhe.getByText('Recebimento exclusivo da reserva anterior', { exact: false });
  await expect(antigo).toBeVisible();

  // Simula a navegação do histórico sem recarregar a aplicação, forçando o Router a reutilizar o detalhe.
  await page.evaluate(() => {
    history.pushState(null, '', '/recepcao/reserva/91');
    window.dispatchEvent(new PopStateEvent('popstate', { state: null }));
  });
  await expect(detalhe.getByRole('status', { name: 'Carregando reserva…' })).toBeVisible();
  await expect(antigo).toHaveCount(0);
  liberarDetalhe();
  await expect(detalhe.getByRole('heading', { name: /Dados da reserva Nº\s*91/ })).toBeVisible();
  await expect(detalhe.getByText('Consultando recebimentos…')).toBeVisible();
  await expect(detalhe.getByText('Nenhum recebimento manual registrado.')).toHaveCount(0);
  liberarRecebimentos();
  await expect(detalhe.getByText('Nenhum recebimento manual registrado.')).toBeVisible();
  await expect(antigo).toHaveCount(0);
});

test('QA3: recebimento não abre zerado e tolera falha de opções', async ({ page }) => {
  await mockAdminApi(page);
  await page.route(`${API}/frigobares`, route => route.fulfill({ json: [] }));
  await page.route(`${API}/fiscal/reserva/90`, route => route.fulfill({ json: [] }));
  let liberar!: () => void;
  const espera = new Promise<void>(resolve => { liberar = resolve; });
  await page.route(u => u.pathname === '/api/v1/reservas/90/recebimentos', async route => {
    await espera;
    await route.fulfill({ json: [{ id: 1, data: HOJE, valor: '100' }] });
  });
  let tentativas = 0;
  await page.route(u => u.pathname === '/api/v1/financeiro/contas', route => {
    tentativas++;
    return tentativas === 1
      ? route.fulfill({ status: 503, json: {} })
      : route.fulfill({ json: [{ id: 7, nome: 'Caixa QA', tipo: 'caixa', ativo: true }] });
  });
  await page.addInitScript(() => {
    localStorage.setItem('clarituz.access', 'qa-test-token');
    localStorage.setItem('clarituz.user', JSON.stringify({ id: 1, nome: 'QA', nivel: 1 }));
  });
  await page.goto('/recepcao/reserva/90');
  const detalhe = page.getByRole('dialog', { name: 'Detalhe da reserva' });
  const form = detalhe.locator('form.receb-form');
  const valor = form.locator('input[formcontrolname=valor]');
  await expect(detalhe.getByText('Consultando recebimentos…')).toBeVisible();
  await expect(form).toHaveCount(0);
  liberar();
  await expect(detalhe.getByText('Não foi possível carregar as opções de recebimento.')).toBeVisible();
  await expect(form).toHaveCount(0);
  await detalhe.getByRole('button', { name: 'Tentar novamente' }).click();
  await expect(valor).toHaveValue('260');
  await expect(form.locator('select[formcontrolname=idconta_financeira] option:checked')).toHaveText('Caixa QA');
  await expect(form.locator('select[formcontrolname=idforma_pagamento] option:checked')).toHaveText('Pix');
});
