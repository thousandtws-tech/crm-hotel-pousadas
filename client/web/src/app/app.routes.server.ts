import { RenderMode, ServerRoute } from '@angular/ssr';
import { CAMINHOS_COM_TOKEN, CAMINHOS_RETORNO_PAGAMENTO } from './core/utils/token-link';

const headersPrivados = {
  'Cache-Control': 'private, no-store',
  'Referrer-Policy': 'no-referrer',
  'X-Robots-Tag': 'noindex, nofollow',
};

export const serverRoutes: ServerRoute[] = [
  // Tokens de links novos ficam no fragmento. Em links antigos, o HTML
  // do servidor também deve sair sem dados da reserva no TransferState.
  ...[
    ...CAMINHOS_COM_TOKEN.flatMap((path) => [path, `${path}/:token`]),
    ...CAMINHOS_RETORNO_PAGAMENTO,
  ].map((path) => ({ path, renderMode: RenderMode.Client, headers: headersPrivados } as const)),
  {
    path: '**',
    renderMode: RenderMode.Server,
  },
];
