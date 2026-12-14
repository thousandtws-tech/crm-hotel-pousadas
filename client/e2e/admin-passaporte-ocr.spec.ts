import { expect, test } from '@playwright/test';

test('Lê as linhas sintéticas do passaporte no navegador e cadastra após revisão', async ({ page }) => {
  const ocrRequests = new Set<string>();
  page.context().on('request', (req) => {
    if (req.url().includes('/assets/passaporte-ocr-v1/')) {
      expect(new URL(req.url()).origin).toBe('http://localhost:4301');
      expect(req.method()).toBe('GET');
      ocrRequests.add(new URL(req.url()).pathname.split('/').at(-1)!);
    }
  });
  let cadastro: Record<string, unknown> | undefined;
  let envios = 0;
  await page.setViewportSize({ width: 390, height: 820 });
  await page.addInitScript(() => {
    // Canvas de teste; não abre a câmera física nem usa um documento real.

    navigator.mediaDevices.getUserMedia = async () => {
      const canvas = document.createElement('canvas');
      canvas.width = 1280;
      canvas.height = 720;
      const ctx = canvas.getContext('2d')!;
      function desenhar(centro: boolean) {
        ctx.fillStyle = 'white';
        ctx.fillRect(0, 0, 1280, 720);
        ctx.font = '40px "Courier New", monospace';
        ctx.fillStyle = 'black';
        ctx.textAlign = 'center';
        const y = centro ? 330 : 100;
        ctx.fillText('P<ARGERIKSSON<<ANNA'.padEnd(44, '<'), 640, y);
        ctx.fillText('L898902C36ARG7408122F1204159ZE184226B<<<<<10', 640, y + 68);
      }
      desenhar(false);
      const centralizar = () => desenhar(true);
      window.addEventListener('fixture-centralizar-passaporte', centralizar);
      delete document.documentElement.dataset.cameraEncerrada;
      const stream = canvas.captureStream(10);
      const [track] = stream.getVideoTracks();
      ctx.fillRect(0, 0, 1, 1);
      const timer = setInterval(() => {
        if (track.readyState === 'ended') {
          clearInterval(timer);
          window.removeEventListener('fixture-centralizar-passaporte', centralizar);
          document.documentElement.dataset.cameraEncerrada = 'sim';
        }
        else ctx.fillRect(0, 0, 1, 1);
      }, 100);
      return stream;
    };
  });
  await page.routeWebSocket('**/socket/**', () => {});
  await page.route('**/api/v1/**', (route) => {
    const path = new URL(route.request().url()).pathname;
    if (path.endsWith('/auth/login')) return route.fulfill({ json: {
      access_token: 'e2e-access', refresh_token: 'e2e-refresh', token_type: 'Bearer', expira_em: 3600,
      funcionario: { id: 1, nome: 'Recepção teste', nivel: 3, ativo: true, login: 'recepcao' },
    } });
    expect(path).not.toMatch(/\/foto$/);
    if (path.endsWith('/clientes/internacionais')) {
      envios++;
      cadastro = route.request().postDataJSON();
      const cliente = cadastro?.['cliente'] as object;
      return route.fulfill({ status: 201, json: { ...cliente, id: 52, cpf: null, internacional: true, ativo: true } });
    }
    if (path.endsWith('/reservas/painel-recepcao')) {
      return route.fulfill({ json: { chegadas: [], na_casa: [], mapa: [] } });
    }
    if (path.endsWith('/dashboard')) return route.fulfill({ json: {
      cards: {}, checkins_pendentes: [], checkouts_pendentes: [], ultimas_reservas: [],
      acomodacoes_disponiveis: [], acomodacoes_ocupadas: [],
    } });
    if (/\/(mapa|bloqueios|operadoras|grupos|formas-pagamento|eventos|precos-grade)$/.test(path)) {
      return route.fulfill({ json: [] });
    }
    return route.fulfill({ json: { items: [], total: 0 } });
  });
  await page.goto('/login');
  await page.locator('[formcontrolname="login"]').fill('recepcao');
  await page.locator('[formcontrolname="senha"]').fill('senha-sintetica');
  await page.locator('button[type="submit"]').click();
  await expect(page).not.toHaveURL(/\/login/);
  await page.goto('/recepcao/hospedes-internacionais');
  const painel = page.getByRole('dialog', { name: 'Hóspedes internacionais' });
  await painel.getByRole('button', { name: 'Novo hóspede' }).click();
  const camera = page.getByRole('dialog', { name: 'Ler passaporte' });
  const abrirCamera = painel.getByRole('button', { name: 'Ler passaporte' });
  async function abrir() {
    await abrirCamera.click();
    await expect(camera.getByText('Centralize as duas linhas', { exact: false })).toBeVisible();
    await expect(camera.getByRole('status')).toContainText('Procurando as duas linhas');
    await expect(camera.getByRole('button', { name: 'Capturar', exact: false })).toHaveCount(0);
  }

  await abrir();
  await camera.getByRole('button', { name: 'Preencher manualmente' }).click();
  await expect(camera).toHaveCount(0);
  await expect(page.locator('html')).toHaveAttribute('data-camera-encerrada', 'sim');
  await expect(abrirCamera).toBeFocused();
  await expect(painel.getByLabel('Nome completo')).toBeEditable();
  expect(envios).toBe(0);

  await abrir();
  await expect.poll(() => ocrRequests.has('worker.min.js')).toBe(true);
  // A MRZ existe no quadro, mas está fora da faixa. A câmera não pode concluir.
  await expect(camera).toBeVisible();
  expect(envios).toBe(0);
  await page.evaluate(() => dispatchEvent(new Event('fixture-centralizar-passaporte')));
  await expect(camera).toHaveCount(0, { timeout: 15_000 });
  await expect(page.locator('html')).toHaveAttribute('data-camera-encerrada', 'sim');
  await expect(painel.getByText('Dados sugeridos', { exact: false })).toBeVisible();
  await expect(painel.getByLabel('Nome completo')).toHaveValue('ANNA ERIKSSON');
  await expect(painel.getByLabel('Número do passaporte')).toHaveValue('L898902C3');
  await expect(painel.getByLabel('País emissor (código)')).toHaveValue('AR');
  await expect(painel.getByLabel('País de residência')).toHaveValue('');
  expect(envios).toBe(0);
  await painel.getByLabel('País de residência').fill('Chile');
  await painel.getByRole('button', { name: 'Continuar para contato' }).click();
  await painel.getByRole('button', { name: 'Revisar cadastro' }).click();
  await expect(painel.getByText('L898902C3 · AR', { exact: true })).toBeVisible();
  expect(envios).toBe(0);
  await painel.getByRole('button', { name: 'Só cadastrar' }).click();
  await expect(painel.getByText('Etapa 1 de 4')).toBeVisible();
  expect(envios).toBe(1);
  expect(ocrRequests).toContain('worker.min.js');
  expect(cadastro).toEqual({
    cliente: { nome: 'ANNA ERIKSSON', data_nascimento: '1974-08-12',
      nacionalidade: 'Argentina', pais: 'Chile', email: null, telefone: null },
    pais_emissor: 'AR', passaporte: 'L898902C3',
  });
});
