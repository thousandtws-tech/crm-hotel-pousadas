import { expect, test } from '@playwright/test';

const API = '**/api/v1';
test.use({ launchOptions: { args: ['--use-fake-device-for-media-stream', '--use-fake-ui-for-media-stream'] } });

for (const foto of ['enviada', 'falha', 'removida'] as const) {
test('Recepção cadastra passaporte, foto ' + foto + ' e abre a reserva', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 820 });
  let solicitacoes = 0;
  let cadastro: any;
  let uploads = 0;
  await page.routeWebSocket('**/socket/**', () => {});
  await page.route(API + '/**', (route) => {
    const path = new URL(route.request().url()).pathname;
    if (path.endsWith('/auth/login')) return route.fulfill({ json: {
      access_token: 'e2e-access', refresh_token: 'e2e-refresh', token_type: 'Bearer', expira_em: 3600,
      funcionario: { id: 1, nome: 'Recepção teste', nivel: 3, ativo: true, login: 'recepcao' },
    } });
    if (path.endsWith('/clientes/internacionais')) {
      solicitacoes++;
      cadastro = route.request().postDataJSON();
      if (solicitacoes === 1) return route.fulfill({ status: 409, json: { message: 'Documento duplicado' } });
      const { cliente } = cadastro;
      return route.fulfill({ status: 201, json: { ...cliente, id: 51, cpf: '', internacional: true, ativo: true } });
    }
    if (path.endsWith('/foto')) {
      expect(solicitacoes).toBe(2);
      expect(path).toBe('/api/v1/clientes/51/foto');
      expect(route.request().method()).toBe('PUT');
      expect(route.request().headers()['content-type']).toContain('image/jpeg');
      expect(route.request().postDataBuffer()?.length).toBeGreaterThan(100);
      uploads++;
      return foto === 'falha'
        ? route.fulfill({ status: 500, json: {} })
        : route.fulfill({ status: 204 });
    }
    if (path.endsWith('/clientes')) {
      expect(new URL(route.request().url()).searchParams.get('apenas_internacionais')).toBe('true');
      return route.fulfill({ json: { items: [], total: 0 } });
    }
    if (path.endsWith('/reservas/painel-recepcao')) return route.fulfill({ json: { chegadas: [], na_casa: [], mapa: [] } });
    if (path.endsWith('/reservas/precos-grade')) return route.fulfill({ json: [] });
    if (path.endsWith('/dashboard')) return route.fulfill({ json: {
      cards: {}, checkins_pendentes: [], checkouts_pendentes: [], ultimas_reservas: [], acomodacoes_disponiveis: [], acomodacoes_ocupadas: [],
    } });
    if (/\/(mapa|bloqueios|operadoras|grupos|formas-pagamento|eventos)$/.test(path))
      return route.fulfill({ json: [] });
    return route.fulfill({ json: { items: [], total: 0 } });
  });
  await page.goto('/login');
  await page.locator('[formcontrolname="login"]').fill('recepcao');
  await page.locator('[formcontrolname="senha"]').fill('senha-sintetica');
  await page.locator('button[type="submit"]').click();
  await expect(page).not.toHaveURL(/\/login/);
  await page.goto('/recepcao');
  const painel = page.getByRole('dialog', { name: 'Hóspedes internacionais' });
  const gatilho = page.getByRole('button', { name: 'Hóspedes internacionais', exact: true });
  const abaReservas = page.getByRole('tab', { name: 'Reservas', exact: true });
  await abaReservas.click();
  await gatilho.click();
  await expect(page).toHaveURL(/\/recepcao$/);
  await expect(painel.getByText('Etapa 1 de 4')).toBeVisible();
  await expect(painel.getByRole('searchbox')).toBeVisible();
  await painel.getByRole('button', { name: 'Novo hóspede', exact: true }).click();
  await expect(painel.getByText('Etapa 2 de 4')).toBeVisible();
  const passaporte = painel.getByLabel('Número do passaporte');
  const emissor = painel.getByLabel('País emissor (código)');
  const nascimento = painel.getByRole('textbox', { name: 'Data de nascimento' });
  const nome = painel.getByLabel('Nome completo');
  async function medirCampos() {
    return Promise.all([passaporte, emissor, nascimento, nome].map(async (campo) => (await campo.boundingBox())!));
  }
  await page.setViewportSize({ width: 1366, height: 930 });
  await expect.poll(async () => {
    const [p, e, n, nomeBox] = await medirCampos();
    return Math.max(Math.abs(p.y - e.y), Math.abs(p.height - e.height), Math.abs(p.height - n.height), Math.abs(n.x - nomeBox.x), Math.abs(n.width - nomeBox.width));
  }).toBeLessThan(1.1);
  await page.setViewportSize({ width: 390, height: 820 });
  await expect.poll(async () => {
    const [p, e, n, nomeBox] = await medirCampos();
    return e.y > p.y && n.y > e.y && [p, e, n].every((b) => Math.abs(b.x - nomeBox.x) < 1.1 && Math.abs(b.width - nomeBox.width) < 1.1);
  }).toBe(true);
  await expect(painel.getByRole('heading', { name: 'Identificação e passaporte' })).toBeFocused();
  const continuar = painel.getByRole('button', { name: 'Continuar para contato' });
  await expect(continuar).toBeInViewport();
  await continuar.click();
  await expect(painel.getByRole('alert')).toContainText('campos obrigatórios');
  expect(solicitacoes).toBe(0);
  await painel.getByLabel('Nome completo').fill('Hóspede Internacional Teste');
  await painel.getByLabel('Nacionalidade').fill('Argentina');
  await painel.getByLabel('País de residência').fill('Chile');
  await painel.getByLabel('Número do passaporte').fill('AB-001');
  await painel.getByLabel('País emissor (código)').fill('ar');
  await painel.getByRole('textbox', { name: 'Data de nascimento' }).fill('04051991');
  await continuar.click();
  await expect(painel.getByText('Etapa 3 de 4')).toBeVisible();
  await painel.getByRole('button', { name: 'Voltar', exact: true }).click();
  await expect(painel.getByLabel('Nome completo')).toHaveValue('Hóspede Internacional Teste');
  await continuar.click();
  await painel.getByRole('button', { name: 'Revisar cadastro' }).click();
  await expect(painel.getByText('Etapa 4 de 4')).toBeVisible();
  await expect(painel.getByText('AB-001 · AR', { exact: true })).toBeVisible();
  expect(solicitacoes).toBe(0);
  const tirar = painel.getByRole('button', { name: 'Tirar foto', exact: true });
  const camera = page.getByRole('dialog', { name: 'Capturar foto do hóspede' });
  const previa = painel.getByAltText('Prévia da foto do hóspede');
  await expect(camera).toHaveCount(0);
  await tirar.click();
  await expect(camera).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(camera).toHaveCount(0);
  await expect(tirar).toBeFocused();
  await tirar.click();
  await camera.getByRole('button', { name: 'Capturar', exact: false }).click();
  await camera.getByRole('button', { name: 'Usar foto' }).click();
  await expect.poll(() => previa.evaluate((img: HTMLImageElement) => img.naturalWidth)).toBeGreaterThan(0);
  expect(uploads).toBe(0);
  if (foto === 'removida') {
    await painel.getByRole('button', { name: 'Remover foto' }).click();
    await expect(previa).toHaveCount(0);
  }
  const acao = painel.getByRole('button', { name: 'Cadastrar e reservar' });
  await expect(acao).toBeInViewport();
  await acao.click();
  await expect(painel.getByRole('alert')).toContainText('já está cadastrado');
  expect(uploads).toBe(0);
  if (foto !== 'removida') await expect(previa).toBeVisible();
  await expect(page.getByRole('dialog', { name: 'Nova reserva' })).toHaveCount(0);
  await acao.click();
  const reserva = page.getByRole('dialog', { name: 'Nova reserva' });
  await expect(reserva.getByText('Hóspede Internacional Teste', { exact: true })).toBeVisible();
  expect(uploads).toBe(foto === 'removida' ? 0 : 1);
  if (foto === 'falha') await expect(page.getByText('O cadastro foi salvo, mas a foto não foi confirmada.', { exact: false })).toBeVisible();
  expect(cadastro.cliente).not.toHaveProperty('cpf');
  expect(cadastro).toMatchObject({ pais_emissor: 'AR', passaporte: 'AB-001' });
  expect(solicitacoes).toBe(2);
  await expect(reserva.getByRole('button', { name: 'Verificar disponibilidade' })).toBeDisabled();
  await expect(painel).toHaveCount(0);
  await page.keyboard.press('Escape');
  await expect(painel.getByText('Etapa 1 de 4')).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(painel).toHaveCount(0);
  await expect(gatilho).toBeFocused();
  await expect(abaReservas).toHaveAttribute('aria-selected', 'true');

  await page.goto('/recepcao/hospedes-internacionais');
  await expect(painel.getByText('Etapa 1 de 4')).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(page).toHaveURL(/\/recepcao$/);
});
}
