
import { expect, test, type Page } from '@playwright/test';

const when = '2026-12-07T18:00:00Z';
const guestThread = { id: 4, idfuncionario: 1, titulo: 'Ocupação amanhã', provedor: 'openai', modelo: 'gpt-teste', origem: 'chat', ativa: true, criado_em: when, atualizado_em: when };
const agent = { id: 7, nome: 'Assistente de recepção', descricao: 'Acompanha o turno.', provedor: 'openai', modelo: 'gpt-teste', ativo: true, versao: 2, objetivo: '', instrucoes: '', ferramentas: [], politica_aprovacao: 'leitura_livre', limites: {} };
const authHeaders = { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*', 'access-control-allow-methods': 'GET, POST, OPTIONS' };

async function setup(page: Page, options: { agent?: boolean; admin?: boolean } = {}) {
  const sends: Array<{ mensagem: string; idconversa?: number }> = [];
  await page.routeWebSocket('**/*', () => {});
  await page.route('**/*', async (route) => {
    const u = new URL(route.request().url());
    if (!u.pathname.startsWith('/api/v1/')) {
      if ((u.hostname === '127.0.0.1' || u.hostname === 'localhost') && !u.pathname.startsWith('/maria') && route.request().method() === 'GET') return route.continue();
      return route.abort();
    }
    if (route.request().method() === 'OPTIONS') return route.fulfill({ status: 204, headers: authHeaders });
    const p = u.pathname.slice('/api/v1'.length);
    const user = { id: 1, nome: 'Admin QA', login: 'admin', nivel: options.admin === false ? 2 : 1, financeiro: false, ativo: true };
    let body: unknown = { items: [], total: 0 };
    if (p === '/auth/login' || p === '/auth/refresh') body = { access_token: 'e2e-access', refresh_token: 'e2e-refresh', token_type: 'Bearer', expira_em: 3600, funcionario: user };
    if (p === '/auth/me') body = user;
    if (p === '/ia/agentes') body = options.agent === false ? [] : [agent];
    if (p === '/ia/conversas') body = [guestThread];
    if (p === '/ia/conversas/4/mensagens') body = [{ id: 6, idconversa: 4, papel: 'user', conteudo: 'Qual é a ocupação?', tool_call: null, tokens: null, criado_em: when }, { id: 8, idconversa: 4, papel: 'assistant', conteudo: '**Consulta de teste.**\n\n' + '\x60\x60\x60ts\nconst teste = true;\n\x60\x60\x60', tool_call: null, tokens: null, criado_em: when }];
    if (p === '/ia/conversas/5/mensagens') body = [{ id: 9, idconversa: 5, papel: 'user', conteudo: sends[0]?.mensagem, tool_call: null, tokens: null, criado_em: when }];
    if (p === '/ia/tools' || p === '/ia/automacoes' || p === '/ia/conhecimento' || p === '/ia/aprovacoes') body = [];
    if (p === '/ia/agentes/7/executar_stream') {
      sends.push(route.request().postDataJSON());
      const view = { execucao: { id: 21, idconversa: 5, status: 'aguardando_aprovacao', passos: 1, prompt_tokens: 2, completion_tokens: 3 }, tool_calls: [], aprovacao_pendente: 32 };
      return route.fulfill({ status: 200, headers: authHeaders, contentType: 'text/event-stream', body: 'data: '+JSON.stringify({tipo:'final',view})+'\n\n' });
    }
    return route.fulfill({json:body, headers:authHeaders});
  });
  await page.goto('/login');
  await page.locator('input[formcontrolname="login"]').fill('admin');
  await page.locator('input[formcontrolname="senha"]').fill('senha-sintetica');
  await page.locator('button[type="submit"]').click();
  await expect(page).not.toHaveURL(/\/login/);
  return sends;
}

test('Chat IA aparece no menu, filtra histórico e preserva aprovação na conversa', async ({page}) => {
  const sends=await setup(page);
  await page.getByRole('link',{name:'Chat IA',exact:true}).click();
  await expect(page).toHaveURL(/\/ia$/);
  await expect(page.getByRole('heading',{name:'Como posso ajudar?'})).toBeVisible();
  if (process.env.CHAT_QA_SCREENSHOTS) await page.screenshot({path:test.info().outputPath('desktop.png')});
  const history=page.getByRole('list',{name:'Conversas recentes'});
  await page.getByRole('searchbox',{name:'Buscar conversa'}).fill('ocupacao');
  await history.getByRole('button',{name:/Ocupação amanhã/}).click();
  await expect(page.getByText('Consulta de teste.',{exact:true})).toBeVisible();
  await page.getByRole('button',{name:'Nova conversa',exact:true}).click();
  await page.getByRole('button',{name:'Tem quarto livre para amanhã?',exact:true}).click();
  await expect(page.getByRole('textbox',{name:'Mensagem para o agente'})).toHaveValue('Tem quarto livre para amanhã?');
  expect(sends).toHaveLength(0);
  await page.getByRole('button',{name:'Enviar mensagem',exact:true}).click();
  await expect.poll(() => sends.length).toBe(1);
  await expect(page.getByText('O agente precisa da sua aprovação para continuar.')).toBeVisible();
  const revisar = page.getByRole('button',{name:'Revisar ação',exact:true});
  await revisar.click();
  const revisao = page.getByRole('dialog',{name:'Revisar ação',exact:true});
  await expect(revisao.getByRole('button',{name:'Aprovar ação',exact:true})).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(revisao).toBeHidden();
  await expect(revisar).toBeFocused();
  await expect(page.getByRole('button',{name:'Enviar mensagem',exact:true})).toBeDisabled();
  expect(sends).toHaveLength(1);
});

test('Chat IA no celular oferece histórico e configuração quando não há agentes', async ({page}) => {
  await page.setViewportSize({width:390,height:844});
  await setup(page,{agent:false});
  await page.goto('/ia');
  await expect(page.getByRole('heading',{name:'Configure seu primeiro assistente'})).toBeVisible();
  if (process.env.CHAT_QA_SCREENSHOTS) await page.screenshot({path:test.info().outputPath('mobile.png')});
  const toggle=page.getByRole('button',{name:'Histórico de conversas',exact:true});
  await toggle.click();
  const historico = page.getByRole('dialog',{name:'Histórico de conversas',exact:true});
  await expect(historico.getByRole('searchbox',{name:'Buscar conversa'})).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(historico).toBeHidden();
  await expect(toggle).toBeFocused();
  await page.getByRole('button',{name:'Configurar agente',exact:true}).click();
  const gestao = page.getByRole('dialog',{name:'Gerenciar IA',exact:true});
  await expect(gestao.getByRole('button',{name:'Agentes',exact:true})).toHaveAttribute('aria-pressed','true');
  await expect(gestao.getByRole('heading',{name:'Novo agente'})).toBeVisible();
});

test('Chat IA permanece restrito à administração', async ({page}) => {
  await setup(page,{admin:false});
  await expect(page.getByRole('link',{name:'Chat IA',exact:true})).toHaveCount(0);
  await page.goto('/ia');
  await expect(page).not.toHaveURL(/\/ia$/);
});

test('Selecionar assistente e abrir gestão não perde o rascunho', async ({page}) => {
  await setup(page);
  await page.goto('/ia');
  const composer = page.getByRole('textbox',{name:'Mensagem para o agente'});
  await expect(composer).toBeEditable();
  await composer.fill('Meu rascunho de teste');
  const escolher = page.getByRole('button',{name:'Escolher assistente',exact:true});
  await escolher.click();
  const assistentes = page.getByRole('dialog',{name:'Escolher assistente',exact:true});
  const agente = assistentes.getByRole('button',{name:/Assistente de recepção/});
  await expect(agente).toHaveAttribute('aria-pressed','true');
  await agente.click();
  await expect(assistentes).toBeHidden();
  await expect(escolher).toBeFocused();
  await expect(composer).toHaveValue('Meu rascunho de teste');
  await page.getByRole('button',{name:'Gerenciar IA',exact:true}).click();
  const gestao = page.getByRole('dialog',{name:'Gerenciar IA',exact:true});
  await gestao.getByRole('button',{name:'Conhecimento',exact:true}).click();
  await expect(gestao.getByRole('button',{name:'Conhecimento',exact:true})).toHaveAttribute('aria-pressed','true');
  await gestao.getByRole('button',{name:'Fechar gestão',exact:true}).click();
  await expect(gestao).toBeHidden();
  await expect(composer).toHaveValue('Meu rascunho de teste');
});

test('Recolher e reabrir o histórico mantém a conversa e o rascunho', async ({ page }) => {
  await setup(page);
  await page.goto('/ia');
  const history = page.getByRole('list', { name: 'Conversas recentes' });
  await history.getByRole('button', { name: /Ocupação amanhã/ }).click();
  const composer = page.getByRole('textbox', { name: 'Mensagem para o agente' });
  await composer.fill('Pergunta de acompanhamento');

  await page.getByRole('button', { name: 'Recolher histórico' }).click();
  await expect(history).toBeHidden();
  const expand = page.getByRole('button', { name: 'Expandir histórico' });
  await expect(expand).toHaveAttribute('aria-expanded', 'false');
  await expect(expand).toBeFocused();
  await expect(page.getByText('Consulta de teste.', { exact: true })).toBeVisible();
  await expect(composer).toHaveValue('Pergunta de acompanhamento');

  await expand.click();
  await expect(history.getByRole('button', { name: /Ocupação amanhã/ })).toHaveAttribute('aria-current', 'true');
  await expect(composer).toHaveValue('Pergunta de acompanhamento');
});

test('O campo acompanha a digitação e Markdown mantém a resposta legível', async ({page}) => {
  await setup(page);
  await page.goto('/ia');
  const campo=page.getByRole('textbox',{name:'Mensagem para o agente'});
  await expect(campo).toBeEditable();
  await expect.poll(() => campo.evaluate(el => el.getBoundingClientRect().height)).toBeGreaterThanOrEqual(40);
  const inicial=await campo.evaluate(el => el.getBoundingClientRect().height);
  await campo.fill(Array.from({length:14}, (_, i)=>'Linha '+i).join('\n'));
  await expect.poll(() => campo.evaluate(el => el.getBoundingClientRect().height)).toBeGreaterThan(inicial+10);
  await expect.poll(() => campo.evaluate(el => el.getBoundingClientRect().height)).toBeLessThanOrEqual(149);
  await campo.fill('');
  await expect.poll(() => campo.evaluate(el => el.getBoundingClientRect().height)).toBe(inicial);
  await page.getByRole('list',{name:'Conversas recentes'}).getByRole('button',{name:/Ocupação amanhã/}).click();
  await expect(page.locator('ai-response strong')).toHaveText('Consulta de teste.');
  await expect(page.getByRole('button',{name:'Copiar resposta'})).toBeVisible();
});
test('As ações completas do kit usam rascunho, avaliação local e código', async ({page, context}) => {
  await context.grantPermissions(['clipboard-read', 'clipboard-write']);
  const sends=await setup(page);
  await page.goto('/ia');
  await page.getByRole('list',{name:'Conversas recentes'}).getByRole('button',{name:/Ocupação amanhã/}).click();
  await expect(page.locator('ai-code-block code')).toHaveText('const teste = true;');
  await page.getByRole('button',{name:'Copiar código'}).click();
  expect(await page.evaluate(() => navigator.clipboard.readText())).toBe('const teste = true;');
  const up=page.getByRole('button',{name:'Resposta útil',exact:true});
  await up.click();
  await expect(up).toHaveAttribute('aria-pressed','true');
  await up.click();
  await expect(up).toHaveAttribute('aria-pressed','false');
  await page.locator('input[type=file]').setInputFiles({name:'notas.txt', mimeType:'text/plain', buffer:Buffer.from('Texto para revisar')});
  await expect(page.locator('ai-attachment-card')).toContainText('notas.txt');
  const editor=page.getByRole('textbox',{name:'Mensagem para o agente'});
  await expect(editor).toHaveValue('');
  await page.getByRole('button',{name:'Inserir no rascunho'}).click();
  await expect(editor).toHaveValue('Texto para revisar');
  expect(sends).toHaveLength(0);
});
test('Editar e preparar nova tentativa não reenviam ações do histórico', async ({page}) => {
  const sends=await setup(page);
  await page.goto('/ia');
  await page.getByRole('list',{name:'Conversas recentes'}).getByRole('button',{name:/Ocupação amanhã/}).click();
  const editor=page.getByRole('textbox',{name:'Mensagem para o agente'});
  await page.getByRole('button',{name:'Preparar nova tentativa'}).click();
  await expect(editor).toHaveValue('Qual é a ocupação?');
  await expect(editor).toBeFocused();
  await expect(page.getByRole('button',{name:'Editar como novo rascunho'})).toBeDisabled();
  await editor.clear();
  await page.getByRole('button',{name:'Editar como novo rascunho'}).click();
  await expect(editor).toHaveValue('Qual é a ocupação?');
  expect(sends).toHaveLength(0);
});
test('Gerenciar IA reutiliza cartões de agente e preserva o rascunho no celular', async ({page}) => {
  await page.setViewportSize({width:390,height:844});
  const sends=await setup(page);
  await page.goto('/ia');
  const editor=page.getByRole('textbox',{name:'Mensagem para o agente'});
  if (process.env.CHAT_QA_SCREENSHOTS) {
    await expect(page.getByRole('button', { name: 'Tem quarto livre para amanhã?' })).toBeVisible();
    await page.screenshot({ path: test.info().outputPath('chat-mobile.png') });
  }
  await editor.fill('Rascunho preservado');
  const open=page.getByRole('button',{name:'Gerenciar IA',exact:true});
  await open.click();
  const sheet=page.getByRole('dialog',{name:'Gerenciar IA',exact:true});
  const card=sheet.getByRole('article',{name:'Assistente de recepção'});
  await expect(card.getByText('Ativo',{exact:true})).toBeVisible();
  await expect(card.getByText('OpenAI',{exact:false})).toBeVisible();
  await expect(card.getByRole('button',{name:'Desabilitar',exact:true})).toBeVisible();
  await card.getByRole('button',{name:'Editar',exact:true}).click();
  await expect(sheet.getByRole('heading',{name:'Editar agente'})).toBeVisible();
  await expect(sheet.getByRole('textbox',{name:'Nome',exact:true})).toHaveValue('Assistente de recepção');
  await sheet.getByRole('button',{name:'Conhecimento',exact:true}).click();
  await expect(sheet.getByRole('button',{name:'Conhecimento',exact:true})).toHaveAttribute('aria-pressed','true');
  await sheet.getByRole('button',{name:'Agentes',exact:true}).click();
  await expect(card).toBeVisible();
  if(process.env.CHAT_QA_SCREENSHOTS) await sheet.screenshot({path:test.info().outputPath('gestao-mobile.png')});
  await page.keyboard.press('Escape');
  await expect(open).toBeFocused();
  await expect(editor).toHaveValue('Rascunho preservado');
  expect(sends).toHaveLength(0);
});
