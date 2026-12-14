import { expect, test, type Page } from '@playwright/test';

test.beforeEach(async ({ page, baseURL }) => {
  await page.route('**/*', route => {
    const req = route.request();
    const u = new URL(req.url());
    return (req.method() === 'GET' && u.origin === new URL(baseURL!).origin &&
      !u.pathname.includes('/api/v1/')) ? route.continue() : route.abort();
  });
  await page.routeWebSocket('**/*', socket => socket.close());
});


const TZ = 'America/Sao_Paulo';
const hoje = new Intl.DateTimeFormat('sv-SE', { timeZone: TZ }).format(new Date());
const proximaData = (dias: number): string =>
  new Date(Date.parse(hoje) + dias * 86_400_000).toISOString().slice(0, 10);
const reserva = {
  id: 70, cliente_nome: 'Hóspede sintético QA', idcliente: 1, acomodacao_nome: 'Quarto QA',
  acomodacao_numero: 1, idacomodacao: 80, status: 'p', quantidade_hospedes: 2,
  entradaprevista: proximaData(1), saidaprevista: proximaData(3), valordiaria: '350.00',
  consumo: { valor_estadia: '700.00', valor_itens: '0', valor_adicional: '0', total_desconto: '0' },
};

async function preparar(page: Page, nivel: number, atual = reserva, conflito = false) {
  await page.addInitScript((n) => {
    localStorage.setItem('clarituz.access', 'credencial-qa-ficticia');
    localStorage.setItem('clarituz.user', JSON.stringify({
      id: 1, nome: 'Operador QA', login: 'teste', nivel: n, ativo: true,
    }));
  }, nivel);
  await page.routeWebSocket('**/*', (ws) => ws.close());
  let enviado: unknown;
  let confirmada = false;
  await page.route('**/*', (route) => {
    const req = route.request();
    const { origin, pathname } = new URL(req.url());
    if (!pathname.startsWith('/api/v1/') && origin !== new URL(test.info().project.use.baseURL!).origin) return route.abort();
    if (pathname === '/api/v1/reservas/70/check-in') {
      enviado = req.postDataJSON();
      if (conflito) return route.fulfill({ status: 409, json: { erro: { mensagem: 'Quarto indisponível no período anterior à entrada.' } } });
      confirmada = true;
      return route.fulfill({ json: { ...atual, status: 'i', entradaprevista: hoje, checkin_em: hoje + 'T12:00:00-03:00' } });
    }
    if (req.method() !== 'GET') return route.abort();
    if (pathname === '/api/v1/reservas/70') {
      return route.fulfill({ json: confirmada ? { ...atual, status: 'i', entradaprevista: hoje, checkin_em: hoje + 'T12:00:00-03:00' } : atual });
    }
    if (pathname.startsWith('/api/v1') || pathname.startsWith('/maria/')) {
      return route.fulfill({ json: [] });
    }
    return route.continue();
  });

  return () => enviado;
}

test.use({ serviceWorkers: 'block' });


test('QA P5: dia anterior, antecipa e hospeda na mesma reserva', async ({ page }) => {
  const enviado = await preparar(page, 1);
  await page.goto('/recepcao/reserva/70');
  await page.getByRole('button', { name: 'Realizar check-in antecipado' }).click();
  const modal = page.getByRole('dialog', { name: 'Realizar check-in antecipado' });
  await expect(modal).toContainText(/R\$\s*350,00/);
  await expect(modal).toContainText('1 diária adicional');
  await expect(modal).toContainText('Saída mantida:');
  const confirmar = modal.getByRole('button', { name: 'Confirmar check-in antecipado' });
  await expect(confirmar).toBeDisabled();
  await modal.getByLabel('Motivo da antecipação').fill('Hóspede chegou no dia anterior');
  await confirmar.click();
  await expect.poll(enviado).toEqual({
    data: null, hora: null,
    antecipacao: {
      entrada: hoje, entrada_prevista: proximaData(1), saida_prevista: proximaData(3),
      idacomodacao: 80, acrescimo: '350.00', motivo: 'Hóspede chegou no dia anterior',
    },
  });
  await expect(modal).toBeHidden();
  await expect(page.getByRole('heading', { name: /Dados da reserva Nº\s*70/ })).toBeVisible();
  await expect(page.getByText('Check-in realizado', { exact: true })).toBeVisible();
  await expect(page).toHaveURL(/\/recepcao\/reserva\/70$/);
});

