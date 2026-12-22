import {connectRealtime, monitorCheckins} from './neon-realtime.mjs';

const realtime = connectRealtime();
process.once('SIGINT', () => realtime.close());
process.once('SIGTERM', () => realtime.close());
await monitorCheckins(realtime, count => {
  console.log(new Date().toISOString(), 'Reservas com check-in e sem check-out:', count);
});
