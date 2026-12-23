import { expect, test, type Page } from '@playwright/test';

const API = '**/api/v1';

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

async function mockAdminApi(page: Page, clientes = CLIENTES): Promise<void> {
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
    if (url.includes('/clientes')) {
      const params = new URL(url).searchParams;
      const termo = params.get('busca')?.toLowerCase() ?? '';
      const somenteAtivos = params.get('apenas_ativos') === 'true';
      const resultados = clientes.filter((c) =>
        (!somenteAtivos || c.ativo) &&
        (c.nome.toLowerCase().includes(termo) || c.cpf.replace(/\D/g, '').includes(termo) || c.email?.includes(termo)),
      );
      const tamanho = Number(params.get('por_pagina') ?? 20);
      const inicio = (Number(params.get('page') ?? 1) - 1) * tamanho;
      body = { items: resultados.slice(inicio, inicio + tamanho), total: resultados.length };
    }
    else if (url.includes('/dashboard'))
      body = { cards: { total_acomodacoes: 1, acomodacoes_disponiveis: 1, acomodacoes_ocupadas: 0, hospedes_atuais: 0, checkins_hoje: 0, checkouts_hoje: 0, checkins_pendentes_hoje: 0, checkouts_pendentes_hoje: 0 }, checkins_pendentes: [], checkouts_pendentes: [], ultimas_reservas: [], acomodacoes_disponiveis: [], acomodacoes_ocupadas: [] };
    else if (/\/(operadoras|grupos|mapa|bloqueios|precos-grade|formas-pagamento)(?:\?|$)/.test(url)) body = [];
    else if (url.includes('/series/') || url.includes('/eventos')) body = [];
    else if (url.includes('/resumo')) body = {};
    else body = { items: [], total: 0 };
    return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(body) });
  });
}

test.use({ viewport: { width: 1920, height: 1080 } });

test('consulta hóspedes por status e CPF e mantém as ações acessíveis no celular', async ({ page }, testInfo) => {
  await mockAdminApi(page, [
    ...CLIENTES,
    ...Array.from({ length: 18 }, (_, i) => ({ ...CLIENTES[0], id: i + 4, nome: `Hóspede ${i + 4}` })),
  ]);
  await page.routeWebSocket('**/socket/**', () => {});
  await page.goto('/login');
  await page.locator('[formcontrolname="login"]').fill('admin');
  await page.locator('[formcontrolname="senha"]').fill('senha-sintetica');
  await page.locator('button[type="submit"]').click();
  await expect(page).not.toHaveURL(/\/login/);
  await page.goto('/clientes');

  const listagem = page.getByRole('region', { name: 'Listagem de hóspedes' });
  await expect(listagem.getByText('20 de 21 hóspedes')).toBeVisible();
  await listagem.getByRole('button', { name: 'Carregar mais' }).click();
  await expect(listagem.getByText('21 hóspedes', { exact: true })).toBeVisible();
  const ativos = listagem.getByRole('button', { name: 'Ativos', exact: true });
  await ativos.click();
  await expect(ativos).toHaveAttribute('aria-pressed', 'true');
  await expect(listagem.getByText('20 hóspedes', { exact: true })).toBeVisible();

  const busca = listagem.getByRole('combobox', { name: 'Buscar cliente' });
  await busca.fill('987.654.321-00');
  await expect(listagem.getByRole('heading', { name: 'Nenhum hóspede encontrado' })).toBeVisible();
  await listagem.getByRole('button', { name: 'Todos', exact: true }).click();
  await expect(listagem.getByText('1 hóspede', { exact: true })).toBeVisible();
  await expect(listagem.getByText('987.654.321-00')).toBeVisible();

  await page.setViewportSize({ width: 390, height: 800 });
  const cartao = listagem.getByRole('listitem').filter({ hasText: 'Ana Beatriz Costa' });
  await expect(cartao.getByRole('button', { name: 'Editar' })).toBeVisible();
  await expect(cartao.getByRole('button', { name: 'Documentos e fichas FNRH' })).toBeVisible();
  await cartao.getByRole('button', { name: 'Mais ações' }).click();
  const acao = page.getByRole('menuitem', { name: 'Arquivar ou excluir' });
  await expect(acao).toBeVisible();
  // Aguarde o foco inicial do Material antes de navegar pelo menu com o teclado.
  await expect(page.getByRole('menuitem', { name: 'Anonimizar dados (LGPD)' })).toBeFocused();
  await page.keyboard.press('ArrowDown');
  await expect(acao).toBeFocused();
  await page.keyboard.press('Escape');
  await expect(acao).toBeHidden();
  await expect(cartao.getByRole('button', { name: 'Mais ações' })).toBeFocused();
  await page.screenshot({ path: testInfo.outputPath('listagem-celular.png'), animations: 'disabled' });
});

