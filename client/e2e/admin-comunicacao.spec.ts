import { expect, test, type Page } from "@playwright/test";

const API = "**/api/v1";

const DASH = {
  total: 12,
  respondidas: 9,
  taxa_resposta: 0.75,
  media_geral: 4.3,
  media_limpeza: 4.6,
  media_atendimento: 4.8,
  media_custo: 3.9,
  media_localizacao: 4.7,
  nps: 62,
  plataformas: {},
};

const AVALIACOES = [
  {
    id: 1,
    idreserva: 42,
    plataforma: "booking",
    nota_geral: 5,
    nota_limpeza: 5,
    nota_atendimento: 5,
    nota_custo: 4,
    nota_localizacao: 5,
    nps: 10,
    comentario: "Estadia perfeita.",
    resposta: null,
    status: "respondida",
    criado_em: "2025-02-01T10:00:00Z",
  },
  {
    id: 2,
    idreserva: 38,
    plataforma: "google",
    nota_geral: 1,
    nota_limpeza: 2,
    nota_atendimento: 1,
    nota_custo: 2,
    nota_localizacao: 3,
    nps: 2,
    comentario: "Quarto com cheiro de mofo.",
    resposta: "Lamentamos a experiência.",
    status: "respondida",
    criado_em: "2025-01-28T10:00:00Z",
  },
];

const FILA = [
  {
    id: 1,
    canal: "whatsapp",
    destino: "+55 48 99999-0001",
    template: "checkout_review",
    payload: {},
    idreserva: 42,
    tentativas: 1,
    ultimo_erro: null,
    status: "enviado",
    agendado_para: "2025-02-01T10:00:00Z",
    criado_em: "2025-02-01T10:00:00Z",
    enviado_em: "2025-02-01T10:01:00Z",
  },
  {
    id: 2,
    canal: "email",
    destino: "ana@exemplo.com",
    template: "pre_checkin",
    payload: {},
    idreserva: null,
    tentativas: 0,
    ultimo_erro: null,
    status: "pendente",
    agendado_para: "2025-02-02T10:00:00Z",
    criado_em: "2025-02-01T11:00:00Z",
    enviado_em: null,
  },
];

const MATRIZ = [
  { evento: "reserva_criada", canal: "inbox", papel: 3, ativo: true },
  { evento: "reserva_criada", canal: "push", papel: 1, ativo: true },
  { evento: "reserva_criada", canal: "push", papel: 2, ativo: false },
  { evento: "falha_pagamento", canal: "email", papel: 1, ativo: true },
];

const LGPD = [
  {
    id: 7,
    idcliente: 11,
    idreserva: null,
    tipo: "acesso",
    detalhe: "Gostaria de cópia dos meus dados.",
    canal: "portal",
    status: "aberta",
    resposta: null,
    respondida_em: null,
    respondida_por: null,
    criado_em: "2025-02-01T09:00:00Z",
    atualizado_em: "2025-02-01T09:00:00Z",
  },
];

const ATENDIMENTOS = [
  {
    id: 3,
    protocolo: "ATD-2025-0003",
    origem: "whatsapp",
    setor: "recepcao",
    prioridade: "urgente",
    status: "aberto",
    telefone: "+55 48 98888-0002",
    idreserva: 42,
    idcliente: 11,
    assunto: "Toalhas extras",
    ultima_msg: "Podem subir toalhas?",
    motivo: null,
    idfuncionario: null,
    prazo_aceite: "2030-01-01T00:00:00Z",
    criado_em: "2025-02-01T12:00:00Z",
    atribuido_em: null,
    escalado_em: null,
    resolvido_em: null,
    tags: [],
  },
  {
    id: 4,
    protocolo: "ATD-2025-0004",
    origem: "whatsapp",
    setor: "governanca",
    prioridade: "normal",
    status: "aberto",
    telefone: null,
    idreserva: 43,
    assunto: "Horário da limpeza",
    ultima_msg: "A limpeza pode ser depois do almoço?",
    prazo_aceite: "2029-01-01T00:00:00Z",
    criado_em: "2025-02-01T11:00:00Z",
    tags: [],
  },
];

