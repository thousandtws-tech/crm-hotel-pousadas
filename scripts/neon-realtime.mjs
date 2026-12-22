import {createRealtime, rawSql} from '@neon/realtime/server';

export function connectRealtime() {
  const {DATABASE_URL, NEON_REALTIME_SECRET, NEON_REALTIME_URL} = process.env;
  return createRealtime({
    db: decodeURIComponent(new URL(DATABASE_URL).pathname.slice(1)),
    secret: NEON_REALTIME_SECRET,
    url: NEON_REALTIME_URL,
  });
}

// Uso interno da recepção. Não envia dados de hóspedes nem credenciais ao navegador.
export async function monitorCheckins(rt, report) {
  const subscription = await rt.subscribe(rawSql(
    'SELECT id FROM public.reserva WHERE checkin_em IS NOT NULL AND checkout_em IS NULL'
  ));
  subscription.onChange(({status, data, error}) => {
    if (error) {
      console.error('Assinatura indisponível:', error.message);
      process.exitCode = 1;
      rt.close();
    } else if (status === 'live') {
      report(data.length);
    }
  });
  return subscription;
}
