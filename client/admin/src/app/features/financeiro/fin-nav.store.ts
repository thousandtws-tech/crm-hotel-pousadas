// Sub-navegação do módulo financeiro — NgRx SignalStore (padrão do projeto).
// O componente provê e injeta `FinNavStore`; bindings usam `store.<membro>`.
import { signalStore, withProps } from '@ngrx/signals';

/** Sub-navegação do módulo financeiro — presente no topo de todas as telas. */
export const FinNavStore = signalStore(
  withProps(() => ({
    itens: [
      { rota: '/financeiro', rotulo: 'Visão geral', icone: 'assessment', exato: true },
      { rota: '/financeiro/contas', rotulo: 'Contas', icone: 'receipt_long', exato: false },
      { rota: '/financeiro/fluxo-caixa', rotulo: 'Fluxo de caixa', icone: 'swap_vert', exato: false },
      { rota: '/financeiro/dre', rotulo: 'DRE', icone: 'assessment', exato: false },
      {
        rota: '/financeiro/conciliacao',
        rotulo: 'Conciliação',
        icone: 'compare_arrows',
        exato: false,
      },
      { rota: '/financeiro/split', rotulo: 'Split IBS/CBS', icone: 'account_balance', exato: false },
      { rota: '/financeiro/caixa', rotulo: 'Caixa', icone: 'point_of_sale', exato: false },
    ],
  })),
);