test('QA P5: conflito mantém a reserva e o motivo no diálogo', async ({ page }) => {
  await preparar(page, 1, reserva, true);
  await page.goto('/recepcao/reserva/70');
  await page.getByRole('button', { name: 'Realizar check-in antecipado' }).click();
  const modal = page.getByRole('dialog', { name: 'Realizar check-in antecipado' });
  const motivo = modal.getByLabel('Motivo da antecipação');
  await motivo.fill('Hóspede chegou cedo');
  await modal.getByRole('button', { name: 'Confirmar check-in antecipado' }).click();
  await expect(modal.getByRole('alert')).toContainText('Quarto indisponível');
  await expect(motivo).toHaveValue('Hóspede chegou cedo');
  await expect(page.getByText('Check-in realizado', { exact: true })).toHaveCount(0);
  await motivo.press('Escape');
  await expect(modal).toBeHidden();
  await expect(page.getByRole('dialog', { name: 'Detalhe da reserva' })).toBeVisible();
});

test('QA P5: perfil comum precisa de administrador em data futura', async ({ page }) => {
  const enviado = await preparar(page, 3);
  await page.goto('/recepcao/reserva/70');
  await expect(page.getByText('A antecipação da entrada exige autorização de um administrador.')).toBeVisible();
  await expect(page.getByRole('button', { name: /Realizar check-in/i })).toHaveCount(0);
  expect(enviado()).toBeUndefined();
});

test('QA P5: entrada na data prevista não usa antecipação', async ({ page }) => {
  const enviado = await preparar(page, 3, { ...reserva, entradaprevista: hoje });
  await page.goto('/recepcao/reserva/70');
  await page.getByRole('button', { name: 'Realizar Check-in', exact: true }).click();
  const modal = page.getByRole('dialog', { name: 'Realizar check-in', exact: true });
  await modal.getByRole('button', { name: 'Concluir Check-in' }).click();
  await expect.poll(enviado).toEqual({ data: null, hora: null });
  await expect(modal).toBeHidden();
});

for (const legacy of [false, true]) {
  test(`QA P7: fecha na Recepção (link ${legacy ? 'antigo' : 'do painel'})`, async ({ page }) => {
    await preparar(page, 1);
    await page.goto('/dashboard');
    await page.goto(legacy ? '/reservas/70?origem=notificacao' : '/recepcao/reserva/70');
    await expect(page).toHaveURL(legacy ? /\/recepcao\/reserva\/70\?origem=notificacao$/ : /\/recepcao\/reserva\/70$/);
    const detalhe = page.getByRole('dialog', { name: 'Detalhe da reserva' });
    await detalhe.getByRole('button', { name: 'Fechar detalhe' }).click();
    await expect(page).toHaveURL(/\/recepcao$/);
    await expect(detalhe).toBeHidden();
    await expect(page.getByRole('tab', { name: 'Turno' })).toBeVisible();
  });
}
test('QA P5: treze noites exibem o acréscimo total sem alterar a reserva ao abrir', async ({page}) => {
  const enviado = await preparar(page, 1, {...reserva, entradaprevista: proximaData(13), saidaprevista: proximaData(15)});
  await page.goto('/recepcao/reserva/70');
  await page.getByRole('button', {name: 'Realizar check-in antecipado'}).click();
  const modal = page.getByRole('dialog', {name: 'Realizar check-in antecipado'});
  await expect(modal).toContainText('13 diárias adicionais');
  await expect(modal).toContainText(/R\$\s*4\.550,00/);
  await expect(modal.getByRole('button', {name: 'Confirmar check-in antecipado'})).toBeDisabled();
  expect(enviado()).toBeUndefined();
});