import { expect, test, type Page } from '@playwright/test';

const API = '**/api/v1';
const agua = {
  id: 51, nome: 'Água mineral', idcategoria: 1, quantidade: 0, estoque_minimo: 12,
  unidade: 'un', ativo: true, eh_insumo: false, valor_unitario: '2.50', version: 1,
};
const cafe = { ...agua, id: 52, nome: 'Café em grãos', quantidade: 2, estoque_minimo: 4, eh_insumo: true };

async function preparar(page: Page) {
  const gravacoes: string[] = [];
  const fornecedores = [{ id: 1, nome: 'Distribuidora Mar', ativo: true, lead_time_dias: 2 }];
  await page.routeWebSocket('**/socket/**', () => {});
  await page.route(`${API}/**`, (route) => {
    const url = new URL(route.request().url());
    const p = url.pathname.replace('/api/v1', '');
    const status = url.searchParams.get('status');
    let body: unknown = { items: [], total: 0 };
    if (route.request().method() === 'POST' && p !== '/auth/login') gravacoes.push(p);
    if (p === '/auth/login') {
      body = {
        access_token: 'e2e-access', refresh_token: 'e2e-refresh', token_type: 'Bearer', expira_em: 3600,
        funcionario: { id: 1, nome: 'Admin E2E', login: 'admin', nivel: 1, financeiro: true, ativo: true },
      };
    } else if (p === '/estoque/alertas') {
      body = [cafe, agua];
    } else if (p === '/estoque/itens/51') {
      body = { ...agua, quantidade: 1 };
    } else if (p === '/estoque/itens') {
      // Simula um item sugerido fora da página atual do catálogo de compras.
      body = { items: [cafe], total: 2 };
    } else if (p === '/estoque/categorias') {
      body = [{ id: 1, nome: 'Bebidas', ativo: true }];
    } else if (p === '/compras/fornecedores') {
      if (route.request().method() === 'POST') {
        const dados = route.request().postDataJSON();
        const atual = fornecedores.find((f) => f.nome === dados.nome);
        if (atual) {
          Object.assign(atual, dados);
          body = atual;
        } else {
          const fornecedor = { ...dados, id: fornecedores.length + 1, ativo: true };
          fornecedores.push(fornecedor);
          body = fornecedor;
        }
      } else {
        body = fornecedores;
      }
    } else if (p === '/compras/pedidos') {
      const pedidos = ['pendente', 'parcial'].map((estado, i) => ({
        id: i + 1, idfornecedor: 1, fornecedor: 'Distribuidora Mar', status: estado,
        data_prevista: '2026-12-21', criado_em: '2026-12-03T12:00:00Z',
        valor_total: '30.00', total_itens: 2, recebido_itens: i, origem: 'manual',
      })).filter((pedido) => !status || pedido.status === status);
      body = { items: pedidos, total: pedidos.length };
      if (route.request().method() === 'POST') {
        body = { pedido: { id: 3, valor_total: '27.50' }, itens: [] };
      }
    } else if (p.includes('/eventos') || p.endsWith('/impressoras') || p.includes('/series/')) {
      body = [];
    }
    return route.fulfill({ status: 200, json: body });
  });
  await page.goto('/login');
  await page.locator('[formcontrolname="login"]').fill('admin');
  await page.locator('[formcontrolname="senha"]').fill('senha-sintetica');
  await page.locator('button[type="submit"]').click();
  await expect(page).not.toHaveURL(/\/login/);
  return gravacoes;
}

