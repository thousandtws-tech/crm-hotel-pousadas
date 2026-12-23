import { expect, test } from "@playwright/test";

const casos = [
  ["stripe", "pagamento", /Stripe/, "Webhook e teste"],
  ["pagbank", "pagamento", /PagBank/, "Operação"],
  ["mercadopago", "pagamento", /Mercado Pago/, "Eventos de webhook"],
  ["zapi", "comunicacao", /Z-API/, "Sessão WhatsApp"],
  ["infobip", "comunicacao", /Infobip/, "SMS de teste"],
  ["resend", "comunicacao", /Resend/, "Configuração do canal"],
  ["spedy", "fiscal", /Spedy/, "Parametrização fiscal"],
  ["didit", "seguranca", /Didit/, "Verificação de identidade"],
  ["channex", "distribuicao", /Channex/, "Mapeamento de acomodações"],
  ["serpro", "governo", /SERPRO/, "Teste de conexão"],
  ["google", "google", /Google/, "Conectores"],
  ["openai", "ia", /OpenAI/, "Modelos disponíveis"],
  ["anthropic", "ia", /Anthropic/, "Modelos disponíveis"],
  ["xai", "ia", /Grok/, "Consumo dos últimos 30 dias"],
] as const;

const base = {
  ambiente: "producao",
  estado: "ativa",
  habilitado: true,
  nome_conta: null,
  capabilities: {},
  config: {},
  webhook_url: null,
  segredos: { campos: {} },
  ultima_verificacao_em: null,
  verificacao_status: null,
  verificacao_erro: null,
  versao: 1,
  padrao_site: false,
};

