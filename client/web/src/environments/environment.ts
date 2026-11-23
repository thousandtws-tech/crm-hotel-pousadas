export const environment = {
  production: false,
  // Relativo → proxy do dev-server (proxy.conf.json) encaminha para a API de
  // produção. No SSR, fetch relativo resolve na origem local e passa no proxy.
  apiUrl: '/api/v1',
  // Hub realtime (Phoenix/Elixir) — socket público do site; proxy faz o
  // upgrade WS com Origin permitido no check_origin do hub.
  realtimeUrl: '/socket/site',
};
