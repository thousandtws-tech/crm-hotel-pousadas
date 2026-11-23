export const environment = {
  production: true,
  apiUrl: 'https://api-production-19dc.up.railway.app/api/v1',
  // Fetch server-side (SSR) — rede privada Railway quando API_INTERNAL_URL
  // está configurada; esta URL é só o fallback público.
  apiUrlServer: 'https://api-production-19dc.up.railway.app/api/v1',
  // Hub realtime (Phoenix/Elixir) — socket público do site
  realtimeUrl: 'wss://realtime-production-92bc.up.railway.app/socket/site',
};
