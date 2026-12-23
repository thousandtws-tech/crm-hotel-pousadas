import { expect, test } from '@playwright/test';
import { readFile } from 'node:fs/promises';

const API = '**/api/v1';
const PNG = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==',
  'base64',
);

test('restaura cores e estilo, permite descartar e publica os padrões', async ({ page }) => {
  let marca: Record<string, unknown> = {
    version: 7, nome: 'Pousada Aurora', logo_versao: 5,
    primaria: '#542e29', secundaria: '#8b4736', destaque: '#edb68f',
    aparencia: {
      preenchimento_icones: 1, peso_icones: 550, grau_icones: -25, tamanho_optico_icones: 40,
      cor_icones: '#663399', grafico_primaria: '#8744aa', borda_cartoes: '#994455',
    },
  };
  await page.addInitScript(() => {
    localStorage.setItem('clarituz.access', 'e2e-access');
    localStorage.setItem('clarituz.user', JSON.stringify({ id: 1, nome: 'Admin E2E', nivel: 1 }));
  });
  await page.routeWebSocket('**/socket/**', () => {});
  await page.route(`${API}/**`, (rota) => rota.fulfill({ json: [] }));
  await page.route(`${API}/verificacao/minha`, (rota) => rota.fulfill({ json: { bloqueado: false } }));
  await page.route(`${API}/publico/identidade`, (rota) => rota.fulfill({ json: marca }));
  await page.route(`${API}/publico/identidade/logo?*`, (rota) =>
    rota.fulfill({ contentType: 'image/png', body: PNG }));
  await page.route(`${API}/estabelecimento/identidade`, async (rota) => {
    const dados = rota.request().postDataJSON();
    expect(dados).toMatchObject({
      version: 7, nome: 'Pousada Aurora', primaria: null, secundaria: null, destaque: null,
      restaurar_logo: false,
      aparencia: {
        preenchimento_icones: 0, peso_icones: 400, grau_icones: 0, tamanho_optico_icones: 24,
        cor_icones: null, cor_icones_menu: null, grafico_primaria: null, grafico_secundaria: null,
        grafico_terciaria: null, fundo_cartoes: null, borda_cartoes: null,
      },
    });
    marca = { ...marca, ...dados, version: 8 };
    await rota.fulfill({ json: marca });
  });

  await page.goto('/estabelecimento');
  const modulo = page.getByRole('region', { name: 'Identidade visual' });
  const restaurar = modulo.getByRole('button', { name: 'Restaurar cores e estilo' });
  const primaria = modulo.getByLabel('Principal', { exact: true });
  await modulo.getByText('Ícones', { exact: true }).click();
  await modulo.getByText('Gráficos', { exact: true }).click();
  await modulo.getByText('Cartões', { exact: true }).click();
  await expect(primaria).toHaveValue('#542e29');

  await restaurar.click();
  await expect(primaria).toHaveValue('#054054');
  await expect(modulo.getByRole('slider', { name: 'Peso' })).toHaveValue('400');
  await expect(modulo.getByLabel('Primeira série', { exact: true })).toHaveValue('');
  await expect(modulo.getByLabel('Cor da borda', { exact: true })).toHaveValue('');
  await expect(modulo.getByLabel('Nome de exibição')).toHaveValue('Pousada Aurora');
  await expect(modulo.locator('.prev-logo img')).toHaveAttribute('src', /logo\?v=5/);
  await expect(page.locator('html')).toHaveCSS('--identidade-primaria', '#542e29');
  await modulo.getByRole('button', { name: 'Usar logo oficial' }).click();
  await expect(modulo.locator('.prev-logo img')).toHaveAttribute('src', 'logo.svg');

  await modulo.getByRole('button', { name: 'Descartar alterações' }).click();
  await expect(primaria).toHaveValue('#542e29');
  await expect(modulo.getByLabel('Primeira série', { exact: true })).toHaveValue('#8744aa');
  await expect(modulo.locator('.prev-logo img')).toHaveAttribute('src', /logo\?v=5/);
  await restaurar.click();
  await modulo.getByRole('button', { name: 'Publicar identidade' }).click();
  await expect(page.locator('app-shell .header')).toHaveCSS('background-color', 'rgb(5, 64, 84)');
  await page.reload();
  await expect(primaria).toHaveValue('#054054');
  await expect(modulo.getByLabel('Nome de exibição')).toHaveValue('Pousada Aurora');
  await expect(modulo.locator('.prev-logo img')).toHaveAttribute('src', /logo\?v=5/);
});

