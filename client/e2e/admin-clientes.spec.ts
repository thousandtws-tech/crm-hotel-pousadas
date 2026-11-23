import { expect, test, type Page } from '@playwright/test';

const API = 'https://api-production-19dc.up.railway.app/api/v1';

const CLIENTES = [
  {
    id: 1, nome: 'Maria da Silva Santos', cpf: '123.456.789-00',
    data_nascimento: '1985-03-14', email: 'maria.silva@email.com', telefone: '(47) 99999-1234',
    estado: 'SC', cidade: 'Florianópolis', nacionalidade: 'Brasileira', naturalidade: null,
    profissao: 'Advogada', logradouro: null, numero: null, complemento: null, bairro: null,
    cep: null, pais: 'Brasil', ativo: true, tem_foto: false, version: 1,
    criado_em: '2025-01-10T10:00:00Z', atualizado_em: '2025-01-10T10:00:00Z',
  },
  {
    id: 2, nome: 'João Pedro Oliveira', cpf: 'SITE-a1b2c3d4',
    data_nascimento: '1990-07-22', email: null, telefone: null,
    estado: null, cidade: null, nacionalidade: null, naturalidade: null,
    profissao: null, logradouro: null, numero: null, complemento: null, bairro: null,
    cep: null, pais: null, ativo: true, tem_foto: false, version: 1,
    criado_em: '2025-02-01T10:00:00Z', atualizado_em: '2025-02-01T10:00:00Z',
  },
  {
    id: 3, nome: 'Ana Beatriz Costa', cpf: '987.654.321-00',
    data_nascimento: '1978-11-05', email: 'ana.costa@email.com', telefone: '(47) 98888-7777',
    estado: 'SC', cidade: 'Balneário Camboriú', nacionalidade: 'Brasileira', naturalidade: null,
    profissao: null, logradouro: null, numero: null, complemento: null, bairro: null,
    cep: null, pais: 'Brasil', ativo: false, tem_foto: false, version: 2,
    criado_em: '2024-08-15T10:00:00Z', atualizado_em: '2025-03-01T10:00:00Z',
  },
];

const PNG_1PX = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==',
  'base64'
);

const PAISES = [
  { cca2: 'BR', name: { common: 'Brazil' }, translations: { por: { common: 'Brasil' } }, idd: { root: '+5', suffixes: ['5'] } },
  { cca2: 'AR', name: { common: 'Argentina' }, translations: { por: { common: 'Argentina' } }, idd: { root: '+5', suffixes: ['4'] } },
  { cca2: 'US', name: { common: 'United States' }, translations: { por: { common: 'Estados Unidos' } }, idd: { root: '+1', suffixes: [''] } },
];

async function mockApisExternas(page: Page): Promise<void> {
  await page.route('https://viacep.com.br/ws/**', (route) =>
    route.fulfill({
      status: 200, contentType: 'application/json',
      body: JSON.stringify({
        cep: '88015-000', logradouro: 'Rua Felipe Schmidt', bairro: 'Centro',
        localidade: 'Florianópolis', uf: 'SC',
      }),
    })
  );
  await page.route('https://restcountries.com/**', (route) =>
    route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(PAISES) })
  );
  await page.route('https://servicodados.ibge.gov.br/api/v1/localidades/estados?orderBy=nome', (route) =>
    route.fulfill({
      status: 200, contentType: 'application/json',
      body: JSON.stringify([
        { id: 35, sigla: 'SP', nome: 'São Paulo' },
        { id: 42, sigla: 'SC', nome: 'Santa Catarina' },
        { id: 41, sigla: 'PR', nome: 'Paraná' },
      ]),
    })
  );
  await page.route(/servicodados\.ibge\.gov\.br\/api\/v1\/localidades\/estados\/\w+\/municipios.*/, (route) =>
    route.fulfill({
      status: 200, contentType: 'application/json',
      body: JSON.stringify([
        { id: 1, nome: 'Balneário Camboriú' },
        { id: 2, nome: 'Florianópolis' },
      ]),
    })
  );
  await page.route('https://flagcdn.com/**', (route) =>
    route.fulfill({ status: 200, contentType: 'image/png', body: PNG_1PX })
  );
}

async function mockAdminApi(page: Page): Promise<void> {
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
    if (url.includes('/clientes')) body = { items: CLIENTES, total: CLIENTES.length };
    else if (url.includes('/dashboard'))
      body = { cards: { total_acomodacoes: 1, acomodacoes_disponiveis: 1, acomodacoes_ocupadas: 0, hospedes_atuais: 0, checkins_hoje: 0, checkouts_hoje: 0, checkins_pendentes_hoje: 0, checkouts_pendentes_hoje: 0 }, checkins_pendentes: [], checkouts_pendentes: [], ultimas_reservas: [], acomodacoes_disponiveis: [], acomodacoes_ocupadas: [] };
    else if (url.includes('/series/') || url.includes('/eventos')) body = [];
    else if (url.includes('/resumo')) body = {};
    else body = { items: [], total: 0 };
    return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(body) });
  });
}

