import { expect, test, type Page } from '@playwright/test';

const API = '**/api/v1';
const dataLocal = (dias: number) => {
  const data = new Date();
  data.setDate(data.getDate() + dias);
  return `${data.getFullYear()}-${String(data.getMonth() + 1).padStart(2, '0')}-${String(data.getDate()).padStart(2, '0')}`;
};
const HOJE = dataLocal(0);
const DEPOIS = dataLocal(3);

const DASH = {
  cards: {
    total_acomodacoes: 12,
    acomodacoes_disponiveis: 7,
    acomodacoes_ocupadas: 5,
    hospedes_atuais: 9,
    checkins_hoje: 1,
    checkouts_hoje: 0,
    checkins_pendentes_hoje: 2,
    checkouts_pendentes_hoje: 1,
  },
  checkins_pendentes: [
    { idreserva: 42, cliente_nome: 'Ana Souza', acomodacao_nome: 'Suíte 01', entradaprevista: dataLocal(-1) },
    { idreserva: 43, cliente_nome: 'Diego Melo', acomodacao_nome: 'Chalé 02', entradaprevista: HOJE },
  ],
  checkouts_pendentes: [
    { idreserva: 90, cliente_nome: 'Bruno Lima', acomodacao_nome: 'Quarto 03', saidaprevista: HOJE },
  ],
  ultimas_reservas: [
    { id: 97, cliente_nome: 'Ana Souza', acomodacao_nome: 'Suíte 01', acomodacao_numero: 1, acomodacao_cor: '#4b95ab', idcliente: 1, quantidade_hospedes: 2, entradaprevista: HOJE, saidaprevista: DEPOIS, status: 'p', valor_diaria: '280', valor_total: '840' },
    { id: 96, cliente_nome: 'Bruno Lima', acomodacao_nome: 'Quarto 03', acomodacao_numero: 3, acomodacao_cor: '#8fa3ab', idcliente: 2, quantidade_hospedes: 1, entradaprevista: HOJE, saidaprevista: DEPOIS, status: 'i', valor_diaria: '190', valor_total: '570' },
    { id: 95, cliente_nome: 'Carla Nunes', acomodacao_nome: 'Chalé 02', acomodacao_numero: 2, acomodacao_cor: '#4b95ab', idcliente: 3, quantidade_hospedes: 2, entradaprevista: HOJE, saidaprevista: DEPOIS, status: 'f', valor_diaria: '230', valor_total: '460' },
  ],
  acomodacoes_disponiveis: [],
  acomodacoes_ocupadas: [],
};

const SERIE_DIAS = Array.from({ length: 14 }, (_, i) => ({
  rotulo: `${String(i + 1).padStart(2, '0')}/11`,
  valor: String(200 + ((i * 137) % 520)),
  quantidade: (i * 7) % 4,
}));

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
    if (url.includes('/dashboard')) body = DASH;
    else if (url.includes('/financeiro/painel'))
      body = {
        resumo: { recebido_online: '0', recebido: '6120.00', previsto: '2380.00', vendas: '0', contas_abertas: '0' },
        serie_recebido: SERIE_DIAS,
        serie_reservas: SERIE_DIAS,
        serie_por_pagamento: [
          { rotulo: 'Cartão', valor: '3800' },
          { rotulo: 'Pix', valor: '1900' },
          { rotulo: 'Dinheiro', valor: '420' },
        ],
        serie_por_acomodacao: [
          { rotulo: 'Suíte 01', valor: '2400' },
          { rotulo: 'Chalé 02', valor: '1610' },
          { rotulo: 'Quarto 03', valor: '980' },
        ],
      };
    else if (url.includes('/financeiro/resumo')) body = { recebido: '6120.00', previsto: '2380.00', vendas: '0', contas_abertas: '0' };
    else if (url.includes('/series/por-pagamento'))
      body = [
        { rotulo: 'Cartão', valor: '3800' },
        { rotulo: 'Pix', valor: '1900' },
        { rotulo: 'Dinheiro', valor: '420' },
      ];
    else if (url.includes('/series/por-acomodacao'))
      body = [
        { rotulo: 'Suíte 01', valor: '2400' },
        { rotulo: 'Chalé 02', valor: '1610' },
        { rotulo: 'Quarto 03', valor: '980' },
      ];
    else if (url.includes('/series/')) body = SERIE_DIAS;
    else if (url.includes('/eventos')) body = [];
    else body = { items: [], total: 0 };
    return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(body) });
  });
}

test.use({ viewport: { width: 1920, height: 1080 } });

