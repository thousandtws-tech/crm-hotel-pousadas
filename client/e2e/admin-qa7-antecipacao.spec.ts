import { expect, test, type Page } from '@playwright/test';

const reserva = {
  id: 70, cliente_nome: 'Hóspede sintético QA', idcliente: 1, acomodacao_nome: 'Quarto QA',
  acomodacao_numero: 1, idacomodacao: 80, status: 'p', quantidade_hospedes: 2,
  entradaprevista: '2026-12-22', saidaprevista: '2026-12-24', valordiaria: '350.00',
  consumo: { valor_estadia: '700.00', valor_itens: '0', valor_adicional: '0', total_desconto: '0' },
};

async function preparar(page: Page, origem: string, nivel: number) {
  await page.clock.setFixedTime(new Date('2026-12-09T16:00:00Z'));
  await page.addInitScript((n) => {
    localStorage.setItem('clarituz.access', 'credencial-qa-ficticia');
    localStorage.setItem('clarituz.user', JSON.stringify({
      id: 1, nome: 'Operador QA', login: 'teste', nivel: n, ativo: true,
    }));
  }, nivel);
  await page.routeWebSocket('**/*', socket => socket.close());
  const confirmacoes: unknown[] = [];
  await page.route('**/*', route => {
    const req = route.request();
    const url = new URL(req.url());
    if (url.pathname === '/api/v1/reservas/70/check-in' && req.method() === 'POST') {
      confirmacoes.push(req.postDataJSON());
      return route.fulfill({ json: { ...reserva, status: 'i', entradaprevista: '2026-12-09' } });
    }
    if (req.method() !== 'GET') return route.abort();
    if (url.pathname === '/api/v1/reservas/70') {
      return route.fulfill({ json: confirmacoes.length
        ? { ...reserva, status: 'i', entradaprevista: '2026-12-09', checkin_em: '2026-12-09T16:00:00Z' }
        : reserva });
    }
    if (url.pathname.startsWith('/api/v1/') || url.pathname.startsWith('/maria/')) {
      return route.fulfill({ json: [] });
    }
    if (url.origin !== origem) return route.abort();
    return route.continue();
  });
  await page.goto('/reservas/70');
  return confirmacoes;
}

test.use({ serviceWorkers: 'block', timezoneId: 'America/Sao_Paulo' });

test('QA7 P5: revisar o intervalo de 22 para 09/12 não altera a reserva; confirmar cobra R$ 4.550,00 uma vez', async ({ page, baseURL }) => {
  await page.setViewportSize({ width: 390, height: 760 });
  const confirmacoes = await preparar(page, new URL(baseURL!).origin, 1);
  const abrir = page.getByRole('button', { name: 'Realizar check-in antecipado' });
  await abrir.click();
  const modal = page.getByRole('dialog', { name: 'Realizar check-in antecipado' });
  await expect(modal.getByRole('heading', { name: 'Revisar check-in antecipado' })).toBeVisible();
  await expect(modal.locator('time[datetime="2026-12-22"]')).toHaveText('22/12/2026');
  await expect(modal.locator('time[datetime="2026-12-09"]')).toHaveText('09/12/2026');
  await expect(modal.locator('time[datetime="2026-12-24"]')).toHaveText('24/12/2026');
  await expect(modal).toContainText(/13 diárias adicionais\s*×\s*R\$\s*350,00\s*=\s*R\$\s*4\.550,00 de acréscimo/);
  await expect(modal).toContainText('Abrir esta revisão não altera a reserva.');
  await expect(modal).toContainText('Somente um administrador pode confirmar.');
  const confirmar = modal.getByRole('button', { name: 'Confirmar check-in antecipado' });
  const motivo = modal.getByLabel('Motivo da antecipação (obrigatório)');
  await expect(confirmar).toBeDisabled();
  await motivo.fill('  a ');
  await expect(confirmar).toBeDisabled();
  await motivo.fill('Hóspede chegou antes');
  await expect(confirmar).toBeEnabled();
  expect(confirmacoes).toHaveLength(0);
  await page.keyboard.press('Escape');
  await expect(modal).toBeHidden();
  expect(confirmacoes).toHaveLength(0);

  await abrir.click();
  await expect(motivo).toHaveValue('');
  await motivo.fill('Hóspede chegou antes');
  expect(confirmacoes).toHaveLength(0);
  await confirmar.click();
  await expect.poll(() => confirmacoes).toEqual([{
    data: null, hora: null,
    antecipacao: {
      entrada: '2026-12-09', entrada_prevista: '2026-12-22', saida_prevista: '2026-12-24',
      idacomodacao: 80, acrescimo: '4550.00', motivo: 'Hóspede chegou antes',
    },
  }]);
  await expect(modal).toBeHidden();
});

test('QA7 P5: recepção não pode iniciar antecipação para 09/12', async ({ page, baseURL }) => {
  const confirmacoes = await preparar(page, new URL(baseURL!).origin, 3);
  await expect(page.getByText('A antecipação da entrada exige autorização de um administrador.')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Realizar check-in antecipado' })).toHaveCount(0);
  expect(confirmacoes).toHaveLength(0);
});