test.use({ viewport: { width: 1920, height: 1080 } });

test('clientes — página minimalista + drawer de cadastro', async ({ page }) => {
  await mockAdminApi(page);
  await mockApisExternas(page);

  await page.goto('/login');
  await page.locator('input[formcontrolname="login"]').fill('admin');
  await page.locator('input[formcontrolname="senha"]').fill('senha-sintetica');
  await page.locator('button[type="submit"]').click();
  await expect(page).not.toHaveURL(/\/login/, { timeout: 15_000 });

  await page.goto('/clientes');
  await expect(page.locator('h2.cli-titulo')).toContainText('Clientes', { timeout: 15_000 });
  await expect(page.locator('.cli-info-card')).toHaveCount(3);
  await expect(page.locator('.ag-row')).toHaveCount(3);
  await expect(page.locator('.dg-st')).toHaveCount(3);
  await expect(page.locator('.dg-acao').first()).toBeVisible();
  await expect(page.locator('.dg-tag')).toContainText('Via site');

  await page.screenshot({ path: 'capturas-crm/clientes-min-1920.png' });

  // Cadastrar cliente abre a drawer modal ancorada à direita
  await page.locator('#tour-novo').click();
  const drawer = page.locator('aside.drawer');
  await expect(drawer).toBeVisible();
  await expect(drawer.locator('h5')).toContainText('Novo cliente');
  const box = await drawer.boundingBox();
  const vw = page.viewportSize()!.width;
  expect(box!.x + box!.width).toBeGreaterThan(vw - 2); // encostada à direita
  expect(box!.height).toBeGreaterThan(1000); // altura total
  await expect(drawer.locator('button[type="submit"]')).toContainText('Cadastrar cliente');

  await page.screenshot({ path: 'capturas-crm/clientes-drawer-1920.png' });
  await page.screenshot({
    path: 'capturas-crm/clientes-drawer-topo.png',
    clip: { x: 1340, y: 0, width: 580, height: 140 },
  });

  // a drawer cobre header, sidebar e a bolha da MAR IA (z-index efetivo)
  const topo = await page.evaluate(() => {
    const alvo = document.elementFromPoint(1880, 1040);
    return alvo?.closest('.drawer-foot-acoes, .mar-fab')?.className ?? 'nada';
  });
  expect(topo).toContain('drawer-foot-acoes');

  // ViaCEP: CEP com 8 dígitos preenche endereço automaticamente
  await drawer.locator('#cli-cep').fill('88015000');
  await expect(drawer.locator('#cli-logr')).toHaveValue('Rua Felipe Schmidt');
  await expect(drawer.locator('#cli-bairro')).toHaveValue('Centro');
  await expect(drawer.locator('#cli-cidade')).toHaveValue('Florianópolis');
  await expect(drawer.locator('#cli-uf')).toHaveValue('SC');
  await expect(drawer.locator('.pais-btn-txt')).toHaveText('Brasil');

  // Seletor de país com bandeiras: busca + seleção atualizam DDI do telefone
  await drawer.locator('.pais-btn').click();
  await expect(drawer.locator('.pais-item')).toHaveCount(3);
  await expect(drawer.locator('.pais-item .flag').first()).toBeVisible();
  await drawer.locator('.pais-busca-wrap input').fill('arg');
  await expect(drawer.locator('.pais-item')).toHaveCount(1);
  await drawer.locator('.pais-item').first().click();
  await expect(drawer.locator('.pais-btn-txt')).toHaveText('Argentina');
  await expect(drawer.locator('.ddi')).toHaveText('+54');
  await expect(drawer.locator('#cli-fone')).toHaveClass(/com-ddi/);

  // Nacionalidade: combobox filtrável estilizado (sem datalist nativo)
  const nacio = drawer.locator('#cli-nacio');
  await nacio.click();
  await expect(drawer.locator('#nac-lista')).toBeVisible();
  await page.screenshot({
    path: 'capturas-crm/clientes-nac-combo.png',
    clip: { x: 1440, y: 380, width: 460, height: 320 },
  });
  await nacio.fill('port');
  await expect(drawer.locator('#nac-lista .pais-item')).toHaveCount(1);
  await drawer.locator('#nac-lista .pais-item').first().click();
  await expect(nacio).toHaveValue('Portuguesa');

  await page.screenshot({ path: 'capturas-crm/clientes-drawer-geo.png' });
});
