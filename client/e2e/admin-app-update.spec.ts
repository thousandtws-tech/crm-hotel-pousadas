import { expect, test } from '@playwright/test';
import { existsSync, readFileSync } from 'node:fs';
import { extname, resolve, sep } from 'node:path';

const dir = process.env['APP_UPDATE_DIST'];
const origin = 'https://pousada-update.test';
const nextBundle = 'main-TESTNEXT.js';

test.use({ serviceWorkers: 'block' });
test.skip(!dir, 'APP_UPDATE_DIST aponta para um build de produção local');

test('atualização aguarda o formulário, pode ser adiada e recarrega apenas ao confirmar', async ({ page, context }) => {
  const root = resolve(dir!);
  const index = readFileSync(resolve(root, 'index.html'), 'utf8');
  const current = JSON.parse(readFileSync(resolve(root, 'release-version.json'), 'utf8')) as { bundle: string };
  let servesNewBuild = false;
  let indexLoads = 0;
  await context.routeWebSocket('**/*', () => {});
  await context.route('**/*', async (route) => {
    const req = route.request();
    const url = new URL(req.url());
    if (req.method() !== 'GET' || url.origin !== origin) return route.abort();
    if (url.pathname === '/release-version.json') {
      return route.fulfill({ json: { bundle: nextBundle, version: '123456789abc', summary: 'Atalhos da Recepção' } });
    }
    if (url.pathname.startsWith('/api/') || url.pathname.startsWith('/maria')) {
      return route.fulfill({ status: 401, json: {} });
    }
    if (req.isNavigationRequest()) {
      indexLoads++;
      return route.fulfill({ contentType: 'text/html', body: servesNewBuild ? index.replace(current.bundle, nextBundle) : index });
    }
    if (url.pathname === '/' + nextBundle) {
      return route.fulfill({ contentType: 'text/javascript', path: resolve(root, current.bundle) });
    }
    const file = resolve(root, '.' + decodeURIComponent(url.pathname));
    if (!file.startsWith(root + sep) || !existsSync(file)) return route.fulfill({ status: 404 });
    const contentTypes: Record<string, string> = { '.js': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml', '.png': 'image/png' };
    return route.fulfill({ path: file, contentType: contentTypes[extname(file)] });
  });

  await page.goto(origin + '/login');
  await page.locator('input[formcontrolname="login"]').waitFor();
  await page.evaluate(() => {
    const draft = document.createElement('form');
    draft.id = 'qa-draft';
    draft.className = 'ng-dirty';
    draft.innerHTML = '<textarea>Rascunho da reserva</textarea>';
    document.body.append(draft);
  });
  await expect(page.getByRole('button', { name: 'Ver atualização' })).toBeVisible({ timeout: 12_000 });
  const dialog = page.getByRole('dialog', { name: 'Nova versão disponível' });
  await expect(dialog).toBeHidden();
  await page.getByRole('button', { name: 'Ver atualização' }).click();
  await expect(page.getByText('Finalize ou feche a operação antes de atualizar.')).toBeVisible();
  await expect(page.locator('#qa-draft textarea')).toHaveValue('Rascunho da reserva');
  expect(indexLoads).toBe(1);

  await page.evaluate(() => document.querySelector('#qa-draft')?.remove());
  await expect(dialog).toBeVisible();
  await expect(dialog.getByText('Atalhos da Recepção')).toBeVisible();
  await dialog.getByRole('button', { name: 'Agora não' }).click();
  await expect(dialog).toBeHidden();
  await expect(page.getByRole('button', { name: 'Ver atualização' })).toBeVisible();
  expect(indexLoads).toBe(1);

  await page.getByRole('button', { name: 'Ver atualização' }).click();
  await expect(dialog).toBeVisible();
  servesNewBuild = true;
  await Promise.all([
    page.waitForEvent('domcontentloaded'),
    dialog.getByRole('button', { name: 'Atualizar agora' }).click(),
  ]);
  await expect(page.locator('script[src="' + nextBundle + '"]')).toHaveCount(1);
  await expect(page.locator('input[formcontrolname="login"]')).toBeVisible();
  expect(indexLoads).toBe(2);
  await expect(page.getByRole('dialog', { name: 'Nova versão disponível' })).toBeHidden();
});
