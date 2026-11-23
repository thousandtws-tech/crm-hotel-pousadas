export const environment = {
  production: false,
  // Relativo → proxy do dev-server (proxy.conf.json) encaminha para a API de
  // produção. O browser nunca sai de localhost: sem CORS e sem preflight.
  apiUrl: '/api/v1',
  // Fetch server-side (SSR) vai direto à API pública — o servidor não pode
  // depender do loopback do dev-server para renderizar.
  apiUrlServer: 'https://api-production-19dc.up.railway.app/api/v1',
  // Hub realtime (Phoenix/Elixir) — socket público do site; proxy faz o
  // upgrade WS com Origin permitido no check_origin do hub.
  realtimeUrl: '/socket/site',
};
