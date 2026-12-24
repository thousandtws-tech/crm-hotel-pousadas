import { expect, test, type Page } from '@playwright/test';

const hoje = new Intl.DateTimeFormat('sv-SE', { timeZone: 'America/Sao_Paulo' }).format(new Date());
const dia = (d: number) => new Date(Date.parse(hoje) + d * 864e5).toISOString().slice(0, 10);
const hospede = {
  id: 90, idacomodacao: 22, idcliente: 90, cliente_nome: 'Hóspede QA de saída',
  acomodacao_numero: 2, acomodacao_nome: 'Quarto QA', quantidade_hospedes: 1,
  entradaprevista: dia(-1), saidaprevista: dia(1), status: 'i',
  checkin_em: dia(-1) + 'T15:00:00-03:00', valordiaria: '350',
  consumo: { status: 'pendente', valor_estadia: '700', valor_itens: '10',
    valor_adicional: '0', total_desconto: '0', valor_final: null },
};
const outro = { ...hospede, id: 91, idacomodacao: 23, cliente_nome: 'Hóspede QA que fica' };

async function preparar(page: Page, origem: string, options: { rejeitar?: boolean; semConsumo?: boolean } = {}) {
  let atualizado = false, requests = 0, leitura = 0, checkout = false, lidosAtras = 0, recusas = 0;
  const pessoa = options.semConsumo ? { ...hospede, consumo: { ...hospede.consumo, valor_itens: '0' } } : hospede;
  const final = { ...pessoa, status: 'f', checkout_em: hoje + 'T12:00:00-03:00',
    consumo: { ...pessoa.consumo, status: 'concluido', valor_final: '710' } };
  await page.addInitScript(() => {
    localStorage.setItem('clarituz.access', 'qa-fake-token');
    localStorage.setItem('clarituz.user', JSON.stringify({ id: 1, nome: 'QA', nivel: 1, ativo: true }));
  });
  await page.routeWebSocket('**/*', ws => ws.close());
  await page.route('**/*', async route => {
    const req = route.request(), url = new URL(req.url());
    if (url.pathname.startsWith('/api/v1/')) {
      const path = url.pathname.slice('/api/v1'.length);
      if (path === '/reservas/90/check-out' && req.method() === 'POST') {
        if (options.rejeitar) { recusas++; return route.fulfill({ status: 409, json: { message: 'Check-out bloqueado no teste' } }); }
        checkout = true;
        return route.fulfill({ json: { reserva: final, consumo: final.consumo } });
      }
      if (req.method() !== 'GET') return route.abort();
      let body: unknown = [];
      if (path === '/reservas/painel-recepcao') {
        requests++;
        if (checkout && !atualizado) lidosAtras++;
        body = { chegadas: [], na_casa: atualizado ? [outro] : [hospede, outro], mapa: [{
          id: 22, nome: 'Quarto QA', numero: 2, andar: 0, bloqueado: false, manut_aberta: 0,
          idreserva_hoje: atualizado ? null : 90, status_hoje: atualizado ? null : 'i', limpeza_pendente: atualizado ? 1 : 0,
        }] };
      }
      if (path === '/reservas/eventos') { leitura++; body = [atualizado ? final : hospede, outro]; }
      if (path === '/acomodacoes') body = { items: [
        { id: 22, numero: 2, nome: 'Quarto QA', ativo: true },
        { id: 23, numero: 3, nome: 'Outro quarto', ativo: true },
      ], total: 2 };
      if (path === '/reservas/90') body = checkout ? final : pessoa;
      if (path === '/formas-pagamento') body = [{ id: 1, nome: 'Pix', ativo: true }];
      return route.fulfill({ json: body });
    }
    if (url.origin !== origem || req.method() !== 'GET' || url.pathname.startsWith('/maria/')) return route.abort();
    return route.continue();
  });
  return { pedidos: () => ({ requests, leitura }), lidosAtras: () => lidosAtras, recusas: () => recusas, sincronizar: () => { atualizado = true; } };
}

test.use({ serviceWorkers: 'block', timezoneId: 'America/Sao_Paulo' });