test('suprimentos reúne as áreas e prepara reposição com o saldo atualizado', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  const gravacoes = await preparar(page);
  await page.goto('/suprimentos');
  const nav = page.getByRole('navigation', { name: 'Áreas de suprimentos' });
  await expect(page.getByRole('link', { name: 'Suprimentos', exact: true })).toHaveCount(1);
  await expect(nav.getByRole('link', { name: 'Visão geral' })).toHaveAttribute('aria-current', 'page');
  const estoque = page.getByRole('region', { name: 'Atenção no estoque' });
  await expect(estoque.getByRole('listitem').first()).toContainText('Água mineral');
  await expect(estoque.getByRole('listitem').first()).toContainText('Faltam 12 un para o mínimo');
  await expect(page.getByRole('link', { name: /1 Recebidos em parte/ })).toBeVisible();
  const cards = page.locator('.sup-painel > section');
  const [esquerdo, direito] = await Promise.all([cards.first().boundingBox(), cards.last().boundingBox()]);
  expect(esquerdo?.width).toBe(direito?.width);
  expect(esquerdo?.height).toBe(direito?.height);
  await page.screenshot({ path: 'capturas-crm/suprimentos-desktop.png', animations: 'disabled' });

  await page.getByRole('link', { name: 'Preparar compra de Água mineral' }).click();
  const pedido = page.getByRole('dialog', { name: /Novo pedido de compra/ });
  await expect(pedido.getByRole('combobox', { name: 'Item da linha 1' })).toHaveValue('51');
  await expect(pedido.getByRole('spinbutton', { name: 'Quantidade' })).toHaveValue('11');
  await expect(pedido.getByText(/Quantidade sugerida/)).toBeVisible();
  expect(gravacoes).toEqual([]);
  await pedido.getByRole('button', { name: 'Fechar', exact: true }).click();
  await expect(nav.getByRole('link', { name: 'Compras' })).toHaveAttribute('aria-current', 'page');
  await nav.getByRole('link', { name: 'Visão geral' }).click();
  await page.getByRole('link', { name: /1 Recebidos em parte/ }).click();
  await expect(page).toHaveURL(/\/suprimentos\/compras\?status=parcial$/);
  await expect(page.getByRole('tab', { name: /Parcial/, selected: true })).toBeVisible();
  await expect(page.getByRole('row', { name: /Pedido Nº 2 Distribuidora Mar/ })).toBeVisible();
  await expect(page.getByRole('row', { name: /Pedido Nº 1/ })).toHaveCount(0);

  for (const [antiga, nova] of [['estoque', 'estoque'], ['insumos', 'insumos'], ['compras', 'compras']]) {
    await page.goto('/' + antiga);
    await expect(page).toHaveURL(new RegExp('/suprimentos/' + nova + '$'));
  }
  await nav.getByRole('link', { name: 'Insumos' }).click();
  await expect(page.getByRole('button', { name: /Café em grãos/ })).toBeVisible();
  await page.getByRole('searchbox', { name: 'Buscar item' }).fill('inexistente');
  await expect(page.getByText('Nenhum item encontrado.')).toBeVisible();

  for (const width of [390, 320]) {
    await page.setViewportSize({ width, height: 844 });
    for (const area of ['Estoque', 'Insumos', 'Compras']) {
      await nav.getByRole('link', { name: area, exact: true }).click();
      await expect(page.getByRole('heading', { name: area, exact: true }).first()).toBeVisible();
      await expect.poll(() => page.evaluate(() => document.documentElement.scrollWidth)).toBe(width);
    }
    await nav.getByRole('link', { name: 'Visão geral' }).click();
    await expect(estoque.getByRole('link', { name: 'Preparar compra de Água mineral' })).toBeVisible();
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(width);
    if (width === 390) {
      await page.screenshot({ path: 'capturas-crm/suprimentos-mobile.png', animations: 'disabled' });
    }
    await estoque.getByRole('link', { name: 'Preparar compra de Água mineral' }).click();
    await expect(pedido.getByRole('spinbutton', { name: 'Quantidade' })).toHaveValue('11');
    await expect(pedido.getByRole('button', { name: 'Confirmar pedido' })).toBeInViewport();
    await expect.poll(async () => {
      const caixa = await pedido.boundingBox();
      return caixa ? Math.round(caixa.y + caixa.height) : 0;
    }).toBe(844);
    await expect.poll(() => page.evaluate(() => document.documentElement.scrollWidth)).toBe(width);
    await pedido.getByRole('button', { name: 'Fechar', exact: true }).click();
  }
});

test('fornecedores e pedidos abrem no rodapé e salvam pelos formulários', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 760 });
  const gravacoes = await preparar(page);
  await page.goto('/suprimentos/compras');
  await page.getByRole('button', { name: /^Fornecedores \d/ }).click();
  const novoFornecedor = page.getByRole('button', { name: 'Novo fornecedor' });
  await novoFornecedor.click();
  const fornecedor = page.getByRole('dialog', { name: 'Novo fornecedor' });
  await expect(fornecedor.getByRole('textbox', { name: /Nome do fornecedor/ })).toBeFocused();
  await expect.poll(async () => {
    const caixa = await fornecedor.boundingBox();
    return caixa ? Math.round(caixa.y + caixa.height) : 0;
  }).toBe(760);
  await page.keyboard.press('Escape');
  await expect(fornecedor).toBeHidden();
  await expect(novoFornecedor).toBeFocused();
  await novoFornecedor.click();
  await fornecedor.getByRole('textbox', { name: /Nome do fornecedor/ }).fill('Fornecedor de teste');
  await expect(fornecedor.getByRole('button', { name: 'Cadastrar fornecedor' })).toBeInViewport();
  await page.screenshot({ path: 'capturas-crm/suprimentos-fornecedor-sheet.png', animations: 'disabled' });
  await fornecedor.getByRole('button', { name: 'Cadastrar fornecedor' }).click();
  await expect(fornecedor).toBeHidden();
  const linha = page.getByRole('row', { name: /Fornecedor de teste/ });
  await linha.getByRole('button', { name: 'Editar fornecedor' }).click();
  const editar = page.getByRole('dialog', { name: 'Editar fornecedor' });
  await expect(editar.getByRole('textbox', { name: /Nome do fornecedor/ })).toHaveValue('Fornecedor de teste');
  await editar.getByRole('spinbutton', { name: /Prazo de entrega/ }).fill('4');
  await editar.getByRole('button', { name: 'Salvar alterações' }).click();
  await expect(editar).toBeHidden();
  await expect(linha).toContainText('4 dias');

  await page.getByRole('button', { name: 'Novo pedido', exact: true }).click();
  const pedido = page.getByRole('dialog', { name: 'Novo pedido de compra' });
  await pedido.getByRole('combobox', { name: 'Item da linha 1' }).selectOption('52');
  const confirmar = pedido.getByRole('button', { name: 'Confirmar pedido' });
  await expect(confirmar).toBeInViewport();
  await page.screenshot({ path: 'capturas-crm/suprimentos-pedido-sheet.png', animations: 'disabled' });
  await pedido.getByRole('button', { name: 'Abrir calendário' }).click();
  const calendario = page.locator('mat-datepicker-content');
  await expect(calendario).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(calendario).toBeHidden();
  await expect(pedido).toBeVisible();
  await confirmar.click();
  await expect(pedido).toBeHidden();
  expect(gravacoes).toEqual(['/compras/fornecedores', '/compras/fornecedores', '/compras/pedidos']);

  await page.route(`${API}/estoque/alertas`, (route) => route.fulfill({ json: [] }));
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto('/suprimentos');
  await expect(page.getByText(/Nenhum item no mínimo/)).toBeVisible();
  const medidas = await page.locator('.sup-painel > section').evaluateAll((cards) =>
    cards.map((card) => ({ largura: card.clientWidth, altura: card.clientHeight })),
  );
  expect(medidas[0]).toEqual(medidas[1]);
});
