import { inject } from '@angular/core';
import { Router, Routes } from '@angular/router';
import { authGuard, adminGuard, financeiroGuard, contadorGuard, crmGuard, guestGuard } from '@core/guards/auth.guard';
import { verificacaoGuard } from '@core/guards/verificacao.guard';
import { ShellComponent } from './layout/shell.component';

export const routes: Routes = [
  {
    path: 'login',
    canActivate: [guestGuard],
    loadComponent: () => import('./features/auth/login.component').then((m) => m.LoginComponent),
  },
  {
    // Portão de identidade — autenticado mas fora do shell (sem menu),
    // senão o verificacaoGuard criaria um loop de redirecionamento.
    path: 'verificacao',
    canActivate: [authGuard],
    loadComponent: () =>
      import('./features/verificacao/verificacao-pendente.component').then(
        (m) => m.VerificacaoPendenteComponent,
      ),
  },

  {
    path: 'contabilidade',
    canActivate: [authGuard, contadorGuard, verificacaoGuard],
    loadComponent: () =>
      import('./features/contabilidade/contabilidade.component').then((m) => m.ContabilidadeComponent),
  },
  {
    path: '',
    component: ShellComponent,
    canActivate: [authGuard, crmGuard, verificacaoGuard],
    canActivateChild: [crmGuard],
    children: [
      { path: '', pathMatch: 'full', redirectTo: 'dashboard' },
      {
        path: 'dashboard',
        loadComponent: () =>
          import('./features/dashboard/dashboard.component').then((m) => m.DashboardComponent),
      },
      {
        path: 'recepcao/hospedes-internacionais',
        loadComponent: () =>
          import('./features/recepcao/internacionais/internacionais.component').then((m) => m.InternacionaisComponent),
      },
      {
        path: 'recepcao',
        data: { preload: true },
        loadComponent: () =>
          import('./features/recepcao/recepcao.component').then((m) => m.RecepcaoComponent),
        children: [
          {
            // Detalhe embutido na recepção — a operação não sai do front desk.
            path: 'reserva/:id',
            data: { emPainel: true },
            loadComponent: () =>
              import('./features/reservas/reserva-detail.component').then(
                (m) => m.ReservaDetailComponent,
              ),
          },
          {
            // Orçamento embutido — cotação de hospedagem sem sair do front desk.
            path: 'orcamento',
            data: { emPainel: true },
            loadComponent: () =>
              import('./features/orcamentos/orcamentos.component').then(
                (m) => m.OrcamentosComponent,
              ),
          },
        ],
      },
      {
        // Orçamentos vivem na recepção — links antigos caem no painel.
        path: 'orcamentos',
        redirectTo: 'recepcao/orcamento',
      },
      {
        path: 'reservas',
        data: { preload: true },
        loadComponent: () =>
          import('./features/reservas/reservas.component').then((m) => m.ReservasComponent),
      },
      {
        path: 'operadoras',
        loadComponent: () =>
          import('./features/operadoras/operadoras.component').then((m) => m.OperadorasComponent),
      },
      {
        path: 'contratos',
        loadComponent: () =>
          import('./features/contratos/contratos.component').then((m) => m.ContratosComponent),
      },
      {
        // Links antigos de notificações, financeiro e Dashboard abrem o
        // mesmo painel da Recepção, com destino previsível ao fechar.
        path: 'reservas/:id',
        pathMatch: 'full',
        redirectTo: ({ params, queryParams, fragment }) =>
          inject(Router).createUrlTree(['/recepcao', 'reserva', params['id']], {
            queryParams,
            fragment: fragment ?? undefined,
          }),
      },
      {
        path: 'clientes',
        data: { preload: true },
        loadComponent: () =>
          import('./modules/clientes/clientes.component').then((m) => m.ClientesComponent),
      },
      {
        path: 'acomodacoes',
        loadComponent: () =>
          import('./features/acomodacoes/acomodacoes.component').then(
            (m) => m.AcomodacoesComponent,
          ),
      },
      {
        path: 'suprimentos',
        loadComponent: () =>
          import('./features/suprimentos/suprimentos.component').then((m) => m.SuprimentosComponent),
        children: [
          {
            path: '',
            pathMatch: 'full',
            loadComponent: () =>
              import('./features/suprimentos/suprimentos-painel.component').then(
                (m) => m.SuprimentosPainelComponent,
              ),
          },
          {
            path: 'quartos',
            loadComponent: () =>
              import('./features/suprimentos/estoque-quarto.component').then(
                (m) => m.EstoqueQuartoComponent,
              ),
          },
          {
            path: 'estoque',
            loadComponent: () =>
              import('./features/estoque/estoque.component').then((m) => m.EstoqueComponent),
          },
          {
            path: 'insumos',
            loadComponent: () =>
              import('./features/estoque/insumos.component').then((m) => m.InsumosComponent),
          },
          {
            path: 'compras',
            loadComponent: () =>
              import('./features/compras/compras.component').then((m) => m.ComprasComponent),
          },
        ],
      },
      { path: 'estoque', pathMatch: 'full', redirectTo: 'suprimentos/estoque' },
      { path: 'insumos', pathMatch: 'full', redirectTo: 'suprimentos/insumos' },
      { path: 'compras', pathMatch: 'full', redirectTo: 'suprimentos/compras' },
      {
        path: 'frigobares',
        loadComponent: () =>
          import('./features/frigobares/frigobares.component').then((m) => m.FrigobaresComponent),
      },
      {
        path: 'estacionamento',
        loadComponent: () =>
          import('./features/estacionamento/estacionamento.component').then(
            (m) => m.EstacionamentoComponent,
          ),
      },
      {
        path: 'pagamentos',
        loadComponent: () =>
          import('./features/pagamentos/pagamentos.component').then((m) => m.PagamentosComponent),
      },
      {
        path: 'pdv',
        loadComponent: () => import('./features/pdv/pdv.component').then((m) => m.PdvComponent),
        children: [
          {
            path: 'cozinha',
            loadComponent: () => import('./features/pdv/kds.component').then((m) => m.KdsComponent),
          },
          {
            path: 'cafe',
            loadComponent: () => import('./features/cafe/cafe.component').then((m) => m.CafeComponent),
          },
        ],
      },
      {
        path: 'cozinha',
        redirectTo: 'pdv/cozinha',
        pathMatch: 'full',
      },
      {
        path: 'cafe',
        redirectTo: 'pdv/cafe',
        pathMatch: 'full',
      },
      {
        path: 'cms',
        canActivate: [adminGuard],
        loadComponent: () => import('./features/cms/cms.component').then((m) => m.CmsComponent),
      },
      {
        path: 'estabelecimento',
        canActivate: [adminGuard],
        loadComponent: () =>
          import('./features/estabelecimento/estabelecimento.component').then(
            (m) => m.EstabelecimentoComponent,
          ),
      },
      {
        path: 'funcionarios',
        canActivate: [adminGuard],
        loadComponent: () =>
          import('./features/funcionarios/funcionarios.component').then(
            (m) => m.FuncionariosComponent,
          ),
      },
      {
        path: 'comunicacao',
        loadComponent: () =>
          import('./features/comunicacao/comunicacao.component').then(
            (m) => m.ComunicacaoComponent,
          ),
      },
      {
        path: 'inteligencia',
        loadComponent: () =>
          import('./features/inteligencia/inteligencia.component').then(
            (m) => m.InteligenciaComponent,
          ),
      },
      {
        path: 'ia',
        canActivate: [adminGuard],
        loadComponent: () => import('./features/ia/ia.component').then((m) => m.IaComponent),
      },
      {
        path: 'operacao',
        loadComponent: () =>
          import('./features/operacao/operacao.component').then((m) => m.OperacaoComponent),
        children: [
          { path: '', pathMatch: 'full', redirectTo: 'governanca' },
          {
            path: 'governanca',
            loadComponent: () =>
              import('./features/governanca/governanca.component').then((m) => m.GovernancaComponent),
          },
          {
            path: 'manutencao',
            loadComponent: () =>
              import('./features/manutencao/manutencao.component').then((m) => m.ManutencaoComponent),
          },
          {
            path: 'escalas',
            loadComponent: () =>
              import('./features/escalas/escalas.component').then((m) => m.EscalasComponent),
          },
        ],
      },
      {
        path: 'financeiro',
        loadComponent: () =>
          import('./features/financeiro/financeiro.component').then((m) => m.FinanceiroComponent),
      },
      {
        path: 'financeiro/infinitepay',
        canActivate: [financeiroGuard],
        loadComponent: () =>
          import('./features/financeiro/infinitepay.component').then(
            (m) => m.FinInfinitepayComponent,
          ),
      },
      {
        path: 'financeiro/contas',
        loadComponent: () =>
          import('./features/financeiro/contas.component').then((m) => m.FinContasComponent),
      },
      {
        path: 'financeiro/fluxo-caixa',
        loadComponent: () =>
          import('./features/financeiro/fluxo-caixa.component').then(
            (m) => m.FinFluxoCaixaComponent,
          ),
      },
      {
        path: 'financeiro/dre',
        loadComponent: () =>
          import('./features/financeiro/dre.component').then((m) => m.FinDreComponent),
      },
      {
        path: 'financeiro/conciliacao',
        loadComponent: () =>
          import('./features/financeiro/conciliacao.component').then(
            (m) => m.FinConciliacaoComponent,
          ),
      },
      {
        path: 'financeiro/split',
        loadComponent: () =>
          import('./features/financeiro/split.component').then((m) => m.FinSplitComponent),
      },
      {
        path: 'financeiro/caixa',
        loadComponent: () =>
          import('./features/financeiro/caixa.component').then((m) => m.FinCaixaComponent),
      },
      {
        path: 'integracoes',
        canActivate: [adminGuard],
        loadComponent: () =>
          import('./features/integracoes/integracoes.component').then(
            (m) => m.IntegracoesComponent,
          ),
      },
      {
        path: 'integracoes/infinitepay/producao',
        canActivate: [adminGuard],
        loadComponent: () =>
          import('./features/integracoes/integracao-infinitepay.component').then(
            (m) => m.IntegracaoInfinitepayComponent,
          ),
      },
      {
        // Z-API, Spedy e Didit têm telas dedicadas — antes da rota genérica.
        path: 'integracoes/didit/:ambiente',
        canActivate: [adminGuard],
        loadComponent: () =>
          import('./features/integracoes/integracao-didit.component').then(
            (m) => m.IntegracaoDiditComponent,
          ),
      },
      {
        path: 'integracoes/spedy/:ambiente',
        canActivate: [adminGuard],
        loadComponent: () =>
          import('./features/integracoes/integracao-spedy.component').then(
            (m) => m.IntegracaoSpedyComponent,
          ),
      },
      {
        path: 'integracoes/channex/:ambiente',
        canActivate: [adminGuard],
        loadComponent: () =>
          import('./features/integracoes/integracao-channex.component').then(
            (m) => m.IntegracaoChannexComponent,
          ),
      },
      {
        path: 'integracoes/zapi/:ambiente',
        canActivate: [adminGuard],
        loadComponent: () =>
          import('./features/integracoes/integracao-zapi.component').then(
            (m) => m.IntegracaoZapiComponent,
          ),
      },
      {
        path: 'integracoes/infobip/:ambiente',
        canActivate: [adminGuard],
        loadComponent: () =>
          import('./features/integracoes/integracao-infobip.component').then(
            (m) => m.IntegracaoInfobipComponent,
          ),
      },
      {
        path: 'integracoes/resend/:ambiente',
        canActivate: [adminGuard],
        loadComponent: () =>
          import('./features/integracoes/integracao-resend.component').then(
            (m) => m.IntegracaoResendComponent,
          ),
      },
      {
        // Google Integration Hub — 16 conectores em abas + OAuth.
        path: 'integracoes/google/:ambiente',
        canActivate: [adminGuard],
        loadComponent: () =>
          import('./features/integracoes/integracao-google.component').then(
            (m) => m.IntegracaoGoogleComponent,
          ),
      },
      {
        path: 'integracoes/ia/:provedor',
        canActivate: [adminGuard],
        loadComponent: () =>
          import('./features/integracoes/integracao-ia.component').then(
            (m) => m.IntegracaoIaComponent,
          ),
      },
      {
        path: 'integracoes/openai/:ambiente',
        data: { provedor: 'openai' },
        canActivate: [adminGuard],
        loadComponent: () =>
          import('./features/integracoes/integracao-ia.component').then(
            (m) => m.IntegracaoIaComponent,
          ),
      },
      {
        path: 'integracoes/anthropic/:ambiente',
        data: { provedor: 'anthropic' },
        canActivate: [adminGuard],
        loadComponent: () =>
          import('./features/integracoes/integracao-ia.component').then(
            (m) => m.IntegracaoIaComponent,
          ),
      },
      {
        path: 'integracoes/xai/:ambiente',
        data: { provedor: 'xai' },
        canActivate: [adminGuard],
        loadComponent: () =>
          import('./features/integracoes/integracao-ia.component').then(
            (m) => m.IntegracaoIaComponent,
          ),
      },
      {
        path: 'integracoes/muse/producao',
        data: { provedor: 'muse' },
        canActivate: [adminGuard],
        loadComponent: () =>
          import('./features/integracoes/integracao-ia.component').then(
            (m) => m.IntegracaoIaComponent,
          ),
      },
      {
        path: 'integracoes/:provedor/:ambiente',
        canActivate: [adminGuard],
        loadComponent: () =>
          import('./features/integracoes/integracao-detalhe.component').then(
            (m) => m.IntegracaoDetalheComponent,
          ),
      },
    ],
  },
  { path: '**', redirectTo: '' },
];
