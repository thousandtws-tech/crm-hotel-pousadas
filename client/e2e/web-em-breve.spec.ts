import { expect, test } from '@playwright/test';

const API = 'https://api-production-19dc.up.railway.app/api/v1';

test.use({ viewport: { width: 1920, height: 1080 } });

test('em breve — página teaser standalone', async ({ page }) => {
  await page.route(`${API}/**`, (route) =>
    route.fulfill({ status: 200, contentType: 'application/json', body: '[]' })
  );

  await page.goto('/em-breve');

  // standalone — sem header/footer do site
  await expect(page.locator('header')).toHaveCount(0);
  await expect(page.locator('footer')).toHaveCount(0);

  await expect(page.locator('.fundo')).toBeVisible(); // mesmo hero da home
  await expect(page.locator('h1')).toContainText('Em breve');
  await expect(page.locator('.marca')).toBeVisible();
  await expect(page.locator('.sub')).toContainText('WhatsApp');

  await page.screenshot({ path: 'capturas-crm/em-breve-1920.png' });
});
