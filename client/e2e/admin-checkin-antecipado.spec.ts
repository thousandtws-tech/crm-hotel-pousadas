import { expect, test, type Page } from '@playwright/test';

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

async function preparar(page: Page, nivel: number) {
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
    if (origin !== 'http://localhost:4301') return route.abort();
    if (pathname === '/api/v1/reservas/70/check-in') {
      enviado = req.postDataJSON();
      confirmada = true;
      return route.fulfill({ json: { ...reserva, status: 'i', entradaprevista: hoje } });
    }
    if (req.method() !== 'GET') return route.abort();
    if (pathname === '/api/v1/reservas/70') {
      return route.fulfill({ json: confirmada ? { ...reserva, status: 'i', entradaprevista: hoje } : reserva });
    }
    if (pathname.startsWith('/api/v1') || pathname.startsWith('/maria/')) {
      return route.fulfill({ json: [] });
    }
    return route.continue();
  });
  await page.goto('/reservas/70');
  return () => enviado;
}

test.use({ serviceWorkers: 'block' });

test('admin confirma a nova data, o acréscimo e o motivo antes do check-in', async ({ page }) => {
  const enviado = await preparar(page, 1);
  await page.getByRole('button', { name: 'Realizar check-in antecipado' }).click();
  const modal = page.getByRole('dialog', { name: 'Realizar check-in antecipado' });
  await expect(modal).toContainText(/R\$\s*350,00/);
  await expect(modal).toContainText('1 diária adicional');
  const confirmar = modal.getByRole('button', { name: 'Confirmar check-in antecipado' });
  await expect(confirmar).toBeDisabled();
  await modal.getByLabel('Motivo da antecipação').fill('Hóspede chegou antes');
  await confirmar.click();
  await expect.poll(enviado).toEqual({
    data: null, hora: null,
    antecipacao: {
      entrada: hoje, entrada_prevista: proximaData(1), saida_prevista: proximaData(3),
      idacomodacao: 80, acrescimo: '350.00', motivo: 'Hóspede chegou antes',
    },
  });
});

test('recepção sem privilégio administrativo não inicia antecipação', async ({ page }) => {
  const enviado = await preparar(page, 3);
  await expect(page.getByText('A antecipação da entrada exige autorização de um administrador.')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Realizar check-in antecipado' })).toHaveCount(0);
  expect(enviado()).toBeUndefined();
});