test('a foto salva no cadastro aparece também na lista de reservas', async ({ page }) => {
  await mockAdminApi(page);
  await mockApisExternas(page);
  await page.routeWebSocket('**/socket/**', () => {});
  let retrato: Buffer | null = null;
  let uploads = 0;
  let downloadsSemFoto = 0;
  const cliente = { ...CLIENTES[0], cpf: '529.982.247-25' };
  await page.route(`${API}/clientes/1`, (route) =>
    route.fulfill({ json: { ...cliente, tem_foto: !!retrato } }),
  );
  await page.route(`${API}/clientes/1/foto`, (route) => {
    if (route.request().method() === 'PUT') {
      if (++uploads === 1) return route.fulfill({ status: 500, json: {} });
      retrato = route.request().postDataBuffer();
      return route.fulfill({ status: 201 });
    }
    if (!retrato) return route.fulfill({ status: 404 });
    expect(route.request().headers().authorization).toBe('Bearer e2e-access');
    return route.fulfill({ contentType: 'image/jpeg', body: retrato });
  });
  await page.route(`${API}/clientes/2/foto`, (route) => {
    downloadsSemFoto++;
    return route.fulfill({ status: 404 });
  });
  await page.route(`${API}/reservas/painel-recepcao*`, (route) =>
    route.fulfill({ json: { chegadas: [], na_casa: [], mapa: [] } }),
  );
  await page.route(/\/api\/v1\/reservas(?:\?|$)/, (route) => {
    const reserva = { id: 42, idacomodacao: 1, acomodacao_numero: 1, acomodacao_nome: 'Suíte', acomodacao_cor: '#16516b',
      idcliente: 1, cliente_nome: cliente.nome, cliente_tem_foto: !!retrato, quantidade_hospedes: 1,
      entradaprevista: '2026-12-03', saidaprevista: '2026-12-07', status: 'p', valordiaria: '200', valor_estadia: '800' };
    return route.fulfill({ json: { items: [reserva, { ...reserva, id: 43, idcliente: 2, cliente_nome: CLIENTES[1].nome, cliente_tem_foto: false }], total: 2 } });
  });

  await page.goto('/login');
  await page.locator('[formcontrolname="login"]').fill('admin');
  await page.locator('[formcontrolname="senha"]').fill('senha-sintetica');
  await page.locator('button[type="submit"]').click();
  await expect(page).not.toHaveURL(/\/login/);
  await page.goto('/clientes');
  const linha = page.locator('.ag-row').filter({ hasText: cliente.nome });
  await linha.getByRole('button', { name: 'Editar', exact: true }).click();
  const painel = page.getByRole('dialog', { name: 'Editar cliente' });
  const base64 = await page.evaluate(() => {
    const canvas = document.createElement('canvas');
    canvas.width = canvas.height = 32;
    const ctx = canvas.getContext('2d')!;
    ctx.fillStyle = '#096578';
    ctx.fillRect(0, 0, 32, 32);
    return canvas.toDataURL('image/png').split(',')[1];
  });
  await painel.locator('input[type="file"]').setInputFiles({
    name: 'retrato.png', mimeType: 'image/png', buffer: Buffer.from(base64, 'base64'),
  });
  await expect(painel.getByAltText('Foto do cliente')).toBeVisible();
  const salvar = painel.getByRole('button', { name: 'Salvar alterações' });
  await salvar.click();
  await expect(page.getByText('Não foi possível salvar a foto. Tente salvar novamente.')).toBeVisible();
  await expect(painel.getByAltText('Foto do cliente')).toBeVisible();
  await salvar.click();
  await expect(painel).toBeHidden();
  const foto = linha.locator('.dg-avatar img');
  await expect.poll(() => foto.evaluate((img: HTMLImageElement) => img.naturalWidth)).toBeGreaterThan(0);

  await page.goto('/reservas');
  const hospede = page.locator('.ag-row').filter({ hasText: cliente.nome });
  await expect(hospede.locator('.dg-avatar img')).toBeVisible();
  await expect.poll(() => hospede.locator('.dg-avatar img').evaluate((img: HTMLImageElement) => img.naturalWidth)).toBeGreaterThan(0);
  await expect(page.locator('.ag-row').filter({ hasText: CLIENTES[1].nome }).locator('.dg-iniciais')).toBeVisible();

  await page.goto('/recepcao');
  await page.getByRole('tab', { name: 'Reservas' }).click();
  const fotoRecepcao = page.locator('.ag-row').filter({ hasText: cliente.nome }).locator('.dg-avatar img');
  await expect.poll(() => fotoRecepcao.evaluate((img: HTMLImageElement) => img.naturalWidth)).toBeGreaterThan(0);
  expect(downloadsSemFoto).toBe(0);
});

