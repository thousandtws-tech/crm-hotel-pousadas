export const environment = {
  production: false,
  apiUrl: 'https://api-production-19dc.up.railway.app/api/v1',
  // Hub realtime (Phoenix/Elixir) — local: ws://localhost:4000/socket
  realtimeUrl: 'ws://localhost:4000/socket',
  // Serviço MAR IA (FastAPI) — sessão ElevenLabs + tools MCP
  mariaUrl: 'https://maria-production-b5c4.up.railway.app',
  // Agente publicado no ElevenLabs (Conversational AI)
  mariaAgentId: 'agent_0401m7n0e1nsfwb9zz08pey5a5gz',
  // Site público — base dos links de pagamento/portal enviados ao hóspede.
  siteUrl: 'https://pousadaespiritodomar.com.br',
};