async function mockAdminApi(page: Page): Promise<void> {
  const atendimentos = ATENDIMENTOS.map((a) => ({ ...a }));
  const notas = [
    {
      id: 1,
      texto: "Pedido recebido pela recepção.",
      funcionario_nome: "Ana Costa",
      criado_em: "2025-02-01T12:05:00Z",
    },
  ];
  await page.route(`${API}/auth/login`, (route) =>
    route.fulfill({
      status: 200,
      contentType: "application/json",
      body: JSON.stringify({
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
      }),
    }),
  );

  await page.route(`${API}/**`, (route) => {
    const url = route.request().url();
    if (url.includes("/auth/login")) return route.fallback();
    let body: unknown;
    if (url.includes("/comunicacao/painel"))
      body = {
        avaliacoes_dash: DASH,
        avaliacoes: AVALIACOES,
        fila: FILA,
        matriz: MATRIZ,
        lgpd: LGPD,
        atendimentos: atendimentos.filter((a) => a.status === "aberto"),
      };
    else if (url.includes("/avaliacoes/dashboard")) body = DASH;
    else if (url.includes("/avaliacoes")) body = AVALIACOES;
    else if (url.includes("/comunicacao/fila")) body = FILA;
    else if (url.includes("/comunicacao/matriz")) body = MATRIZ;
    else if (url.includes("/lgpd/solicitacoes")) body = LGPD;
    else if (url.includes("/atendimentos/relatorio"))
      body = {
        total: 1,
        escalados: 0,
        atribuidos: 1,
        dentro_sla: 1,
        tempo_aceite_min: 5,
        tempo_resolucao_min: 40,
        por_setor: [{ rotulo: "recepcao", total: 1 }],
        por_origem: [{ rotulo: "whatsapp", total: 1 }],
      };
    else if (url.includes("/atendimentos/3/notas")) {
      if (route.request().method() === "POST") {
        const nota = {
          id: notas.length + 1,
          texto: route.request().postDataJSON().texto,
          funcionario_nome: "Admin E2E",
          criado_em: "2025-02-01T12:06:00Z",
        };
        notas.push(nota);
        body = nota;
      } else body = notas;
    } else if (url.includes("/atendimentos/3/mensagens")) body = {};
    else if (url.includes("/atendimentos/3/aceitar")) {
      atendimentos[0].status = "em_atendimento";
      body = atendimentos[0];
    } else if (url.includes("/atendimentos/3/resolver")) {
      atendimentos[0].status = "resolvido";
      body = atendimentos[0];
    } else if (url.includes("/atendimentos/3/transferir")) {
      atendimentos[0].setor = route.request().postDataJSON().setor;
      body = atendimentos[0];
    } else if (url.includes("/atendimentos"))
      body = atendimentos.filter(
        (a) =>
          a.status === (new URL(url).searchParams.get("status") || "aberto"),
      );
    else if (url.includes("/comunicacao/respostas-rapidas"))
      body = [
        {
          id: 1,
          atalho: "obrigado",
          titulo: "Agradecimento",
          texto: "Agradecemos o contato.",
          ativo: true,
          ordem: 1,
        },
      ];
    else if (url.includes("/fnrh/transmissoes")) body = [];
    else if (url.includes("/push/")) body = {};
    else if (url.includes("/dashboard"))
      body = {
        cards: {
          total_acomodacoes: 1,
          acomodacoes_disponiveis: 1,
          acomodacoes_ocupadas: 0,
          hospedes_atuais: 0,
          checkins_hoje: 0,
          checkouts_hoje: 0,
          checkins_pendentes_hoje: 0,
          checkouts_pendentes_hoje: 0,
        },
        checkins_pendentes: [],
        checkouts_pendentes: [],
        ultimas_reservas: [],
        acomodacoes_disponiveis: [],
        acomodacoes_ocupadas: [],
      };
    else if (url.includes("/series/") || url.includes("/eventos")) body = [];
    else if (url.includes("/resumo")) body = {};
    else body = { items: [], total: 0 };
    return route.fulfill({
      status: 200,
      contentType: "application/json",
      body: JSON.stringify(body),
    });
  });
}