test('clientes — cadastra pelo bottom sheet em desktop e celular', async ({ page }, testInfo) => {
  await mockAdminApi(page);
  await mockApisExternas(page);
  await page.routeWebSocket('**/socket/**', () => {});
  await page.route(`${API}/clientes`, (route) => {
    if (route.request().method() !== 'POST') return route.fallback();
    return route.fulfill({ status: 201, json: { ...CLIENTES[0], ...route.request().postDataJSON(), id: 4 } });
  });

  await page.goto('/login');
  await page.locator('input[formcontrolname="login"]').fill('admin');
  await page.locator('input[formcontrolname="senha"]').fill('senha-sintetica');
  await page.locator('button[type="submit"]').click();
  await expect(page).not.toHaveURL(/\/login/, { timeout: 15_000 });

  await page.goto('/clientes');
  await expect(page.getByRole('heading', { name: 'Cadastro de hóspedes' })).toBeVisible();
  await expect(page.locator('.ag-row')).toHaveCount(3);
  await expect(page.locator('.dg-st')).toHaveCount(3);
  await expect(page.locator('.dg-acao').first()).toBeVisible();
  await expect(page.locator('.dg-tag')).toContainText('Via site');
  await page.screenshot({ path: testInfo.outputPath('clientes.png') });

  const abrir = page.getByRole('button', { name: 'Cadastrar cliente', exact: true });
  await abrir.click();
  const painel = page.getByRole('dialog', { name: 'Novo cliente' });
  const nome = painel.getByLabel('Nome completo');
  const cadastrar = painel.getByRole('button', { name: 'Cadastrar cliente' });
  await expect(nome).toBeFocused();
  const foto = painel.locator('.avatar-lg');
  await expect(foto).toHaveCSS('height', '168px');
  const tituloFoto = painel.getByRole('heading', { name: 'Foto do hóspede' });
  const acoesFoto = painel.locator('.foto-acoes');
  const fotoDesktop = (await foto.boundingBox())!;
  expect(fotoDesktop.width).toBeGreaterThan(168);
  expect(fotoDesktop.x).toBeCloseTo((await tituloFoto.boundingBox())!.x, 0);
  expect(fotoDesktop.width).toBeCloseTo((await acoesFoto.boundingBox())!.width, 0);
  await expect(cadastrar).toBeInViewport();
  const viewport = page.viewportSize()!;
  const box = (await painel.boundingBox())!;
  expect(Math.abs(box.y + box.height - viewport.height)).toBeLessThan(2);
  expect(Math.abs(box.x + box.width / 2 - viewport.width / 2)).toBeLessThan(2);
  await page.screenshot({ path: testInfo.outputPath('cadastro-desktop.png'), animations: 'disabled' });

  await cadastrar.click();
  await expect(painel.getByText('Informe o nome completo.')).toBeVisible();
  await expect(nome).toBeFocused();

  const abrirCamera = painel.getByRole('button', { name: 'Tirar foto' });
  await abrirCamera.click();
  const camera = page.getByRole('dialog', { name: 'Tirar foto do hóspede' });
  await expect(camera).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(camera).toBeHidden();
  await expect(abrirCamera).toBeFocused();

  await painel.getByLabel('CEP').fill('88015000');
  await expect(painel.getByLabel('Logradouro')).toHaveValue('Rua Felipe Schmidt');
  await expect(painel.getByLabel('Bairro')).toHaveValue('Centro');
  await expect(painel.getByLabel('Cidade')).toHaveValue('Florianópolis');
  await expect(painel.getByLabel('Estado')).toHaveValue('SC');

  const pais = painel.getByRole('button', { name: 'País Brasil' });
  await pais.click();
  const busca = painel.getByRole('searchbox', { name: 'Buscar país' });
  await busca.fill('arg');
  await busca.press('Escape');
  await expect(busca).toBeHidden();
  await expect(pais).toBeFocused();
  await pais.click();
  await busca.fill('arg');
  await painel.getByRole('option', { name: 'Argentina' }).click();
  await expect(painel.getByRole('button', { name: 'País Argentina' })).toBeFocused();
  await expect(painel.locator('.ddi')).toHaveText('+54');

  const nacionalidade = painel.getByRole('combobox', { name: 'Nacionalidade' });
  await nacionalidade.fill('port');
  await painel.getByRole('option', { name: 'Portuguesa' }).click();
  await expect(nacionalidade).toHaveValue('Portuguesa');
  await expect(cadastrar).toBeInViewport();

  await nome.fill('Mariana da Silva');
  await painel.getByLabel('CPF').fill('52998224725');
  await painel.getByRole('textbox', { name: 'Data de nascimento' }).fill('14031985');
  const requisicao = page.waitForRequest((req) => req.method() === 'POST' && req.url().endsWith('/clientes'));
  await cadastrar.click();
  expect((await requisicao).postDataJSON()).toMatchObject({
    nome: 'Mariana da Silva',
    data_nascimento: '1985-03-14',
    pais: 'Argentina',
    nacionalidade: 'Portuguesa',
  });
  await expect(painel).toBeHidden();
  await expect(abrir).toBeFocused();

  await page.goto('/clientes');
  await page.setViewportSize({ width: 390, height: 740 });
  await abrir.click();
  await expect(nome).toBeFocused();
  await painel.getByLabel('CEP').scrollIntoViewIfNeeded();
  await expect(cadastrar).toBeInViewport();
  const mobile = (await painel.boundingBox())!;
  expect(Math.abs(mobile.y + mobile.height - 740)).toBeLessThan(2);
  expect(Math.abs(mobile.width - 390)).toBeLessThan(2);
  const fotoMobile = (await foto.boundingBox())!;
  expect(fotoMobile.x).toBeCloseTo((await tituloFoto.boundingBox())!.x, 0);
  expect(fotoMobile.width).toBeCloseTo((await acoesFoto.boundingBox())!.width, 0);
  await nome.scrollIntoViewIfNeeded();
  await page.screenshot({ path: testInfo.outputPath('cadastro-celular.png'), animations: 'disabled' });
  await painel.getByRole('button', { name: 'Cancelar' }).click();
  await expect(painel).toBeHidden();
});

