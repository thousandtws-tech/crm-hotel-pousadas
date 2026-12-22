import { expect, test, type Page } from '@playwright/test';

const hoje = new Intl.DateTimeFormat('sv-SE', { timeZone: 'America/Sao_Paulo' }).format(new Date());
const data = (dias: number) => new Date(Date.parse(hoje) + dias * 864e5).toISOString().slice(0, 10);
const hospede = {
  id: 90, idacomodacao: 22, idcliente: 90, cliente_nome: 'Hóspede QA do painel',
  acomodacao_numero: 2, acomodacao_nome: 'Quarto QA', quantidade_hospedes: 2,
  entradaprevista: data(-2), saidaprevista: hoje, status: 'i',
  checkin_em: data(-2) + 'T15:00:00-03:00', valordiaria: '350',
  consumo: { status: 'aberto', valor_estadia: '700', valor_itens: '10',
    valor_adicional: '0', total_desconto: '0', valor_final: null },
};

async function preparar(page: Page, origem: string): Promise<{ checkout: () => unknown }> {
  let finalizada = false;
  let checkout: unknown;

  await page.addInitScript(() => {
    localStorage.setItem('clarituz.access', 'qa-fake-token');
    localStorage.setItem('clarituz.user', JSON.stringify({ id: 1, nome: 'QA', nivel: 1, ativo: true }));
  });
  await page.routeWebSocket('**/*', socket => socket.close());
  await page.route('**/*', route => {
    const req = route.request();
    const url = new URL(req.url());
    if (url.pathname.startsWith('/api/v1/')) {
      const path = url.pathname.slice('/api/v1'.length);
      if (path === '/reservas/90/check-out' && req.method() === 'POST') {
        checkout = req.postDataJSON();
        finalizada = true;
        return route.fulfill({ json: {} });
      }
      if (req.method() !== 'GET') return route.abort();
      let body: unknown = [];
      if (path === '/reservas') body = { items: [hospede], total: 1 };
      if (path === '/reservas/painel-recepcao') body = {
        chegadas: [], na_casa: finalizada ? [] : [hospede], mapa: [],
      };
      if (path === '/acomodacoes') body = { items: [], total: 0 };
      if (path === '/reservas/90') body = finalizada ? {
        ...hospede, status: 'f', checkout_em: hoje + 'T12:00:00-03:00',
        consumo: { ...hospede.consumo, status: 'concluido', valor_final: '710' },
      } : hospede;
      if (path === '/formas-pagamento') body = [{ id: 1, nome: 'Pix', ativo: true }];
      if (path === '/financeiro/contas') body = [{ id: 7, nome: 'Caixa QA', tipo: 'caixa', ativo: true }];
      return route.fulfill({ json: body });
    }
    if (url.origin !== origem || req.method() !== 'GET' || url.pathname.startsWith('/maria/')) {
      return route.abort();
    }
    return route.continue();
  });
  return { checkout: () => checkout };
}

test.use({ serviceWorkers: 'block', timezoneId: 'America/Sao_Paulo' });

test('P7/13: sidebar expandida em largura de desktop com zoom não cobre Fechar detalhe após checkout', async ({ page, baseURL }) => {
  await page.setViewportSize({ width: 1024, height: 720 });
  const fixture = await preparar(page, new URL(baseURL!).origin);
  await page.goto('/recepcao');
  const nav = page.locator('.l-navbar');
  if (!(await nav.evaluate(el => el.classList.contains('expanded')))) {
    await page.locator('.header_toggle').click();
  }
  await expect(nav).toHaveClass(/expanded/);
  await page.getByRole('link', { name: 'Check-out de Hóspede QA do painel' }).click();
  const drawer = page.locator('aside.rd-drawer');
  const checkout = page.getByRole('dialog', { name: 'Realizar Check-out' });
  await expect(checkout).toBeVisible();
  await checkout.locator('select[formcontrolname=idforma_pagamento]').selectOption({ label: 'Pix' });
  await checkout.getByRole('checkbox', { name: /Registrar R\$ 710,00 no caixa/ }).check();
  await checkout.getByLabel('Conta financeira').selectOption({ label: 'Caixa QA' });
  await checkout.getByRole('button', { name: 'Registrar recebimento e fechar' }).click();
  await expect(checkout).toBeHidden();
  await expect.poll(fixture.checkout).toMatchObject({
    recebimento: { idconta_financeira: 7, saldo_confirmado: '710.00' },
  });

  const fechar = drawer.getByRole('button', { name: 'Fechar detalhe' });
  await expect(fechar).toBeVisible();
  const atingivel = () => fechar.evaluate(el => {
    const box = el.getBoundingClientRect();
    return el.contains(document.elementFromPoint(box.left + box.width / 2, box.top + box.height / 2));
  });
  expect(await atingivel(), 'sidebar não intercepta o clique no centro do botão').toBe(true);
  await drawer.evaluate(el => { el.scrollTop = 1200; });
  expect(await atingivel(), 'botão permanece disponível após rolar os dados').toBe(true);
  await fechar.click();
  await expect(page).toHaveURL(/\/recepcao$/);
  await expect(drawer).toBeHidden();
});

test('P7/13: tela estreita contém Tab; Escape do checkout volta ao detalhe e depois devolve o foco', async ({ page, baseURL }) => {
  await page.setViewportSize({ width: 390, height: 760 });
  const fixture = await preparar(page, new URL(baseURL!).origin);
  await page.goto('/recepcao');
  const abrir = page.getByRole('link', { name: /Hóspede QA do painel/ })
    .filter({ hasNotText: 'Check-out' }).first();
  await expect(abrir).toBeVisible();
  await expect(page.locator('app-fullscreen-loader .fsl-box')).toBeHidden();
  await abrir.press('Enter');
  await expect(page).toHaveURL(/\/recepcao\/reserva\/90(?:\?|$)/);
  const drawer = page.locator('aside.rd-drawer');
  const fechar = drawer.getByRole('button', { name: 'Fechar detalhe' });
  await expect(fechar).toBeFocused();
  await page.keyboard.press('Shift+Tab');
  expect(await drawer.evaluate(el => el.contains(document.activeElement))).toBe(true);

  const abrirCheckout = drawer.getByRole('button', { name: 'Realizar Check-out' });
  await abrirCheckout.click();
  const checkout = page.getByRole('dialog', { name: 'Realizar Check-out' });
  await expect(checkout.getByRole('button', { name: 'Fechar', exact: true })).toBeFocused();
  await page.keyboard.press('Escape');
  await expect(checkout).toBeHidden();
  await expect(drawer).toBeVisible();
  await expect(abrirCheckout).toBeFocused();

  await page.keyboard.press('Escape');
  await expect(drawer).toBeHidden();
  await expect(abrir).toBeFocused();
  expect(fixture.checkout()).toBeUndefined();
});

test('P7/13: Escape fecha o detalhe na central de Reservas sem navegar para Recepção', async ({ page, baseURL }) => {
  await page.setViewportSize({ width: 1024, height: 720 });
  await preparar(page, new URL(baseURL!).origin);
  await page.goto('/reservas');
  await page.getByText(hospede.cliente_nome, { exact: true }).click();
  const drawer = page.locator('aside.rd-drawer');
  await expect(drawer.getByRole('button', { name: 'Fechar detalhe' })).toBeFocused();
  await page.keyboard.press('Escape');
  await expect(drawer).toBeHidden();
  await expect(page).toHaveURL(/\/reservas$/);
  await expect(page.getByRole('heading', { name: 'Reservas', exact: true })).toBeVisible();
});