test("catálogo abre as 14 integrações com navegação funcional e UX responsiva", async ({
  page,
}, info) => {
  test.setTimeout(120_000);
  const errors: string[] = [];
  page.on("pageerror", (erro) => errors.push(erro.message));
  await page.routeWebSocket("**/socket/**", () => {});
  const atualizacoes: unknown[] = [];
  const catalogo = casos.map(([provedor, categoria]) => ({
    ...base,
    provedor,
    categoria,
  }));
  catalogo.push({
    ...base,
    ambiente: "teste",
    provedor: "spedy",
    categoria: "fiscal",
    config: { fiscal_ambiente: "producao" },
  });
  await page.route("**/api/v1/**", async (route) => {
    const req = route.request();
    const path = new URL(req.url()).pathname.replace("/api/v1", "");
    let json: unknown = { items: [], total: 0 };
    if (path === "/auth/login") {
      json = {
        access_token: "e2e-access",
        refresh_token: "e2e-refresh",
        token_type: "Bearer",
        expira_em: 3600,
        funcionario: {
          id: 1,
          nome: "Admin E2E",
          login: "admin",
          nivel: 1,
          financeiro: true,
          ativo: true,
        },
      };
    } else if (path === "/integracoes") {
      json = catalogo;
    } else if (path === "/integracoes/google/conectores") {
      json = {
        conectado: false,
        conta_email: null,
        conta_nome: null,
        conectado_em: null,
        scopes_concedidos: [],
        api_key_configurada: false,
        client_id_configurado: false,
        conectores: [
          {
            id: "maps",
            nome: "Google Maps",
            grupo: "maps",
            scopes: [],
            implementado: true,
            autorizado: false,
            descricao: "Mapa da pousada.",
          },
        ],
      };
    } else if (/^\/integracoes\/[^/]+\/(producao|teste)$/.test(path)) {
      const [, , provedor, ambiente] = path.split("/");
      const linha = catalogo.find(
        (i) => i.provedor === provedor && i.ambiente === ambiente,
      );
      if (!linha)
        return route.fulfill({
          status: 404,
          json: { message: "Não encontrado" },
        });
      if (req.method() === "PUT") atualizacoes.push(req.postDataJSON());
      json =
        provedor === "zapi"
          ? {
              ...linha,
              config: {
                sessao: { conectado: true, smartphone_conectado: true },
              },
            }
          : provedor === "resend"
            ? { ...linha, segredos: { campos: { api_key: true } } }
            : linha;
    } else if (path.endsWith("/dominios")) {
      json = { dominios: [] };
    } else if (path.endsWith("/eventos") || path.startsWith("/ia/")) {
      json = [];
    } else if (path.endsWith("/opcoes")) {
      json = {
        data: {
          property_id: "pousada-e2e",
          acomodacoes: [],
          mapeamentos: [],
          room_types: [],
          rate_plans: [],
          publicacao_pausada: false,
        },
      };
    } else if (path.startsWith("/distribuicao/")) {
      json = { data: path.endsWith("/resumo") ? null : [] };
    }
    return route.fulfill({ status: 200, json });
  });

  await page.goto("/login");
  await page.locator('[formcontrolname="login"]').fill("admin");
  await page.locator('[formcontrolname="senha"]').fill("senha-sintetica");
  await page.locator('button[type="submit"]').click();
  await expect(page).not.toHaveURL(/\/login/);
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto("/integracoes");
  await expect(page.locator(".card-prov")).toHaveCount(casos.length + 1);
  await expect(page.locator('#provedor-infinitepay')).toBeVisible();
  for (const [provedor, , titulo, secao] of casos) {
    await test.step(provedor, async () => {
      await page
        .locator('.env-linha[href="/integracoes/' + provedor + '/producao"]')
        .click();
      await expect(
        page.getByRole("heading", { level: 1, name: titulo }),
      ).toBeVisible();
      const nav = page.getByRole("navigation", {
        name: "Seções da integração",
      });
      const destino = nav.getByRole("button", { name: secao, exact: true });
      await expect(destino).toBeVisible();
      for (const id of await nav
        .getByRole("button")
        .evaluateAll((botoes) =>
          botoes.map((b) => b.getAttribute("aria-controls")),
        )) {
        await expect(page.locator("#" + id)).toHaveCount(1);
      }
      await destino.focus();
      await page.keyboard.press("Enter");
      const heading = page.getByRole("heading", {
        name: secao,
        exact: true,
        level: 2,
      });
      await expect(heading).toBeFocused();
      await expect(heading).toBeInViewport();
      expect((await heading.boundingBox())?.y).toBeGreaterThanOrEqual(64);

      if (provedor === "serpro") {
        await expect(
          page.getByLabel("CPF do solicitante", { exact: true }),
        ).toHaveAttribute("type", "password");
        await expect(
          page.getByRole("button", { name: "Definir como padrão" }),
        ).toHaveCount(0);
      }
      if (provedor === "resend") {
        const chave = page.getByLabel("API key", { exact: true });
        await page
          .getByRole("button", { name: "Remover API key", exact: true })
          .click();
        await expect(chave).not.toBeEditable();
        await page
          .getByRole("button", {
            name: "Desfazer remoção de API key",
            exact: true,
          })
          .click();
        await expect(chave).toBeEditable();
        await chave.fill("credencial-ficticia-e2e");
        await nav
          .getByRole("button", { name: "Configuração do canal" })
          .click();
        await page
          .getByRole("button", { name: "Salvar configuração", exact: true })
          .click();
        await expect
          .poll(() => atualizacoes[0])
          .toMatchObject({
            segredos: { api_key: "credencial-ficticia-e2e" },
          });
        await expect(page.getByLabel("API key", { exact: true })).toHaveValue(
          "",
        );
      }
      if (provedor === "google") {
        const filtros = page.getByRole("group", {
          name: "Grupos de conectores",
        });
        await expect(
          page.getByText("Nenhum conector disponível neste grupo."),
        ).toBeVisible();
        await filtros.getByRole("button", { name: "Maps" }).click();
        await expect(
          filtros.getByRole("button", { name: "Maps" }),
        ).toHaveAttribute("aria-pressed", "true");
        await expect(
          page.getByText("Google Maps", { exact: true }),
        ).toBeVisible();
      }
      if (provedor === "zapi") {
        if (process.env["INTEGRACOES_CAPTURAS"] === "1") {
          await page
            .getByRole("heading", { level: 1, name: titulo })
            .scrollIntoViewIfNeeded();
          await page.screenshot({
            path: info.outputPath("whatsapp-desktop.png"),
          });
        }
        await page.setViewportSize({ width: 390, height: 844 });
        await nav.getByRole("button", { name: "Sessão WhatsApp" }).click();
        await expect(
          page.getByRole("heading", { name: "Sessão WhatsApp", exact: true }),
        ).toBeFocused();
        expect(
          await page.locator(".pag.workspace").evaluate((el) => el.scrollWidth),
        ).toBeLessThanOrEqual(390);
        if (process.env["INTEGRACOES_CAPTURAS"] === "1") {
          await page
            .getByRole("heading", { level: 1, name: titulo })
            .scrollIntoViewIfNeeded();
          await page.screenshot({
            path: info.outputPath("whatsapp-mobile.png"),
          });
        }
        await page.setViewportSize({ width: 1440, height: 900 });
      }
      await page.getByRole("link", { name: "Voltar para Integrações" }).click();
      await expect(page).toHaveURL(/\/integracoes$/);
    });
  }

  await page.locator('.env-linha[href="/integracoes/spedy/teste"]').click();
  await expect(
    page.getByRole("alert").filter({ hasText: "gera documento fiscal REAL" }),
  ).toBeVisible();
  expect(errors).toEqual([]);
});