// A exclusão é interceptada: nenhum cliente real é alterado neste teste.
for (const width of [1920, 390]) {
  test(`exige confirmação antes de excluir cliente (viewport ${width})`, async ({ page }) => {
    const cliente = CLIENTES[0];
    const lista = [...CLIENTES];
    let chamadas = 0;
    let mudancasStatus = 0;
    await mockAdminApi(page, lista);
    await page.route(`${API}/clientes/${cliente.id}/status`, (route) => {
      if (route.request().method() !== 'PATCH') return route.fallback();
      mudancasStatus++;
      lista[0] = { ...lista[0], ativo: route.request().postDataJSON().ativo };
      return route.fulfill({ json: lista[0] });
    });
    await page.routeWebSocket('**/socket/**', () => {});
    await page.route(`${API}/clientes/${cliente.id}`, (route) => {
      if (route.request().method() !== 'DELETE') return route.fallback();
      chamadas++;
      if (chamadas === 1) {
        return route.fulfill({
          status: 409,
          json: { erro: { mensagem: 'Não é possível excluir: há reservas vinculadas.' } },
        });
      }
      lista.splice(0, 1);
      return route.fulfill({ status: 204 });
    });
    await page.setViewportSize({ width, height: 850 });
    await page.goto('/login');
    await page.locator('[formcontrolname="login"]').fill('admin');
    await page.locator('[formcontrolname="senha"]').fill('senha-sintetica');
    await page.locator('button[type="submit"]').click();
    await expect(page).not.toHaveURL(/\/login/);
    await page.goto('/clientes');

    const linha = (width === 390 ? page.getByRole('listitem') : page.locator('.ag-row'))
      .filter({ hasText: cliente.nome });
    const menu = linha.getByRole('button', { name: 'Mais ações' });
    const modal = page.getByRole('dialog', { name: 'Arquivar ou excluir cliente' });
    const confirmar = modal.getByRole('button', { name: 'Excluir cliente', exact: true });
    const cancelar = modal.getByRole('button', { name: 'Cancelar' });
    const abrirModal = async () => {
      await menu.click();
      await page.getByRole('menuitem', { name: 'Arquivar ou excluir', exact: true }).click();
      await expect(modal).toBeVisible();
      await expect(cancelar).toBeFocused();
      await expect(modal).toContainText(cliente.nome);
      const caixa = (await modal.boundingBox())!;
      expect(Math.abs(caixa.y + caixa.height - 850)).toBeLessThan(2);
    };

    await abrirModal();
    expect(chamadas).toBe(0);
    await cancelar.click();
    await expect(modal).toBeHidden();
    await expect(menu).toBeFocused();
    expect(chamadas).toBe(0);

    await abrirModal();
    await page.keyboard.press('Escape');
    await expect(modal).toBeHidden();
    await expect(menu).toBeFocused();
    expect(chamadas).toBe(0);

    await abrirModal();
    await confirmar.click();
    await expect(modal.getByRole('alert')).toContainText('tem registros vinculados');
    await expect(confirmar).toBeDisabled();
    expect(chamadas).toBe(1);
    await modal.getByRole('button', { name: 'Arquivar', exact: true }).click();
    await expect(modal).toBeHidden();
    await expect(linha.getByText('Arquivado', { exact: true })).toBeVisible();
    expect(mudancasStatus).toBe(1);
    expect(chamadas).toBe(1);

    await abrirModal();
    await modal.getByRole('button', { name: 'Reativar', exact: true }).click();
    await expect(modal).toBeHidden();
    await expect(linha.getByText('Ativo', { exact: true })).toBeVisible();
    expect(mudancasStatus).toBe(2);

    // Simula uma tentativa posterior em que o servidor já não tem vínculos.
    await abrirModal();
    await confirmar.click();
    await expect(page.getByText('Cliente excluído.')).toBeVisible();
    await expect(linha).toHaveCount(0);
    expect(chamadas).toBe(2);
  });
}