test('publica nome, cores e logo no painel e no site depois de revisar a prévia', async ({ page }, testInfo) => {
  const nomePousada = 'Pousada Aurora · Unidade Praia do Peró';
  const paleta = { primaria: '#542e29', secundaria: '#8b4736', destaque: '#edb68f' };
  const aparencia = {
    cor_icones: '#663399', cor_icones_menu: '#ffdd99', preenchimento_icones: 1,
    peso_icones: 550, grau_icones: -25, tamanho_optico_icones: 40,
    grafico_primaria: '#8744aa', grafico_secundaria: '#b74d2c', grafico_terciaria: '#327063',
    fundo_cartoes: '#ecb8aa', borda_cartoes: '#994455',
  };
  let identidade = {
    nome: null as string | null,
    primaria: null as string | null,
    secundaria: null as string | null,
    destaque: null as string | null,
    version: 1,
    logo_versao: null as number | null,
    icone_versao: null as number | null,
    aparencia: null as typeof aparencia | null,
  };
  await page.routeWebSocket('**/socket/**', () => {});
  await page.route(`${API}/**`, (rota) => rota.fulfill({ json: { items: [], total: 0 } }));
  await page.route(`${API}/verificacao/minha`, (rota) => rota.fulfill({ json: { bloqueado: false } }));
  await page.route(`${API}/auth/login`, (rota) => rota.fulfill({ json: {
    access_token: 'e2e-access', refresh_token: 'e2e-refresh', token_type: 'Bearer', expira_em: 3600,
    funcionario: { id: 1, nome: 'Admin E2E', login: 'admin', nivel: 1, financeiro: true, ativo: true },
  } }));
  await page.route(`${API}/estabelecimento`, (rota) => rota.fulfill({ json: { id: 47 } }));
  await page.route(`${API}/impressoras`, (rota) => rota.fulfill({ json: [] }));
  await page.route(`${API}/impressoras/descobertas*`, (rota) => rota.fulfill({ json: [] }));
  await page.route(`${API}/publico/identidade`, (rota) => rota.fulfill({ json: identidade }));
  await page.route(`${API}/publico/identidade/logo?*`, (rota) => rota.fulfill({ contentType: 'image/png', body: PNG }));
  await page.route(`${API}/publico/identidade/icone?*`, (rota) => rota.fulfill({ contentType: 'image/png', body: PNG }));
  await page.route(`${API}/estabelecimento/identidade`, async (rota) => {
    expect(rota.request().method()).toBe('PUT');
    expect(rota.request().headers().authorization).toBe('Bearer e2e-access');
    const dados = rota.request().postDataJSON();
    expect(dados).toMatchObject({
      nome: nomePousada, ...paleta,
      aparencia,
      version: 1, logo: { mime: 'image/png', conteudo: PNG.toString('base64') },
      icone: { mime: 'image/png', conteudo: PNG.toString('base64') },
    });
    identidade = {
      nome: dados.nome, primaria: dados.primaria, secundaria: dados.secundaria, destaque: dados.destaque,
      version: 2, logo_versao: 5, icone_versao: 2, aparencia: dados.aparencia,
    };
    await rota.fulfill({ json: identidade });
  });

  await page.goto('/login');
  await page.locator('[formcontrolname="login"]').fill('admin');
  await page.locator('[formcontrolname="senha"]').fill('senha-sintetica');
  await page.locator('button[type="submit"]').click();
  await expect(page).not.toHaveURL(/\/login/);
  await page.goto('/estabelecimento');
  const modulo = page.getByRole('region', { name: 'Identidade visual' });
  const menu = page.getByRole('link', { name: 'Início', exact: true });
  await expect(menu).toContainText('Espírito do Mar');
  await modulo.getByLabel('Nome de exibição').fill(nomePousada);
  await modulo.getByRole('button', { name: 'Terracota' }).click();
  await expect(modulo.getByLabel('Principal', { exact: true })).toHaveValue(paleta.primaria);
  const publicar = modulo.getByRole('button', { name: 'Publicar identidade' });
  await modulo.getByLabel('Principal', { exact: true }).fill('#dddddd');
  await expect(publicar).toBeDisabled();
  await modulo.getByRole('button', { name: 'Terracota' }).click();
  await modulo.locator('#logo-identidade').setInputFiles({ name: 'aurora.png', mimeType: 'image/png', buffer: PNG });
  await modulo.locator('#icone-identidade').setInputFiles({ name: 'marca-quadrada.png', mimeType: 'image/png', buffer: PNG });
  await expect(modulo.getByText('aurora.png')).toBeVisible();
  await expect(modulo.locator('.prev-compacto img')).toHaveAttribute('src', /^blob:/);
  await expect(modulo.getByText(nomePousada, { exact: true })).toHaveCount(2);
  await modulo.getByText('Ícones', { exact: true }).click();
  await modulo.getByLabel('Ícones do painel', { exact: true }).fill(aparencia.cor_icones);
  await modulo.getByRole('button', { name: 'Restaurar cor automática de Ícones do painel' }).click();
  await expect(modulo.getByLabel('Ícones do painel', { exact: true })).toHaveValue('');
  await modulo.getByLabel('Ícones do painel', { exact: true }).fill(aparencia.cor_icones);
  await modulo.getByLabel('Ícones do menu lateral', { exact: true }).fill(aparencia.cor_icones_menu);
  await modulo.getByLabel('Preenchimento').selectOption({ label: 'Preenchido' });
  await modulo.getByRole('slider', { name: 'Peso' }).fill('550');
  await modulo.getByRole('slider', { name: 'Grau' }).fill('-25');
  await modulo.getByRole('slider', { name: 'Tamanho óptico' }).fill('40');
  await modulo.getByText('Gráficos', { exact: true }).click();
  await modulo.getByLabel('Primeira série', { exact: true }).fill(aparencia.grafico_primaria);
  await modulo.getByLabel('Segunda série', { exact: true }).fill(aparencia.grafico_secundaria);
  await modulo.getByLabel('Terceira série', { exact: true }).fill(aparencia.grafico_terciaria);
  await modulo.getByText('Cartões', { exact: true }).click();
  await modulo.getByLabel('Tom do fundo', { exact: true }).fill(aparencia.fundo_cartoes);
  await modulo.getByLabel('Cor da borda', { exact: true }).fill(aparencia.borda_cartoes);
  await expect(modulo.locator('.prev-cartao')).toHaveCSS('border-top-color', 'rgb(153, 68, 85)');
  await expect(modulo.locator('.prev-grafico span').first()).toHaveCSS('background-color', 'rgb(135, 68, 170)');
  const simbolo = modulo.locator('.prev-menu mat-icon');
  await expect(simbolo).toHaveCSS('font-variation-settings', '"FILL" 1, "GRAD" -25, "opsz" 40, "wght" 550');
  expect(await simbolo.evaluate(async () => {
    const font = '24px "PMS Material Symbols"';
    const fontes = await document.fonts.load(font);
    const canvas = document.createElement('canvas').getContext('2d')!;
    canvas.font = font;
    return fontes.some((fonte) => fonte.status === 'loaded') && canvas.measureText('dashboard').width < 30;
  })).toBe(true);
  await expect(page.locator('html')).toHaveCSS('--icon-fill', '0');
  await expect(menu).toContainText('Espírito do Mar');
  await modulo.screenshot({ path: testInfo.outputPath('identidade-visual.png'), animations: 'disabled' });

  await publicar.click();
  await expect(menu).toHaveAccessibleDescription(nomePousada);
  await expect(menu.locator('img')).toHaveAttribute('src', /\/publico\/identidade\/logo\?v=5/);
  await expect(menu.locator('.nav-logo-img')).toHaveCSS('background-color', 'rgba(0, 0, 0, 0)');
  await expect(menu.locator('.nav-logo-img')).toHaveCSS('height', '44px');
  await expect(menu.locator('.nav_marca')).toHaveClass(/sr-only/);
  await expect(page.locator('body')).toHaveCSS('background-color', 'rgb(255, 255, 255)');
  const alternar = page.getByRole('button', { name: 'Alternar menu' });
  await alternar.click();
  await expect(menu.locator('img')).toHaveAttribute('src', /\/publico\/identidade\/icone\?v=2/);
  await expect(menu.locator('.nav-logo-img')).toHaveCSS('width', '36px');
  await alternar.click();
  await expect(page.locator('html')).toHaveCSS('--identidade-primaria', paleta.primaria);
  await expect(page.locator('app-shell .header')).toHaveCSS('background-color', 'rgb(84, 46, 41)');

  const [corHover, corAtiva] = await page.evaluate(({ primaria, secundaria }) => {
    const fundo = `color-mix(in srgb, ${primaria} 82%, black)`;
    const amostra = document.createElement('span');
    document.body.appendChild(amostra);
    const cores = [62, 30].map((proporcao) => {
      amostra.style.backgroundColor = `color-mix(in srgb, ${fundo} ${proporcao}%, ${secundaria})`;
      return getComputedStyle(amostra).backgroundColor;
    });
    amostra.remove();
    return cores;
  }, paleta);
  const navegacao = page.getByRole('navigation', { name: 'Navegação principal' });
  const home = navegacao.getByRole('link', { name: 'Home', exact: true });
  await expect(home.locator('mat-icon')).toHaveCSS('color', 'rgb(255, 221, 153)');
  await home.hover();
  await expect(home).toHaveCSS('background-color', corHover);
  const ativa = navegacao.getByRole('link', { name: 'Pousada / Hotel' });
  await expect(ativa).toHaveCSS('background-color', corAtiva);
  expect(await ativa.evaluate((link) => getComputedStyle(link, '::before').backgroundColor)).toBe('rgb(237, 182, 143)');
  await ativa.hover();
  await expect(ativa).toHaveCSS('background-color', 'rgb(139, 71, 54)');
  await page.reload();
  await expect(menu).toContainText(nomePousada);
  await expect(modulo.getByLabel('Nome de exibição')).toHaveValue(nomePousada);
  await modulo.getByText('Gráficos', { exact: true }).click();
  await expect(modulo.getByLabel('Primeira série', { exact: true })).toHaveValue(aparencia.grafico_primaria);
  await expect(page.locator('html')).toHaveCSS('--card-custom-tint', aparencia.fundo_cartoes);

  await page.setViewportSize({ width: 390, height: 740 });
  await page.getByRole('button', { name: 'Alternar menu' }).click();
  await expect(menu).toHaveAccessibleDescription(nomePousada);
  await expect(menu.locator('img')).toBeVisible();
  await expect(menu.locator('img')).toHaveAttribute('src', /\/publico\/identidade\/logo\?v=5/);
  await expect(menu.locator('img')).toHaveCSS('object-fit', 'contain');

  await page.setViewportSize({ width: 1280, height: 900 });
  const hospedes = Array.from({ length: 75 }, (_, i) => ({
    id: i + 1, nome: `Hóspede de teste ${i + 1}`, ativo: true,
    cpf: String(i + 1).padStart(11, '0'),
  }));
  await page.route(`${API}/clientes?**`, (rota) =>
    rota.fulfill({ json: { items: hospedes, total: hospedes.length } }));
  await page.route(`${API}/clientes/1/documentos`, (rota) => rota.fulfill({ json: [] }));
  await page.route(`${API}/clientes/1/fnrh`, (rota) => rota.fulfill({ json: [{
    id: 9, idreserva: 47, emitida_em: '2026-12-04T15:00:00Z', motivo_viagem: 'Lazer',
    dados: {
      hospede: { nome: 'Hóspede de teste 1', nacionalidade: 'Brasileira' },
      reserva: { id: 47, acomodacao: 'Suíte Jardim', acomodacao_numero: 4, quantidade_hospedes: 2,
        entradaprevista: '2026-12-12', saidaprevista: '2026-12-14' },
      acompanhantes: [],
    },
  }] }));
  await page.goto('/clientes');
  await page.getByRole('button', { name: 'Relatório' }).click();
  const baixarRelatorio = page.waitForEvent('download');
  await page.getByRole('menuitem', { name: /PDF/ }).click();
  const relatorio = testInfo.outputPath('relatorio-hospedes.pdf');
  await (await baixarRelatorio).saveAs(relatorio);
  const textoRelatorio = await readFile(relatorio, 'latin1');
  expect(textoRelatorio).toContain('/Subtype /Image');
  expect(textoRelatorio).toContain('Pousada Aurora');
  expect(textoRelatorio).toMatch(/1 de [2-9]/);

  await page.evaluate(() => {
    const appendChild = document.body.appendChild.bind(document.body);
    document.body.appendChild = <T extends Node>(no: T): T => {
      const inserido = appendChild(no);
      if (inserido instanceof HTMLIFrameElement && inserido.contentWindow) {
        inserido.contentWindow.print = () => { inserido.dataset['impressao'] = 'ok'; };
      }
      return inserido;
    };
  });
  await page.getByRole('button', { name: 'Documentos e fichas FNRH' }).first().click();
  await page.getByRole('button', { name: 'Imprimir ficha' }).click();
  const iframe = page.locator('iframe[data-impressao="ok"]');
  await expect(iframe).toHaveCount(1);
  const logoFicha = iframe.contentFrame().locator('.marca-ficha img');
  await expect(logoFicha).toHaveAttribute('src', /\/publico\/identidade\/logo\?v=5/);
  expect(await logoFicha.evaluate((imagem: HTMLImageElement) => imagem.naturalWidth)).toBe(1);
  const fichaHtml = await iframe.evaluate((elemento: HTMLIFrameElement) =>
    elemento.contentDocument!.documentElement.outerHTML);
  const ficha = await page.context().newPage();
  await ficha.route(`${API}/publico/identidade/logo?*`, (rota) =>
    rota.fulfill({ contentType: 'image/png', body: PNG }));
  await ficha.setContent(fichaHtml);
  await expect(ficha.locator('.marca-ficha')).toHaveText(nomePousada);
  await expect.poll(() => ficha.locator('.marca-ficha img').evaluate((imagem: HTMLImageElement) =>
    imagem.naturalWidth)).toBe(1);
  await expect(ficha.locator('fieldset').first()).toHaveCSS('border-top-color', 'rgb(153, 68, 85)');
  await ficha.pdf({ path: testInfo.outputPath('fnrh.pdf'), preferCSSPageSize: true, printBackground: true });
  await ficha.close();

  await page.goto('http://localhost:4302/');
  const marcaPublica = page.getByRole('link', { name: `${nomePousada} · Página inicial` });
  await expect(marcaPublica).toBeVisible();
  await expect(marcaPublica.locator('img')).toHaveAttribute('src', '/logo.svg');
  await expect(marcaPublica.locator('img')).toHaveCSS('filter', /brightness\(0\) invert\(1\)/);
  await expect(marcaPublica.locator('img')).toHaveCSS('background-color', 'rgba(0, 0, 0, 0)');
  expect(await marcaPublica.locator('img').evaluate((img) =>
    getComputedStyle(img.parentElement!).backgroundColor,
  )).toBe('rgba(0, 0, 0, 0)');
  await expect(page.locator('html')).toHaveCSS('--identidade-primaria', paleta.primaria);

  await page.addInitScript(() => { window.open = () => null; });
  await page.route(`${API}/publico/voucher/voucher-teste`, (rota) => rota.fulfill({ json: {
    reserva: {
      id: 47, criado_em: '2026-12-04', entrada: '2026-12-12', saida: '2026-12-14',
      noites: 2, hospedes: 2, canal: 'site', status: 'Confirmada', status_pagamento: 'Pago',
    },
    estabelecimento: { nome: 'Nome fiscal da pousada', cnpj: '00.000.000/0001-00', endereco: 'Rua de Exemplo, 42' },
    hospede: { nome: 'Hóspede sintético', acompanhantes: 'Pessoa adicional' },
    acomodacao: { nome: 'Suíte Jardim', quarto: '04', capacidade: 2, quantidade: 1 },
    valores: { diaria_media: 300, estadia: 600, base: 600, total_reserva: 600, total_pago: 600, saldo: 0 },
    condicoes: { checkin: '14:00', checkout: '12:00', cafe: '07:00 às 10:00' },
  } }));
  await page.goto('http://localhost:4302/voucher/voucher-teste');
  await expect(page.locator('html')).toHaveCSS('--identidade-primaria', paleta.primaria);
  await expect(page.locator('body')).toContainText('2 hóspedes');
  await expect(page.locator('body')).not.toContainText('Pessoa adicional');
  const baixarVoucher = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Imprimir voucher' }).click();
  const voucher = testInfo.outputPath('voucher.pdf');
  await (await baixarVoucher).saveAs(voucher);
  const textoVoucher = await readFile(voucher, 'latin1');
  expect(textoVoucher).toContain('/DCTDecode');
  expect(textoVoucher).toContain('0.3294 0.1804 0.1608 rg');
  expect(textoVoucher).toContain('Pousada Aurora');
  expect(textoVoucher).toContain('Reserva #47');
  expect(textoVoucher).toContain('Titular:');
  expect(textoVoucher).not.toContain('Pessoa adicional');
});