test('dashboard — visual minimalista', async ({ page }, testInfo) => {
  await mockAdminApi(page);
  await page.routeWebSocket('**/socket/**', () => {});

  await page.goto('/login');
  await page.locator('input[formcontrolname="login"]').fill('admin');
  await page.locator('input[formcontrolname="senha"]').fill('senha-sintetica');
  await page.locator('button[type="submit"]').click();
  await expect(page).not.toHaveURL(/\/login/, { timeout: 15_000 });

  await page.route(`${API}/estabelecimento`, (route) => {
    expect(route.request().headers().authorization).toBe('Bearer e2e-access');
    return route.fulfill({ json: { id: 47 } });
  });
  await page.route(`${API}/publico/identidade`, (route) => route.fulfill({
    json: { version: 1, aparencia: {
      cor_icones: '#663399', fundo_cartoes: '#e3aa80', borda_cartoes: '#994455', grafico_primaria: '#8744aa',
    } },
  }));
  let liberarNavegacao!: () => void;
  const aguardarSplash = new Promise<void>((resolve) => { liberarNavegacao = resolve; });
  await page.route(`${API}/verificacao/minha`, async (route) => {
    await aguardarSplash;
    await route.fulfill({ json: { bloqueado: false } });
  });
  await page.goto('/dashboard', { waitUntil: 'domcontentloaded' });
  const splash = page.locator('app-fullscreen-loader .fsl-box');
  try {
    await expect(splash.getByRole('status')).toHaveText('Preparando seu painel…');
    await expect(splash.getByText('ID 47', { exact: true })).toBeVisible();
    const logo = splash.getByRole('img', { name: 'Pousada Espírito do Mar' });
    await expect(logo).toHaveAttribute('src', 'logo.svg');
    await expect.poll(() => logo.evaluate((imagem: HTMLImageElement) => imagem.naturalWidth)).toBeGreaterThan(0);
    await page.screenshot({ path: testInfo.outputPath('identidade-pousada.png'), animations: 'disabled' });
  } finally {
    liberarNavegacao();
  }
  await expect(splash).toBeHidden();
  const marcaNoMenu = page.getByRole('link', { name: 'Início' });
  await expect(marcaNoMenu).toHaveAccessibleDescription('Pousada Espírito do Mar');
  await expect(marcaNoMenu).not.toContainText('ID 47');
  const alternarMenu = page.getByRole('button', { name: 'Alternar menu' });
  await alternarMenu.click();
  await expect(alternarMenu).toHaveAttribute('aria-expanded', 'false');
  await expect.poll(() => marcaNoMenu.locator('img').evaluate((logo) => {
    const quadro = logo.getBoundingClientRect();
    const lateral = logo.closest('aside')!.getBoundingClientRect();
    const distanciaDoCentro = Math.abs(quadro.left + quadro.width / 2 - lateral.left - lateral.width / 2);
    return quadro.width === 36 && quadro.left >= lateral.left && quadro.right <= lateral.right && distanciaDoCentro <= 1;
  })).toBe(true);
  await alternarMenu.click();
  await expect(page.locator('h2.d-titulo')).toContainText('Dashboard', { timeout: 15_000 });
  const recepcao = page.getByRole('region', { name: 'Recepção hoje' });
  const resultados = page.getByRole('region', { name: 'Resultados do período' });
  const receita = resultados.getByRole('article', { name: 'Recebimentos por dia' });
  await expect(recepcao).toContainText('5 de 12 acomodações ocupadas');
  await expect(recepcao.locator('.d-ocupacao .d-card-head mat-icon')).toHaveCSS('color', 'rgb(102, 51, 153)');
  await expect(recepcao).toContainText('1 pendência em atraso');
  await expect(recepcao.getByRole('link', { name: /Ana Souza/ })).toHaveAttribute('href', '/reservas/42');
  await expect(resultados).toContainText('6.120,00');
  await expect(receita.locator('canvas').first()).toBeVisible();
  await expect(receita).toHaveCSS('border-top-color', 'rgb(153, 68, 85)');
  await expect.poll(() => receita.locator('canvas').first().evaluate((canvas: HTMLCanvasElement) => {
    const pixels = canvas.getContext('2d')!.getImageData(0, 0, canvas.width, canvas.height).data;
    for (let i = 0; i < pixels.length; i += 4) {
      if (pixels[i] === 135 && pixels[i + 1] === 68 && pixels[i + 2] === 170 && pixels[i + 3] === 255) return true;
    }
    return false;
  })).toBe(true);
  await receita.getByText('Ver dias com recebimentos', { exact: true }).click();
  await expect(receita.getByText('200,00', { exact: false }).first()).toBeVisible();
  await receita.getByText('Ver dias com recebimentos', { exact: true }).click();

  await page.screenshot({ path: 'capturas-crm/dashboard-min-1920.png' });

  await page.route(`${API}/financeiro/painel?*`, (route) => route.fulfill({
    json: {
      resumo: { recebido_online: '0', recebido: '0', previsto: '0' },
      serie_por_pagamento: [], serie_por_acomodacao: [],
      serie_recebido: SERIE_DIAS.map((dia) => ({ ...dia, valor: '0', quantidade: 0 })),
      serie_reservas: SERIE_DIAS.map((dia) => ({ ...dia, quantidade: 0 })),
    },
  }));
  const filtro = resultados.getByRole('button', { name: '7 dias' });
  await filtro.click();
  await expect(filtro).toHaveAttribute('aria-pressed', 'true');
  await expect(receita).toContainText('Nenhum recebimento registrado neste período.');
  await expect(receita.locator('canvas')).toHaveCount(0);
  await expect(resultados).toContainText('Nenhuma reserva criada neste período.');
  await expect(recepcao).toContainText('5 de 12 acomodações ocupadas');
});
