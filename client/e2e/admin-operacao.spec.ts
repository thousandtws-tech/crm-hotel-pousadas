import { expect, test, type Locator, type Page } from "@playwright/test";

async function preparar(page: Page) {
  const gravacoes: Array<{ rota: string; dados: unknown }> = [];
  const funcionarios = [{ id: 2, nome: "Ana Costa" }];
  const manutencao = {
    ordens: [],
    pmoc_itens: ["Limpeza dos filtros", "Inspeção de bandejas"],
  };
  await page.routeWebSocket("**/socket/**", () => {});
  await page.route("**/api/v1/**", (route) => {
    const request = route.request();
    const rota = new URL(request.url()).pathname.replace("/api/v1", "");
    let body: unknown = { items: [], total: 0 };
    if (rota === "/auth/login") {
      body = {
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
    } else if (request.method() === "POST") {
      const dados = request.postDataJSON();
      gravacoes.push({ rota, dados });
      body = {
        id: 12,
        ...dados,
        ...(dados.idfornecedor === 4 ? { fornecedor: "Lavanderia de teste" } : {}),
        status: rota.includes("lavanderia") ? "enviado" : "aberta",
      };
    } else if (rota === "/governanca/lavanderia") {
      body = gravacoes.filter(g => g.rota === rota).map(g => ({
        ...(g.dados as object), id: 12, fornecedor: "Lavanderia de teste",
        qtd_devolvida: 0, qtd_separada: 0, status: "enviado"
      }));
    } else if (rota === "/compras/fornecedores") {
      body = [{ id: 4, nome: "Lavanderia de teste", ativo: true }];
    } else if (rota === "/governanca/painel") {
      body = {
        tarefas: [
          {
            id: 1,
            data: "2026-12-04",
            tipo: "checkout",
            status: "pendente",
            estimado_min: 60,
            origem: "auto",
          },
        ],
        previsao: [],
        lotes: [],
        movs_enxoval: [],
        saldo_enxoval: [],
        funcionarios,
      };
    } else if (rota === "/manutencao/painel") {
      body = manutencao;
    } else if (rota === "/escalas/painel") {
      body = { turnos: [], jornadas: [], violacoes_clt: [], funcionarios };
    } else if (/\/(tarefas|pmoc|turnos|jornadas|validar|eventos)$/.test(rota)) {
      body = [];
    }
    return route.fulfill({ status: 200, json: body });
  });
  await page.goto("/login");
  await page.locator('[formcontrolname="login"]').fill("admin");
  await page.locator('[formcontrolname="senha"]').fill("senha-sintetica");
  await page.locator('button[type="submit"]').click();
  await expect(page).not.toHaveURL(/\/login/);
  return gravacoes;
}

async function conferirPainel(painel: Locator, acao: string, altura: number) {
  await expect(
    painel.getByRole("button", { name: acao, exact: true }),
  ).toBeInViewport();
  await expect
    .poll(async () => {
      const caixa = await painel.boundingBox();
      return caixa ? Math.round(caixa.y + caixa.height) : 0;
    })
    .toBe(altura);
}

test("operação reúne as três áreas e conclui formulários no painel inferior", async ({
  page,
}) => {
  const gravacoes = await preparar(page);
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto("/operacao");
  await expect(page).toHaveURL(/\/operacao\/governanca$/);
  const nav = page.getByRole("navigation", { name: "Áreas de operação" });
  await expect(nav.getByRole("link", { name: "Governança" })).toHaveAttribute(
    "aria-current",
    "page",
  );
  await expect(
    page.getByRole("link", { name: "Operação", exact: true }),
  ).toHaveCount(1);
  const filtros = page.getByRole("group", { name: "Situação das tarefas" });
  await expect(
    filtros.getByRole("button", { name: "1 Pendentes" }),
  ).toBeVisible();
  await filtros.getByRole("button", { name: "0 Concluídas" }).click();
  await expect(page.getByText("Nenhuma tarefa com esse status.")).toBeVisible();
  await filtros.getByRole("button", { name: "1 Todas" }).click();
  await expect(
    page.getByText("Limpeza após saída", { exact: true }),
  ).toBeVisible();
  await page.screenshot({
    path: "capturas-crm/operacao-desktop.png",
    animations: "disabled",
  });

  await page.setViewportSize({ width: 390, height: 780 });
  await page.getByRole("button", { name: "Lavanderia e enxoval" }).click();
  const novoLote = page.getByRole("button", { name: "Registrar envio" });
  await novoLote.click();
  const lote = page.getByRole("dialog", { name: "Novo lote de lavanderia" });
  await conferirPainel(lote, "Registrar envio", 780);
  await page.keyboard.press("Escape");
  await expect(lote).toBeHidden();
  await expect(novoLote).toBeFocused();
  await novoLote.click();
  await lote.getByRole("combobox", { name: "Empresa" }).selectOption({ label: "Lavanderia de teste" });
  await lote.getByLabel("Valor informado para o lote").fill("50,00");
  await lote.getByRole("spinbutton", { name: "Total de peças enviadas" }).fill("8");
  await lote.getByRole("button", { name: "Registrar envio" }).click();
  await expect(lote).toBeHidden();
  await expect(
    page.getByRole("cell", { name: "Lavanderia de teste" }),
  ).toBeVisible();

  await page.getByRole("button", { name: "Registrar movimentação" }).click();
  const enxoval = page.getByRole("dialog", { name: "Movimentação de enxoval" });
  await conferirPainel(enxoval, "Registrar", 780);
  await enxoval.getByRole("textbox", { name: "Peça" }).fill("Toalha");
  await enxoval.getByRole("button", { name: "Registrar", exact: true }).click();
  await expect(enxoval).toBeHidden();

  await nav.getByRole("link", { name: "Manutenção" }).click();
  await expect(page).toHaveURL(/\/operacao\/manutencao$/);
  await page.getByRole("button", { name: "Nova ordem de serviço" }).click();
  const ordem = page.getByRole("dialog", { name: "Nova ordem de serviço" });
  await conferirPainel(ordem, "Abrir ordem", 780);
  await ordem
    .getByRole("textbox", { name: "O que precisa de reparo?" })
    .fill("Torneira vazando");
  await page.screenshot({
    path: "capturas-crm/operacao-ordem-sheet.png",
    animations: "disabled",
  });
  await ordem.getByRole("button", { name: "Abrir ordem" }).click();
  await expect(ordem).toBeHidden();
  await page.getByRole("button", { name: "PMOC", exact: true }).click();
  await page.getByRole("button", { name: "Registrar inspeção" }).click();
  const pmoc = page.getByRole("dialog", { name: "Inspeção PMOC" });
  await conferirPainel(pmoc, "Registrar inspeção", 780);
  await pmoc
    .getByRole("textbox", { name: "Responsável técnico" })
    .fill("Ana Costa");
  await pmoc.getByRole("button", { name: "Registrar inspeção" }).click();
  await expect(pmoc).toBeHidden();
  await expect
    .poll(() => page.evaluate(() => document.documentElement.scrollWidth))
    .toBe(390);

  await page.setViewportSize({ width: 320, height: 720 });
  await nav.getByRole("link", { name: "Escalas" }).click();
  await expect(page).toHaveURL(/\/operacao\/escalas$/);
  const grade = page.getByRole("region", { name: "Turnos no período" });
  await expect(grade.getByText("Nenhum turno neste período")).toBeVisible();
  await expect(grade.getByRole("table")).toHaveCount(0);
  const fim = grade.getByLabel("Fim do período");
  const dataFinal = await fim.inputValue();
  await fim.fill("2000-01-01");
  await expect(grade.getByText(/A data final deve ser igual ou posterior/)).toBeVisible();
  await fim.fill(dataFinal);
  await grade.getByRole("button", { name: "Nova jornada" }).click();
  const jornada = page.getByRole("dialog", { name: "Nova jornada" });
  await conferirPainel(jornada, "Salvar e gerar turnos", 720);
  await jornada
    .getByRole("combobox", { name: "Funcionário" })
    .selectOption({ label: "Ana Costa" });
  await jornada.getByRole("button", { name: "Salvar e gerar turnos" }).click();
  await expect(jornada).toBeHidden();
  await expect
    .poll(() => page.evaluate(() => document.documentElement.scrollWidth))
    .toBe(320);
  await page.getByRole("button", { name: "Conformidade CLT" }).click();
  await expect(page.getByRole("button", { name: "Validar CLT" })).toBeVisible();
  await expect(page.getByText("Nenhuma pendência encontrada nas verificações deste período.")).toBeVisible();
  expect(gravacoes.map(({ rota }) => rota)).toEqual([
    "/governanca/lavanderia",
    "/governanca/enxoval",
    "/manutencao/ordens",
    "/manutencao/pmoc",
    "/escalas/jornadas",
  ]);
});