test('clientes - cadastra e abre reserva com o hóspede preenchido', async ({ page }, testInfo) => {
  await page.setViewportSize({ width: 390, height: 820 });
  await mockAdminApi(page);
  await mockApisExternas(page);
  await page.routeWebSocket('**/socket/**', () => {});
  let cadastros = 0;
  const reservas: unknown[] = [];
  await page.route(API + '/clientes', (route) => {
    if (route.request().method() !== 'POST') return route.fallback();
    cadastros++;
    if (cadastros === 1) return route.fulfill({ status: 409, json: { message: 'CPF já cadastrado' } });
    return route.fulfill({ status: 201, json: { ...CLIENTES[0], ...route.request().postDataJSON(), id: 57 } });
  });
  await page.route(API + '/reservas/disponibilidade?**', (route) => route.fulfill({
    json: { disponivel: true, quantidade: 1, diarias: 2,
      acomodacoes: [{ id: 31, nome: 'Suíte de teste', numero: 31, capacidade: 2, valor: 180 }] },
  }));
  await page.route(API + '/reservas', (route) => {
    if (route.request().method() !== 'POST') return route.fallback();
    reservas.push(route.request().postDataJSON());
    return route.fulfill({ status: 201, json: { id: 60 } });
  });
  await page.goto('/login');
  await page.locator('[formcontrolname="login"]').fill('admin');
  await page.locator('[formcontrolname="senha"]').fill('senha-sintetica');
  await page.locator('button[type="submit"]').click();
  await expect(page).not.toHaveURL(/\/login/);
  await page.goto('/clientes');
  await page.getByRole('button', { name: 'Cadastrar cliente', exact: true }).click();
  const cadastro = page.getByRole('dialog', { name: 'Novo cliente', exact: true });
  const reservar = cadastro.getByRole('button', { name: 'Cadastrar e reservar', exact: true });
  const reserva = page.getByRole('dialog', { name: 'Nova reserva', exact: true });
  await expect(reservar).toBeInViewport();
  await reservar.click();
  await expect(cadastro.getByText('Informe o nome completo.')).toBeVisible();
  expect(cadastros).toBe(0);
  await cadastro.getByLabel('Nome completo').fill('Hóspede recém-cadastrado');
  await cadastro.getByLabel('CPF').fill('52998224725');
  await cadastro.getByRole('textbox', { name: 'Data de nascimento' }).fill('14031985');
  const rejeitado = page.waitForResponse((r) => r.status() === 409 && r.url().endsWith('/clientes'));
  await reservar.click();
  await rejeitado;
  await expect(reservar).toBeEnabled();
  await expect(reserva).toHaveCount(0);
  await expect(cadastro.getByLabel('Nome completo')).toHaveValue('Hóspede recém-cadastrado');
  await reservar.click();
  await expect(cadastro).toHaveCount(0);
  await expect(reserva).toBeVisible();
  await expect(page.getByRole('dialog')).toHaveCount(1);
  await expect(reserva.getByText('Hóspede recém-cadastrado', { exact: true })).toBeVisible();
  await expect(reserva.getByRole('searchbox', { name: 'Buscar cliente por nome ou CPF' })).toHaveCount(0);
  const criar = reserva.getByRole('button', { name: 'Criar reserva', exact: true });
  const verificar = reserva.getByRole('button', { name: 'Verificar disponibilidade', exact: true });
  await expect(reserva.getByText('Hóspede cadastrado', { exact: true })).toBeVisible();
  await expect(reserva.getByRole('heading', { name: '1. Datas e hóspedes' })).toBeVisible();
  const extras = reserva.locator('summary').filter({ hasText: 'Detalhes opcionais' });
  const valor = reserva.getByRole('spinbutton', { name: 'Valor da diária' });
  await expect(valor).toBeHidden();
  await expect(verificar).toBeInViewport();
  await expect(verificar).toBeDisabled();
  await expect(criar).toHaveCount(0);
  expect(reservas).toHaveLength(0);
  await reserva.getByRole('textbox', { name: 'Data de entrada da reserva' }).fill('20/12/2026');
  await reserva.getByRole('textbox', { name: 'Data de saída da reserva' }).fill('22/12/2026');
  const consulta = page.waitForRequest((req) => req.url().includes('/reservas/disponibilidade?'));
  await verificar.click();
  expect(new URL((await consulta).url()).searchParams.get('hospedes')).toBe('1');
  await expect(reserva.getByRole('radio', { name: /Suíte de teste/ })).toHaveAttribute('aria-checked', 'true');
  const resumo = reserva.locator('.nr-quick-resumo');
  await expect(resumo).toContainText('Suíte de teste · 2 diárias');
  await expect(resumo).toContainText(/360[,.]00/);
  await expect(criar).toBeInViewport();
  await expect(verificar).toHaveCount(0);
  await reserva.screenshot({ path: testInfo.outputPath('reserva-apos-cadastro.png'), animations: 'disabled' });

  await reserva.getByRole('textbox', { name: 'Data de saída da reserva' }).fill('19/12/2026');
  await expect(reserva.getByText('A saída precisa ser depois da entrada.')).toBeVisible();
  await expect(verificar).toBeDisabled();
  await expect(criar).toHaveCount(0);
  await reserva.getByRole('textbox', { name: 'Data de saída da reserva' }).fill('22/12/2026');
  await verificar.click();
  await expect(criar).toBeEnabled();
  await extras.click();
  await valor.fill('200');
  await expect(resumo).toContainText(/400[,.]00/);
  await criar.click();
  await expect(reserva).toHaveCount(0);
  await expect(page).toHaveURL(/\/clientes$/);
  expect(cadastros).toBe(2);
  expect(reservas).toEqual([expect.objectContaining({ idcliente: 57, idacomodacao: 31, valordiaria: 200 })]);
});



