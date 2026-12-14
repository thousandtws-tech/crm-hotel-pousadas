import { expect, test, type Page } from '@playwright/test';

const API = '**/api/v1';

const FRIGOBARES = [
  { id: 1, idacomodacao: 1, modelo: 'Consul 80L', patrimonio: '000123', ativo: true, version: 1, criado_em: '2025-01-10T10:00:00Z' },
  { id: 2, idacomodacao: 2, modelo: 'Brastemp 93L', patrimonio: '000124', ativo: true, version: 1, criado_em: '2025-01-10T10:00:00Z' },
  { id: 3, idacomodacao: 1, modelo: null, patrimonio: null, ativo: false, version: 1, criado_em: '2025-01-10T10:00:00Z' },
];

const ACOMODACOES = [
  {
    id: 1, nome: 'Suíte Master', numero: 1, andar: 1, descricao: null,
    idtipo_acomodacao: 1, valor: 350, capacidade: 4, cor: '#1a6f8a',
    ativo: true, version: 1, criado_em: '2025-01-10T10:00:00Z', atualizado_em: '2025-01-10T10:00:00Z',
  },
  {
    id: 2, nome: 'Chalé Jardim', numero: 2, andar: 0, descricao: null,
    idtipo_acomodacao: 2, valor: 280, capacidade: 2, cor: '#b5811f',
    ativo: true, version: 1, criado_em: '2025-02-01T10:00:00Z', atualizado_em: '2025-02-01T10:00:00Z',
  },
];

const ITENS = [
  { id: 10, idfrigobar: 1, iditem: 5, quantidade: 4, ativo: true, version: 1, item_nome: 'Água sem gás', valor_unitario: '6.00' },
  { id: 11, idfrigobar: 1, iditem: 6, quantidade: 2, ativo: true, version: 1, item_nome: 'Cerveja long neck', valor_unitario: '12.00' },
];

async function mockAdminApi(page: Page): Promise<void> {
  const itens = ITENS.map((i) => ({ ...i }));
  const estoque = [{ id: 5, nome: 'Água sem gás', idcategoria: 1, quantidade: 12, ativo: true }];
  const categorias = [{ id: 1, nome: 'Bebidas', ativo: true }];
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
    if (url.includes('/frigobares/painel'))
      body = { frigobares: FRIGOBARES, acomodacoes: ACOMODACOES, itens: estoque, categorias };
    else if (url.endsWith('/frigobares/1/itens') && route.request().method() === 'POST') {
      const { iditem, quantidade } = route.request().postDataJSON();
      const produto = itens.find((i) => i.iditem === iditem)!;
      produto.quantidade += quantidade;
      estoque[0].quantidade -= quantidade;
      body = produto;
    }
    else if (/\/frigobares\/\d+\/itens$/.test(url))
      body = itens.filter((i) => url.endsWith(`/frigobares/${i.idfrigobar}/itens`));
    else if (url.includes('/frigobares')) body = FRIGOBARES;
    else if (url.includes('/estoque/itens')) body = { items: estoque, total: estoque.length };
    else if (url.includes('/estoque/categorias')) body = [];
    else if (url.includes('/acomodacoes')) body = { items: ACOMODACOES, total: ACOMODACOES.length };
    else if (url.includes('/dashboard'))
      body = { cards: { total_acomodacoes: 1, acomodacoes_disponiveis: 1, acomodacoes_ocupadas: 0, hospedes_atuais: 0, checkins_hoje: 0, checkouts_hoje: 0, checkins_pendentes_hoje: 0, checkouts_pendentes_hoje: 0 }, checkins_pendentes: [], checkouts_pendentes: [], ultimas_reservas: [], acomodacoes_disponiveis: [], acomodacoes_ocupadas: [] };
    else if (url.includes('/series/') || url.includes('/eventos')) body = [];
    else if (url.includes('/resumo')) body = {};
    else body = { items: [], total: 0 };
    return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(body) });
  });
}

test.use({ viewport: { width: 1920, height: 1080 } });

test('frigobares — busca por acomodação e reposição em desktop e celular', async ({ page }) => {
  await mockAdminApi(page);
  await page.routeWebSocket('**/socket/**', () => {});

  await page.goto('/login');
  await page.locator('input[formcontrolname="login"]').fill('admin');
  await page.locator('input[formcontrolname="senha"]').fill('senha-sintetica');
  await page.locator('button[type="submit"]').click();
  await expect(page).not.toHaveURL(/\/login/, { timeout: 15_000 });

  await page.goto('/frigobares');
  await expect(page.locator('h2.fr-titulo')).toContainText('Frigobares', { timeout: 15_000 });
  await expect(page.locator('.fr-resultados')).toContainText('3 frigobares · 2 ativos');
  await expect(page.locator('.ag-row')).toHaveCount(3);
  await expect(page.locator('.dg-st')).toHaveCount(3);
  await expect(page.locator('.dg-st.neutro')).toHaveCount(1); // frigobar 3 inativo
  await expect(page.locator('.dg-acao').first()).toBeVisible();

  await page.getByRole('searchbox').fill('chale');
  await expect(page.locator('.ag-row')).toHaveCount(1);
  await expect(page.locator('.ag-row')).toContainText('Chalé Jardim');
  await page.getByRole('searchbox').fill('inexistente');
  await expect(page.getByText('Nenhum frigobar corresponde aos filtros')).toBeVisible();
  await page.getByRole('button', { name: 'Limpar filtros' }).click();
  await expect(page.getByRole('searchbox')).toBeFocused();
  await page.getByRole('switch', { name: 'Somente ativos' }).click();
  await expect(page.locator('.ag-row')).toHaveCount(2);

  // drawer abre à direita, por cima de tudo (incl. bolha MAR IA)
  await page.locator('#tour-novo').click();
  const drawer = page.locator('.drawer');
  await expect(drawer).toBeVisible();
  const box = await drawer.boundingBox();
  expect(box).not.toBeNull();
  expect(box!.x + box!.width).toBeGreaterThanOrEqual(1919);
  await page.locator('.drawer-fechar').click();
  await expect(drawer).toBeHidden();

  await page.getByRole('button', { name: 'Itens e reposição' }).first().click();
  const modal = page.getByRole('dialog', { name: /Suíte Master/ });
  await expect(modal).toBeVisible();
  await expect(modal.locator('.fr-itens li')).toHaveCount(2);
  await modal.getByRole('combobox', { name: 'Produto do estoque' }).click();
  await page.getByRole('option', { name: /Água sem gás/ }).click();
  await modal.getByRole('spinbutton', { name: 'Quantidade' }).fill('2');
  await modal.getByRole('button', { name: 'Repor item' }).click();
  await expect(modal.getByText('8 unidades', { exact: true })).toBeVisible();
  await page.screenshot({ path: 'capturas-crm/frigobares-min-1920.png', animations: 'disabled' });
  await page.keyboard.press('Escape');
  await expect(modal).toBeHidden();

  for (const width of [390, 320]) {
    await page.setViewportSize({ width, height: 844 });
    await expect(page.locator('.fr-tabela-desktop')).toBeHidden();
    await expect(page.locator('.fr-lista-mobile li')).toHaveCount(2);
    await page.locator('.fr-lista-mobile li').filter({ hasText: 'Chalé Jardim' })
      .getByRole('button', { name: 'Itens e reposição' }).click();
    const outro = page.getByRole('dialog', { name: /Chalé Jardim/ });
    await expect(outro.getByText('Nenhum item neste frigobar')).toBeVisible();
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(width);
    await outro.getByRole('button', { name: 'Fechar itens e reposição' }).click();
  }
});
