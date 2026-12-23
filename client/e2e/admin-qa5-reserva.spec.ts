import { expect, test, type Page } from '@playwright/test';

test.use({ serviceWorkers: 'block' });

const hoje = new Intl.DateTimeFormat('sv-SE', {timeZone: 'America/Sao_Paulo'}).format(new Date());
const duasNoites = new Date(Date.parse(hoje) + 2 * 86_400_000).toISOString().slice(0,10);
const hora = hoje + 'T12:00:00-03:00';
const consumo = { status: 'aberto', valor_estadia: '700', valor_itens: '10', valor_adicional: '0', total_desconto: '0', valor_final: null };
const inicial = {
  id: 70, cliente_nome: 'Hóspede sintético QA', idcliente: 1, acomodacao_nome: 'Quarto QA',
  acomodacao_numero: 1, idacomodacao: 80, status: 'p', quantidade_hospedes: 2,
  entradaprevista: hoje, saidaprevista: duasNoites, valordiaria: '350.00',
  checkin_em: null as string | null, checkout_em: null as string | null, consumo
};
const cafe = { id: 1, nome: 'Café QA', quantidade: 1, criado_em: hora, valor_total: '10.00' };

function barreira() {
  let liberar!: () => void;
  const espera = new Promise<void>(resolve => { liberar = resolve; });
  return { esperar: () => espera, liberar };
}

async function preparar(page: Page, baseURL: string, falhar = false) {
  await page.addInitScript(() => {
    localStorage.setItem('clarituz.access', 'credencial-ficticia');
    localStorage.setItem('clarituz.user', JSON.stringify({id: 1, nome: 'QA', nivel: 1, ativo: true}));
  });
  await page.routeWebSocket('**/*', socket => socket.close());
  const itens = barreira(), checkin = barreira(), checkout = barreira();
  let reserva = inicial;
  let tentativasItens = 0;
  await page.route('**/*', async route => {
    const req = route.request();
    const {origin, pathname} = new URL(req.url());
    if (!pathname.startsWith('/api/v1/')) {
      return origin === new URL(baseURL).origin && req.method() === 'GET' ? route.continue() : route.abort();
    }
    if (pathname === '/api/v1/reservas/70/check-in' && req.method() === 'POST') {
      reserva = {...reserva, status: 'i', checkin_em: hora};
      return route.fulfill({json: reserva});
    }
    if (pathname === '/api/v1/reservas/70/check-out' && req.method() === 'POST') {
      reserva = {...reserva, status: 'f', checkout_em: hora};
      return route.fulfill({json: {reserva, consumo: {...consumo, status: 'fechado', valor_final: '710.00'}}});
    }
    if (req.method() !== 'GET') return route.abort();
    if (pathname === '/api/v1/reservas/70') {
      if (reserva.status === 'i') await checkin.esperar();
      if (reserva.status === 'f') await checkout.esperar();
      return route.fulfill({json: reserva});
    }
    if (pathname === '/api/v1/reservas/70/itens-consumidos') {
      tentativasItens++;
      await itens.esperar();
      if (falhar && tentativasItens === 1) return route.fulfill({status: 503, json: {}});
      return route.fulfill({json: falhar ? [] : [cafe]});
    }
    if (pathname === '/api/v1/reservas/painel-recepcao') return route.fulfill({json: {chegadas: [], na_casa: [], mapa: []}});
    if (pathname === '/api/v1/financeiro/contas') return route.fulfill({json: [{id: 7, nome: 'Caixa QA', tipo: 'caixa', ativo: true}]});
    if (pathname === '/api/v1/formas-pagamento') return route.fulfill({json: [{id: 1, nome: 'Dinheiro', ativo: true}]});
    return route.fulfill({json: []});
  });
  return {itens, checkin, checkout};
}

