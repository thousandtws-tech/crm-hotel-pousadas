import { expect, test } from '@playwright/test';

test('estoque por quarto exibe saldos, alerta e reusa a operação após falha de resposta', async ({ page }, info) => {
  const saldos = [4, 2];
  const movimentos: string[] = [];
  await page.routeWebSocket('**/socket/**', () => {});
  await page.route('**/api/v1/**', async (route) => {
    const req = route.request();
    const path = new URL(req.url()).pathname.replace('/api/v1', '');
    let json: unknown = { items: [], total: 0 };
    if (path === '/auth/login') {
      json = { access_token: 'e2e-access', refresh_token: 'e2e-refresh', token_type: 'Bearer',
        expira_em: 3600, funcionario: { id: 1, nome: 'Admin E2E', login: 'admin',
        nivel: 1, financeiro: true, ativo: true } };
    } else if (path === '/estoque/quartos') {
      json = Array.from({ length: 21 }, (_, i) => ({ id: i+1, numero: 101+i,
        nome: i === 0 ? 'Quarto A' : i === 1 ? 'Quarto B' : `Quarto ${101+i}`,
        faltando: i < 2 && saldos[i] < (i === 0 ? 4 : 2) ? 1 : 0 }));
    } else if (path.endsWith('/itens') && path.startsWith('/estoque/quartos/')) {
      const i = Number(path.split('/')[3])-1;
      json = [{ id: 10, nome: 'Toalha', saldo: saldos[i] ?? null, meta: i < 2 ? (i === 0 ? 4 : 2) : null }];
    } else if (path.endsWith('/movimentos')) {
      if (req.method() === 'POST') {
        const body = req.postDataJSON() as { operacao: string; iddestino: number; quantidade: number };
        expect(body.iddestino).toBe(2);
        expect(body.quantidade).toBe(2);
        movimentos.push(body.operacao);
        if (movimentos.length === 1) {
          saldos[0] -= 2; saldos[1] += 2;
          return route.abort('failed');
        }
        return route.fulfill({ status: 204 });
      }
      const origem = path.split('/')[3] === '1';
      json = movimentos.length ? [{ operacao: movimentos[0], item: 'Toalha', tipo: 'transferencia',
        quantidade: 2, delta: origem ? -2 : 2, outro_quarto: origem ? 'Quarto B' : 'Quarto A',
        responsavel: 'Admin E2E', motivo: '', criado_em: '2026-12-07T10:00:00Z' }] : [];
    }
    return route.fulfill({ status: 200, json });
  });

  await page.goto('/login');
  await page.locator('[formcontrolname="login"]').fill('admin');
  await page.locator('[formcontrolname="senha"]').fill('senha-sintetica');
  await page.locator('button[type="submit"]').click();
  await expect(page).not.toHaveURL(/\/login/);
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/suprimentos/quartos');
  await expect(page.getByRole('heading', { name: 'Estoque por quarto' })).toBeVisible();
  await expect(page.getByRole('row', { name: 'Toalha 4 4 Em dia' })).toBeVisible();
  await page.getByRole('searchbox', { name: 'Buscar quarto' }).fill('102');
  await expect(page.getByRole('button', { name: /101.*Quarto A/ })).toHaveCount(0);
  await expect(page.getByRole('button', { name: /102.*Quarto B/ })).toBeVisible();
  await page.getByRole('searchbox', { name: 'Buscar quarto' }).fill('');
  await page.getByRole('button', { name: 'Movimentar', exact: true }).click();
  await expect(page.getByLabel('Item configurado')).toBeFocused();
  await page.getByLabel('Item configurado').selectOption({ label: 'Toalha' });
  await page.getByLabel('Tipo', { exact: true }).selectOption('transferencia');
  await page.getByLabel('Quarto de destino').selectOption({ label: '102 · Quarto B' });
  await page.getByRole('spinbutton', { name: 'Quantidade', exact: true }).fill('2');
  await page.getByRole('button', { name: 'Registrar movimentação' }).click();
  await expect(page.getByRole('alert')).toContainText('Sem confirmação');
  await page.getByRole('button', { name: 'Tentar novamente' }).click();
  await expect(page.getByRole('status').filter({ hasText: 'Movimentação registrada' })).toBeVisible();
  expect(movimentos).toHaveLength(2);
  expect(movimentos[0]).toBe(movimentos[1]);
  await expect(page.getByRole('row', { name: /Toalha 2 4 Faltam 2/ })).toBeVisible();
  if (process.env['ESTOQUE_QUARTO_CAPTURAS'] === '1') {
    await page.evaluate(() => window.scrollTo(0, 0));
    await page.screenshot({ path: info.outputPath('estoque-quartos-mobile.png'), fullPage: true });
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.evaluate(() => window.scrollTo(0, 0));
    await page.screenshot({ path: info.outputPath('estoque-quartos-desktop.png'), fullPage: true });
    await page.setViewportSize({ width: 390, height: 844 });
  }
  await page.getByRole('checkbox', { name: 'Mostrar só com pendências' }).check();
  await expect(page.getByRole('button', { name: /102.*Quarto B/ })).toHaveCount(0);
  await page.getByRole('button', { name: 'Repor Toalha' }).click();
  await expect(page.getByRole('spinbutton', { name: 'Quantidade', exact: true })).toHaveValue('2');
  await expect(page.getByLabel('Tipo', { exact: true })).toHaveValue('reposicao');
  await page.getByRole('checkbox', { name: 'Mostrar só com pendências' }).uncheck();
  await page.getByRole('button', { name: /102.*Quarto B/ }).click();
  await expect(page.getByRole('row', { name: 'Toalha 4 2 Em dia' })).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Quarto B' })).toBeFocused();
  await page.locator('summary').filter({ hasText: 'Histórico de movimentações' }).click();
  await expect(page.getByRole('row').filter({ hasText: 'Transferência' })).toContainText('+2');
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(390);
});
