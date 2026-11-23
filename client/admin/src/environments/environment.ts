export const environment = {
  production: false,
  // Relativo → o proxy do dev-server (proxy.conf.json) encaminha para a API
  // de produção. O browser nunca sai de localhost: sem CORS e sem preflight.
  apiUrl: '/api/v1',
  // Hub realtime (Phoenix/Elixir) — relativo; o proxy faz upgrade WS para
  // wss://realtime-production… com Origin permitido no check_origin do hub.
  realtimeUrl: '/socket',
  // Serviço MAR IA (FastAPI) — relativo; proxy reescreve /maria/* → /*
  mariaUrl: '/maria',
  // Site público — base dos links de pagamento/portal enviados ao hóspede.
  siteUrl: 'https://espiritodomar.up.railway.app',
};
