import { expect, test } from '@playwright/test';
import { existsSync, readFileSync } from 'node:fs';
import { extname, resolve, sep } from 'node:path';

const dir = process.env['APP_UPDATE_DIST'];
const origin = 'https://pousada-update.test';
const nextBundle = 'main-TESTNEXT.js';

test.use({ serviceWorkers: 'block' });
test.skip(!dir, 'APP_UPDATE_DIST aponta para um build de produção local');

test('QA7 versão: adiar não troca a versão da aba; confirmar recarrega outra versão', async ({ page, context }) => {
  const root = resolve(dir!);
  const index = readFileSync(resolve(root, 'index.html'), 'utf8');
  const current = JSON.parse(readFileSync(resolve(root, 'release-version.json'), 'utf8')) as { bundle: string; builtAt: string };
  const nextBuiltAt = '2026-12-09T23:59:42.000Z';
  let servesNewBuild = false;
  await context.routeWebSocket('**/*', socket => socket.close());
  await page.addInitScript(() => {
    localStorage.setItem('clarituz.access', 'qa-fake');
    localStorage.setItem('clarituz.user', JSON.stringify({ id: 1, nome: 'QA', nivel: 1, ativo: true }));
  });
  await context.route('**/*', async route => {
    const req = route.request();
    const url = new URL(req.url());
    if (req.method() !== 'GET') return route.abort();
    if (url.pathname === '/release-version.json' && url.origin === origin) {
      return route.fulfill({ json: { bundle: nextBundle, version: '123456789abc', builtAt: nextBuiltAt } });
    }
    if (url.pathname.startsWith('/api/')) {
      const p = url.pathname;
      return route.fulfill({ json: p.endsWith('/painel-recepcao') ? { chegadas: [], na_casa: [], mapa: [] }
        : p.endsWith('/acomodacoes') ? { items: [], total: 0 } : [] });
    }
    if (url.origin !== origin || url.pathname.startsWith('/maria')) return route.abort();
    if (req.isNavigationRequest()) {
      return route.fulfill({ contentType: 'text/html', body: servesNewBuild ?
        index.replace(current.bundle, nextBundle).replace(current.builtAt, nextBuiltAt) : index });
    }
    if (url.pathname === '/' + nextBundle) {
      return route.fulfill({ contentType: 'text/javascript', path: resolve(root, current.bundle) });
    }
    const file = resolve(root, '.' + decodeURIComponent(url.pathname));
    if (!file.startsWith(root + sep) || !existsSync(file)) return route.fulfill({ status: 404 });
    const types: Record<string, string> = { '.js': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml', '.png': 'image/png' };
    return route.fulfill({ path: file, contentType: types[extname(file)] });
  });
  await page.goto(origin + '/recepcao');
  const dialog = page.getByRole('dialog', { name: 'Nova versão disponível' });
  await expect(dialog).toBeVisible({ timeout: 15_000 });
  await dialog.getByRole('button', { name: 'Agora não' }).click();
  const menu = page.getByRole('button', { name: 'Menu do usuário' });
  await menu.click();
  await expect(page.getByTestId('versao-desta-aba')).toContainText(current.bundle.slice(5, -3));
  await expect(page.getByTestId('versao-desta-aba')).not.toContainText(nextBundle.slice(5, -3));
  await page.getByRole('button', { name: 'Fechar menu' }).click();
  await page.getByRole('button', { name: 'Ver atualização' }).click();
  servesNewBuild = true;
  await Promise.all([page.waitForEvent('domcontentloaded'), dialog.getByRole('button', { name: 'Atualizar agora' }).click()]);
  await menu.click();
  await expect(page.getByTestId('versao-desta-aba')).toContainText(nextBundle.slice(5, -3));
  await expect(page.getByTestId('versao-desta-aba')).toContainText('20:59');
});