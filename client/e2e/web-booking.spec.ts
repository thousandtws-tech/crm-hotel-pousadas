import { expect, test, type Page } from '@playwright/test';

const API = '**/api/v1';

/** Uma acomodação sintética no shape de GET /publico/acomodacoes. */
const ACOMODACAO_E2E = {
  id: 99,
  slug: 'quarto-e2e',
  nome: 'Quarto E2E',
  numero: 99,
  valor: '0',
  capacidade: 2,
  cor: null,
  subtitulo: 'Fixture de teste',
  descricao_curta: 'Acomodação sintética para e2e.',
  descricao_longa: null,
  destaque_editorial: null,
  camas: '1 cama de casal',
  banheiros: 1,
  metragem: null,
  vista: 'Vista interna',
  andar: 'Térreo',
  comodidades: [{ name: 'Wi-Fi', icon: 'wifi' }],
  destaque: true,
  ordem: 1,
  midias: [],
};

/** Fixtures sintéticas — a jornada não toca o backend real. */
async function mockWebApi(page: Page): Promise<void> {
  await page.route(`${API}/publico/reservas`, (route) =>
    route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify({
        idreserva: 9001,
        token_publico: 'e2e-token',
        mensagem: 'Reserva registrada com sucesso!',
      }),
    })
  );

  await page.route(`${API}/publico/acomodacoes`, (route) =>
    route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify([ACOMODACAO_E2E]),
    })
  );

  // Disponibilidade offline → dispSlugs null → todos os quartos livres (fallback do serviço).
  await page.route(`${API}/publico/disponibilidade/busca`, (route) => route.abort());

  // CMS e demais públicos — listas vazias.
  await page.route(`${API}/**`, (route) => {
    const url = route.request().url();
    if (
      url.includes('/publico/reservas') ||
      url.includes('/publico/acomodacoes') ||
      url.includes('/publico/disponibilidade/busca')
    ) {
      return route.fallback();
    }
    return route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify([]),
    });
  });
}

/** Jornada completa do wizard de 3 etapas até o formulário pronto p/ enviar. */
async function preencherReserva(page: Page): Promise<void> {
  // 01 · período — calendário de intervalo (novembro + dezembro visíveis)
  await page.locator('button[data-dia="2026-12-10"]').click();
  await page.locator('button[data-dia="2026-12-14"]').click();
  await page.getByRole('button', { name: 'Continuar' }).click();

  // 02 · categoria — card abre o sheet do quarto; "Escolher" seleciona e avança.
  // O catálogo renderizado vem do mock (fixture Quarto E2E) — a jornada não
  // depende de dado real do seed/produção.
  await page.locator('[role="radio"]', { hasText: 'Quarto E2E' }).first().click();
  await page.getByRole('button', { name: 'Escolher e continuar' }).click();

  // 03 · dados do hóspede
  await page.locator('input[name="guestName"]').fill('Maria Teste E2E');
  await page.locator('input[name="guestCpf"]').fill('12345678909');
  await page.locator('input[name="guestBirthDate"]').fill('1990-05-10');
  await page.locator('input[name="guestEmail"]').fill('e2e@example.com');
  await page.locator('input[name="guestPhone"]').fill('(22) 99999-0000');
  await page.locator('input[name="aceiteTermos"]').check();
}

test.describe('web — jornada de reserva', () => {
  test.beforeEach(async ({ page }) => {
    await page.clock.install({ time: new Date('2026-12-02T12:00:00-03:00') });
  });
  test('mostra diárias por data no calendário do motor', async ({ page }) => {
    await mockWebApi(page);
    const janelas: string[] = [];
    await page.route(`${API}/publico/disponibilidade/diarias?**`, (route) => {
      const params = new URL(route.request().url()).searchParams;
      const inicio = params.get('inicio')!;
      expect(params.get('hospedes')).toBe('2');
      janelas.push(inicio);
      return route.fulfill({ json: { [inicio]: '420.50' } });
    });
    await page.goto('/');
    await page.locator('#search-gatilho-quando').first().click();
    const calendario = page.locator('app-date-range-picker');
    await expect(calendario.getByRole('gridcell', { name: /diária a partir de R\$ 420,50/ })).toBeVisible();
    await expect(calendario.getByText('Menor diária disponível (R$)')).toBeVisible();
    await calendario.getByRole('button', { name: 'Próximo mês' }).click();
    await expect.poll(() => janelas.length).toBe(2);
    await expect(calendario.locator(`[data-dia="${janelas[1]}"]`)).toContainText('420,50');
    expect(janelas[1] > janelas[0]).toBe(true);
  });

  test('formulário completo envia a solicitação e mostra sucesso', async ({ page }) => {
    await mockWebApi(page);

    await page.goto('/reservar');
    await expect(page.locator('h1, h2').first()).toBeVisible({ timeout: 15_000 });

    await preencherReserva(page);

    const submit = page.getByRole('button', { name: 'Reservar agora' });
    await expect(submit).toBeEnabled();
    await submit.click();

    // sucesso: o serviço devolve a mensagem do backend
    await expect(page.locator('body')).toContainText(/sucesso|registrada|receb/i, {
      timeout: 15_000,
    });
  });

  test('erro da API mostra a mensagem do backend sem quebrar a página', async ({
    page,
  }) => {
    await page.route(`${API}/publico/reservas`, (route) =>
      route.fulfill({
        status: 409,
        contentType: 'application/json',
        body: JSON.stringify({ erro: { mensagem: 'Datas indisponíveis' } }),
      })
    );
    await page.route(`${API}/publico/acomodacoes`, (route) =>
      route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify([ACOMODACAO_E2E]),
      })
    );
    await page.route(`${API}/**`, (route) => {
      const url = route.request().url();
      if (url.includes('/publico/reservas') || url.includes('/publico/acomodacoes')) {
        return route.fallback();
      }
      return route.fulfill({ status: 200, body: '[]' });
    });

    await page.route(`${API}/publico/disponibilidade/busca`, (route) => route.abort());

    await page.goto('/reservar');
    await preencherReserva(page);
    await page.getByRole('button', { name: 'Reservar agora' }).click();

    await expect(page.locator('body')).toContainText('Datas indisponíveis', {
      timeout: 15_000,
    });
  });

  test('newsletter do rodapé envia o e-mail e confirma na tela', async ({ page }) => {
    await page.route(`${API}/publico/newsletter`, (route) =>
      route.fulfill({ status: 200, contentType: 'application/json', body: '{}' })
    );
    await page.route(`${API}/**`, (route) => {
      if (route.request().url().includes('/publico/newsletter')) {
        return route.fallback();
      }
      return route.fulfill({ status: 200, body: '[]' });
    });

    await page.goto('/');
    // SSR: a hidratação do form pode ainda não ter ligado os bindings do
    // signal quando o fill acontece — repete fill+submit até o estado "ok".
    await expect(async () => {
      await page.locator('#footer-newsletter').fill('e2e@example.com');
      await page
        .locator('form[aria-label*="newsletter"] button[type="submit"]')
        .click();
      await expect(page.locator('p[role="status"]')).toContainText(
        /confirmada/i,
        { timeout: 3_000 }
      );
    }).toPass({ timeout: 15_000 });
  });
});