test.use({ viewport: { width: 1920, height: 1080 } });

test("central de comunicação prioriza protocolos e mantém as áreas administrativas", async ({
  page,
}) => {
  await mockAdminApi(page);
  await page.routeWebSocket("**/socket/**", () => {});
  await page.goto("/login");
  await page.locator('[formcontrolname="login"]').fill("admin");
  await page.locator('[formcontrolname="senha"]').fill("senha-sintetica");
  await page.locator('button[type="submit"]').click();
  await expect(page).not.toHaveURL(/\/login/);

  await page.goto("/comunicacao");
  const nav = page.getByRole("navigation", { name: "Seções de comunicação" });
  const fila = page.getByRole("region", { name: "Fila de atendimento" });
  const detalhe = page.getByRole("region", { name: "Detalhes do atendimento" });
  await expect(
    nav.getByRole("button", { name: "Atendimento" }),
  ).toHaveAttribute("aria-pressed", "true");
  await expect(fila.getByRole("listitem").first()).toContainText(
    "Toalhas extras",
  );
  await expect(fila.getByRole("listitem").first()).toContainText("Urgente");
  const busca = fila.getByRole("searchbox");
  await busca.fill("horario");
  await expect(fila.getByRole("listitem")).toHaveCount(1);
  await expect(fila.getByRole("listitem").first()).toContainText(
    "Horário da limpeza",
  );
  await busca.fill("");
  await fila
    .getByRole("combobox", { name: "Setor" })
    .selectOption("governanca");
  await expect(fila.getByRole("listitem")).toHaveCount(1);
  await fila.getByRole("combobox", { name: "Setor" }).selectOption("");

  await fila.getByRole("button", { name: /Toalhas extras/ }).click();
  await expect(
    detalhe.getByRole("heading", { name: "Toalhas extras" }),
  ).toBeFocused();
  await expect(
    detalhe.getByRole("link", { name: "Abrir reserva #42" }),
  ).toHaveAttribute("href", "/reservas/42");
  await expect(
    detalhe.getByText("Podem subir toalhas?", { exact: true }),
  ).toBeVisible();
  const nota = detalhe.getByRole("combobox", { name: "Nota interna" });
  await nota.fill("/obrigado");
  await expect(
    detalhe.getByRole("option", { name: /Agradecimento/ }),
  ).toBeVisible();
  await nota.press("Enter");
  await expect(nota).toHaveValue("Agradecemos o contato. ");
  await detalhe.getByRole("button", { name: "Salvar nota" }).click();
  await expect(
    detalhe.getByText("Agradecemos o contato.", { exact: true }),
  ).toBeVisible();
  await detalhe.getByRole("button", { name: "Assumir atendimento" }).click();
  await expect(detalhe.locator(".st")).toHaveText("Em atendimento");

  await detalhe
    .getByRole("combobox", { name: "Transferir para" })
    .selectOption("governanca");
  await expect(detalhe.locator(".protocolo-contexto")).toContainText(
    "Governança",
  );
  await page.screenshot({
    path: "capturas-crm/comunicacao-atendimento-desktop.png",
    animations: "disabled",
  });

  await page.setViewportSize({ width: 390, height: 844 });
  await expect(fila).toBeHidden();
  await detalhe.getByRole("button", { name: "Agendar WhatsApp" }).click();
  await detalhe
    .getByRole("combobox", { name: "Mensagem para o hóspede" })
    .fill("As toalhas foram separadas.");
  await detalhe.getByLabel("Enviar em").fill("2099-02-01T15:00");
  const requisicao = page.waitForRequest(
    (r) =>
      r.url().endsWith("/atendimentos/3/mensagens") && r.method() === "POST",
  );
  await detalhe.getByRole("button", { name: "Agendar envio" }).click();
  expect((await requisicao).postDataJSON()).toMatchObject({
    texto: "As toalhas foram separadas.",
  });
  await expect(
    detalhe.getByRole("combobox", { name: "Mensagem para o hóspede" }),
  ).toHaveValue("");
  await detalhe.getByRole("button", { name: "Nota interna" }).click();
  await page.screenshot({
    path: "capturas-crm/comunicacao-atendimento-mobile.png",
    animations: "disabled",
  });
  await detalhe.getByRole("button", { name: "Marcar como resolvido" }).click();
  await expect(detalhe.locator(".st")).toHaveText("Resolvido");
  await detalhe.getByRole("button", { name: "Voltar à fila" }).click();
  await expect(busca).toBeFocused();
  await expect(
    fila.getByRole("button", { name: /Toalhas extras/ }),
  ).toHaveCount(0);

  await page.setViewportSize({ width: 1440, height: 900 });
  const abrirOutraAba = async (nome: string) => {
    await nav
      .getByRole("button", {
        name: /Mais opções|Regras de alertas|Privacidade \(LGPD\)|Respostas rápidas|FNRH/,
      })
      .click();
    await page.getByRole("menuitem", { name: nome }).click();
  };
  await nav.getByRole("button", { name: "Avaliações" }).click();
  await expect(page.locator("#tour-nps")).toContainText("62");
  await expect(
    page.getByText("Quarto com cheiro de mofo.", { exact: true }),
  ).toBeVisible();
  await page.getByRole("button", { name: "Responder", exact: true }).click();
  await expect(
    page.getByRole("dialog", { name: /Responder avaliação/ }),
  ).toBeVisible();
  await page.keyboard.press("Escape");
  await nav.getByRole("button", { name: "Envios" }).click();
  await expect(page.locator(".bloco .ag-row")).toHaveCount(2);
  await nav.getByRole("button", { name: "Relatório", exact: true }).click();
  await expect(
    page.getByRole("heading", { name: "Relatório de atendimento" }),
  ).toBeVisible();
  await expect(page.getByText("100%", { exact: true })).toBeVisible();

  await abrirOutraAba("Regras de alertas");
  await expect(page.locator('.bloco input[type="checkbox"]')).toHaveCount(24);
  await abrirOutraAba("Privacidade (LGPD)");
  await page.getByRole("button", { name: "Responder", exact: true }).click();
  const privacidade = page.getByRole("dialog", { name: /Solicitação #7/ });
  await expect(privacidade).toBeVisible();
  await expect(
    privacidade.getByRole("combobox", { name: "Resposta ao titular" }),
  ).toBeVisible();
  await privacidade.getByRole("button", { name: "Cancelar" }).click();
  await expect(privacidade).toBeHidden();
  await abrirOutraAba("Respostas rápidas");
  await page.getByRole("button", { name: "Nova resposta" }).click();
  const respostaRapida = page.getByRole("dialog", {
    name: "Nova resposta rápida",
  });
  await expect(respostaRapida).toBeVisible();
  await respostaRapida.getByRole("button", { name: "Cancelar" }).click();
  await abrirOutraAba("FNRH / SERPRO");
  await expect(
    page.getByRole("heading", { name: /Transmissões FNRH/ }),
  ).toBeVisible();
  await page.setViewportSize({ width: 320, height: 800 });
  await nav.getByRole("button", { name: "Atendimento" }).click();
  await expect(fila).toBeVisible();
  await expect
    .poll(() => page.evaluate(() => document.documentElement.scrollWidth))
    .toBe(320);
});