test('QA6: checkout confirmado atualiza Na casa e mapa mesmo sem websocket ou com leitura antiga', async ({ page, baseURL }) => {
  const f = await preparar(page, new URL(baseURL!).origin);
  await page.goto('/recepcao');
  const naCasa = page.locator('section[aria-labelledby="fd-hospedados"]');
  await expect(naCasa.getByText(hospede.cliente_nome)).toBeVisible();
  await expect(naCasa.getByText(outro.cliente_nome)).toBeVisible();
  const mapa = page.locator('app-tape-chart');
  await expect(mapa.locator('.tape-bar.st-i')).toHaveCount(2);
  await naCasa.getByText(hospede.cliente_nome).click();
  const drawer = page.locator('aside.rd-drawer');
  await drawer.getByRole('button', { name: 'Realizar Check-out', exact: true }).click();
  const checkout = page.getByRole('dialog', { name: 'Realizar Check-out' });
  await checkout.locator('select[formcontrolname=idforma_pagamento]').selectOption({ label: 'Pix' });
  const antes = f.pedidos();
  await checkout.getByRole('button', { name: 'Concluir check-out' }).click();
  await expect(checkout).toBeHidden();
  await expect.poll(() => f.pedidos().leitura).toBeGreaterThan(antes.leitura);
  await expect.poll(() => f.lidosAtras()).toBeGreaterThan(0);
  await drawer.getByRole('button', { name: 'Fechar detalhe' }).click();
  await expect(page).toHaveURL(/\/recepcao$/);
  await expect(naCasa.getByText(hospede.cliente_nome)).toHaveCount(0);
  await expect(naCasa.getByText(outro.cliente_nome)).toBeVisible();
  await expect(mapa.locator('.tape-bar.st-i')).toHaveCount(1);
  await expect(mapa.getByRole('button', { name: /Reserva #90.*Hospedado/ })).toHaveCount(0);
  await expect(mapa.getByText('A confirmar', { exact: true })).toBeVisible();
  f.sincronizar();
  await page.evaluate(() => document.dispatchEvent(new Event('visibilitychange')));
  await expect(mapa.getByText('A confirmar', { exact: true })).toHaveCount(0);
  await expect(naCasa.getByText(hospede.cliente_nome)).toHaveCount(0);
});

test('QA6: check-out recusado não remove ocupação; diária sozinha não recebe selo', async ({ page, baseURL }) => {
  const f = await preparar(page, new URL(baseURL!).origin, { rejeitar: true, semConsumo: true });
  await page.goto('/recepcao');
  const naCasa = page.locator('section[aria-labelledby="fd-hospedados"]');
  await naCasa.getByText(hospede.cliente_nome).click();
  const drawer = page.locator('aside.rd-drawer');
  await drawer.getByRole('button', { name: 'Realizar Check-out', exact: true }).click();
  await expect(drawer.getByText('Com consumo', { exact: true })).toHaveCount(0);
  const checkout = page.getByRole('dialog', { name: 'Realizar Check-out' });
  await checkout.locator('select[formcontrolname=idforma_pagamento]').selectOption({ label: 'Pix' });
  await checkout.getByRole('button', { name: 'Concluir check-out' }).click();
  await expect.poll(() => f.recusas()).toBe(1);
  await expect(checkout.getByRole('button', { name: 'Concluir check-out' })).toBeEnabled();
  await expect(checkout).toBeVisible();
  await checkout.getByRole('button', { name: 'Fechar', exact: true }).click();
  await expect(checkout).toBeHidden();
  await drawer.getByRole('button', { name: 'Fechar detalhe' }).click();
  await expect(naCasa.getByText(hospede.cliente_nome)).toBeVisible();
  await expect(page.locator('app-tape-chart .tape-bar.st-i')).toHaveCount(2);
});

test('QA6: detalhe sinaliza consumo real fora do PDV', async ({ page, baseURL }) => {
  await preparar(page, new URL(baseURL!).origin);
  await page.goto('/recepcao/reserva/90');
  await expect(page.locator('aside.rd-drawer').getByText('Com consumo', { exact: true })).toBeVisible();
});
test('Painel inferior do calendário abre o cartão, devolve o foco e navega para a reserva', async ({page, baseURL}) => {
  await preparar(page, new URL(baseURL!).origin);
  await page.goto('/recepcao');
  const barra = page.locator('app-tape-chart .tape-bar').filter({hasText: hospede.cliente_nome});
  await page.setViewportSize({width: 1280, height: 680});
  await barra.evaluate(el => el.scrollIntoView({block: 'center', behavior: 'instant'}));
  await expect.poll(() => page.evaluate(() => window.scrollY)).toBeGreaterThan(0);
  const topo = await barra.evaluate(el => el.getBoundingClientRect().top);
  await barra.click();
  const painel = page.getByRole('dialog', {name: hospede.cliente_nome});
  await expect(painel).toContainText('Reserva #90');
  await expect(painel).toContainText('2 noites');
  // O cartão precisa continuar dentro da área visível mesmo sob o fundo do diálogo.
  await expect(barra).toBeInViewport();
  expect(await barra.evaluate(el => el.getBoundingClientRect().top)).toBeCloseTo(topo, 0);
  await page.keyboard.press('Escape');
  await expect(painel).toBeHidden();
  await expect(barra).toBeFocused();
  await barra.press('Enter');
  await expect(painel).toBeVisible();
  await page.setViewportSize({width: 390, height: 760});
  const abrir = painel.getByRole('button', {name: 'Abrir reserva'});
  await expect(abrir).toBeInViewport();
  await expect.poll(() => painel.evaluate(el => Math.abs(el.getBoundingClientRect().bottom - innerHeight))).toBeLessThan(2);
  expect(await painel.evaluate(el => el.scrollWidth <= el.clientWidth)).toBe(true);
  await abrir.click();
  await expect(page).toHaveURL(/\/recepcao\/reserva\/90/);
});