test('QA5 detalhe: consumo aguarda resposta e status confirma sem esperar recarga', async ({page, baseURL}) => {
  const fila = await preparar(page, baseURL!);
  await page.goto('/recepcao/reserva/70');
  const detalhe = page.getByRole('dialog', {name: 'Detalhe da reserva'});
  await expect(detalhe.getByText('Consultando itens consumidos…')).toBeVisible();
  await expect(detalhe.getByText('Nenhum item consumido.')).toHaveCount(0);
  fila.itens.liberar();
  await expect(detalhe.getByText('Café QA', {exact: true})).toBeVisible();

  await detalhe.getByRole('button', {name: 'Realizar Check-in', exact: true}).click();
  await page.getByRole('button', {name: 'Concluir Check-in', exact: true}).click();
  await expect(detalhe.getByText('Check-in realizado', {exact: true})).toBeVisible();
  await expect(detalhe.getByText('Check-in pendente', {exact: true})).toHaveCount(0);
  fila.checkin.liberar();

  await detalhe.getByRole('button', {name: 'Realizar Check-out', exact: true}).click();
  const modal = page.getByRole('dialog', {name: 'Realizar Check-out'});
  await modal.locator('select[formcontrolname=idforma_pagamento]').selectOption({label: 'Dinheiro'});
  await modal.getByRole('button', {name: 'Concluir check-out', exact: true}).click();
  await expect(detalhe.getByText('Check-out realizado', {exact: true})).toBeVisible();
  await expect(detalhe.getByText('Check-out pendente', {exact: true})).toHaveCount(0);
  fila.checkout.liberar();
});

test('QA5 detalhe: falha de consumo não é uma lista vazia; retry resolve', async ({page, baseURL}) => {
  const fila = await preparar(page, baseURL!, true);
  await page.goto('/recepcao/reserva/70');
  fila.itens.liberar();
  const detalhe = page.getByRole('dialog', {name: 'Detalhe da reserva'});
  await expect(detalhe.getByText('Não foi possível consultar os itens consumidos.')).toBeVisible();
  await expect(detalhe.getByText('Nenhum item consumido.')).toHaveCount(0);
  await detalhe.getByRole('button', {name: 'Tentar novamente', exact: true}).click();
  await expect(detalhe.getByText('Nenhum item consumido.')).toBeVisible();
});
test('Voucher único no celular limpa o telefone ao trocar de acompanhante', async ({page, baseURL}) => {
  const { itens } = await preparar(page, baseURL!);
  itens.liberar();
  await page.setViewportSize({width: 390, height: 844});
  await page.addInitScript(() => {
    window.open = url => { document.body.dataset.destino = String(url); return null; };
  });
  await page.route('**/api/v1/reservas/70', route => route.fulfill({json: {...inicial, token_publico: 'voucher-teste'}}));
  await page.route('**/api/v1/reservas/70/acompanhantes', route => route.fulfill({json: [
    {id: 5, idreserva: 70, nome: 'Ana Teste', doc_tipo: 'cpf', doc_numero: '12345678909'},
    {id: 6, idreserva: 70, nome: 'Bia Teste'},
  ]}));
  await page.route('**/api/v1/clientes?*', route => route.fulfill({json: {total: 1, items: [
    {id: 4, nome: 'Ana Teste', cpf: '123.456.789-09', telefone: '22999998888'},
  ]}}));
  await page.goto('/recepcao/reserva/70');
  await page.getByRole('button', {name: 'Enviar ao acompanhante'}).click();
  const painel = page.getByRole('region', {name: 'Cópia para o acompanhante'});
  const select = painel.getByRole('combobox');
  const tel = painel.getByRole('textbox');
  const abrir = painel.getByRole('button', {name: 'Abrir WhatsApp'});
  await select.selectOption('5');
  await expect(tel).toHaveValue('22999998888');
  await select.selectOption('6');
  await expect(tel).toHaveValue('');
  await tel.fill('123');
  await expect(abrir).toBeDisabled();
  await tel.fill('(22) 99999-7777');
  await abrir.click();
  const destino = new URL((await page.locator('body').getAttribute('data-destino'))!);
  expect(destino.pathname).toBe('/5522999997777');
  expect(destino.searchParams.get('text')).toContain('Bia!');
  expect(destino.searchParams.get('text')).toContain('voucher-teste');
});