test('Clientes lê RG antigo e CIN automaticamente, sem enviar a imagem ou salvar antes da revisão', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 820 });
  await mockAdminApi(page);
  await mockApisExternas(page);
  await page.routeWebSocket('**/socket/**', () => {});
  const gravados: unknown[] = [];
  const documentos: unknown[] = [];
  const binarios: string[] = [];
  await page.route(`${API}/clientes/70/documentos`, (route) => {
    expect(route.request().method()).toBe('POST');
    documentos.push(route.request().postDataJSON());
    expect(gravados.length).toBe(1);
    return route.fulfill({ status: 201, json: { ...route.request().postDataJSON(), id: 80, idcliente: 70, tem_scan: false } });
  });
  await page.route(`${API}/clientes`, (route) => {
    if (route.request().method() !== 'POST') return route.fallback();
    const novo = route.request().postDataJSON();
    gravados.push(novo);
    return route.fulfill({ status: 201, json: { ...CLIENTES[0], ...novo, id: 69 + gravados.length } });
  });
  page.on('request', (req) => {
    if (/\/(?:foto|scan)$/.test(new URL(req.url()).pathname) && req.method() !== 'GET') binarios.push(req.url());
  });

  await page.addInitScript(() => {
    let usos = 0;
    navigator.mediaDevices.getUserMedia = async () => {
      const canvas = document.createElement('canvas');
      canvas.width = 1280;
      canvas.height = 720;
      const ctx = canvas.getContext('2d')!;
      ctx.fillStyle = '#fff';
      ctx.fillRect(0, 0, canvas.width, canvas.height);
      ctx.fillStyle = '#000';
      ctx.font = '42px Arial';
      const linhas = usos++ === 0 ? [
        'CARTEIRA DE IDENTIDADE',
        'NOME: MARIA TESTE DA SILVA',
        'CPF: 529.982.247-25',
        'REGISTRO GERAL: 12.345.678-9',
        'DATA DE NASCIMENTO: 14/03/1985',
        'NATURALIDADE: NITERÓI/RJ',
      ] : [
        'CARTEIRA DE IDENTIDADE NACIONAL',
        'NOME / NAME: ANA CLIENTE DE TESTE',
        'REGISTRO GERAL - CPF / PERSONAL NUMBER: 111.444.777-35',
        'DATA DE NASCIMENTO / DATE OF BIRTH: 20/04/1990',
        'NATURALIDADE / PLACE OF BIRTH: RECIFE/PE',
      ];
      const enquadrar = () => linhas.forEach((linha, i) => {
        ctx.font = linha.length > 43 ? '34px Arial' : '42px Arial';
        ctx.fillText(linha, 115, 140 + i * 75, 1030);
      });
      window.addEventListener('e2e-centralizar-rg', enquadrar);
      const stream = canvas.captureStream(10);
      const [track] = stream.getVideoTracks();
      delete document.documentElement.dataset['cameraIdentidadeEncerrada'];
      const timer = setInterval(() => {
        if (track.readyState === 'ended') {
          clearInterval(timer);
          window.removeEventListener('e2e-centralizar-rg', enquadrar);
          document.documentElement.dataset['cameraIdentidadeEncerrada'] = 'sim';
        }
        else ctx.fillRect(0, 0, 1, 1);
      }, 100);
      return stream;
    };
  });

  await page.goto('/login');
  await page.locator('input[formcontrolname="login"]').fill('admin');
  await page.locator('input[formcontrolname="senha"]').fill('senha-sintetica');
  await page.locator('button[type="submit"]').click();
  await expect(page).not.toHaveURL(/\/login/);
  await page.goto('/clientes');
  const painel = page.getByRole('dialog', { name: 'Novo cliente', exact: true });
  async function ler() {
    await page.getByRole('button', { name: 'Cadastrar cliente', exact: true }).click();
    await painel.getByRole('button', { name: 'Ler RG ou CIN' }).click();
    const camera = page.getByRole('dialog', { name: 'Ler RG ou CIN', exact: true });
    await expect.poll(() => camera.locator('video').evaluate((video: HTMLVideoElement) => video.videoWidth)).toBeGreaterThan(0);
    await expect(camera.getByText('Centralize o lado com os dados', { exact: false })).toBeVisible();
    await expect(camera.getByRole('status')).toContainText('Procurando os dados');
    await expect(camera.getByRole('button', { name: 'Capturar manualmente' })).toBeVisible();
    await page.evaluate(() => dispatchEvent(new Event('e2e-centralizar-rg')));
    await expect(camera).toHaveCount(0, { timeout: 15_000 });
    await expect(page.locator('html')).toHaveAttribute('data-camera-identidade-encerrada', 'sim');
    await expect(painel.getByText('Confira os dados preenchidos', { exact: false })).toBeVisible({ timeout: 25_000 });
  }

  await ler();
  await expect(painel.getByLabel('Nome completo')).toHaveValue('MARIA TESTE DA SILVA');
  await expect(painel.getByLabel('CPF', { exact: false })).toHaveValue('529.982.247-25');
  await expect(painel.getByLabel('Naturalidade')).toHaveValue('NITERÓI/RJ');
  await expect(painel.getByLabel('RG a vincular ao cadastro')).toHaveValue('12.345.678-9');
  await expect(painel.getByLabel('E-mail')).toHaveValue('');
  expect(gravados).toHaveLength(0);
  expect(documentos).toHaveLength(0);
  await painel.getByRole('button', { name: 'Cadastrar cliente', exact: true }).click();
  await expect(painel).toBeHidden();
  expect(gravados[0]).toMatchObject({ nome: 'MARIA TESTE DA SILVA', data_nascimento: '1985-03-14', naturalidade: 'NITERÓI/RJ' });
  expect(documentos).toEqual([{ tipo: 'rg', numero: '12.345.678-9' }]);

  await ler();
  await expect(painel.getByLabel('Nome completo')).toHaveValue('ANA CLIENTE DE TESTE');
  await expect(painel.getByLabel('CPF', { exact: false })).toHaveValue('111.444.777-35');
  await expect(painel.getByLabel('RG a vincular ao cadastro')).toHaveCount(0);
  await painel.getByRole('button', { name: 'Cadastrar cliente', exact: true }).click();
  await expect(painel).toBeHidden();
  expect(gravados[1]).toMatchObject({ cpf: '111.444.777-35', data_nascimento: '1990-04-20', naturalidade: 'RECIFE/PE' });
  expect(documentos).toHaveLength(1);
  // O operador também pode desistir da câmera sem alterar nem gravar a ficha.
  await page.getByRole('button', { name: 'Cadastrar cliente', exact: true }).click();
  await painel.getByRole('button', { name: 'Ler RG ou CIN' }).click();
  const camera = page.getByRole('dialog', { name: 'Ler RG ou CIN', exact: true });
  await expect(camera.getByRole('status')).toContainText('Procurando os dados');
  await camera.getByRole('button', { name: 'Preencher manualmente' }).click();
  await expect(camera).toHaveCount(0);
  await expect(page.locator('html')).toHaveAttribute('data-camera-identidade-encerrada', 'sim');
  await expect(painel.getByLabel('CPF')).toHaveValue('');
  expect(gravados).toHaveLength(2);
  expect(binarios).toEqual([]);
});

test('QA3: editar cliente preserva nascimento desde a abertura', async ({ page }) => {
  await mockAdminApi(page);
  await page.addInitScript(() => {
    localStorage.setItem('clarituz.access', 'qa-test-token');
    localStorage.setItem('clarituz.user', JSON.stringify({ id: 1, nome: 'QA', nivel: 1 }));
  });
  await page.goto('/clientes');
  await page.locator('.ag-row').filter({ hasText: CLIENTES[0].nome }).getByRole('button', { name: 'Editar', exact: true }).click();
  const painel = page.getByRole('dialog', { name: 'Editar cliente' });
  const data = painel.locator('app-date[formcontrolname="data_nascimento"] input');
  await expect(data).toHaveValue('14/03/1985');
  await data.fill('15/03/1985');
  await data.blur();
  await expect(data).toHaveValue('15/03/1985');
});
