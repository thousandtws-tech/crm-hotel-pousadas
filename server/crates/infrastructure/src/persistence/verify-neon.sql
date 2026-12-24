SELECT COALESCE(
  (SELECT bool_and(success) AND jsonb_object_agg(version::text, encode(checksum,'hex')) = ($1::jsonb -> 'sqlx')
   FROM public._sqlx_migrations)
  AND (SELECT jsonb_object_agg(version::text, checksum) = ($1::jsonb -> 'extensions')
       FROM public.infinitepay_schema_history)
  AND (NOT (($1::jsonb -> 'extensions') ? '202') OR EXISTS (SELECT FROM information_schema.columns WHERE table_schema='public'
              AND table_name='infinitepay_config' AND column_name='api_key_enc' AND data_type='bytea'))
  AND EXISTS (SELECT FROM public.infinitepay_config WHERE unica)
  AND to_regclass('public.infinitepay_cobranca') IS NOT NULL
  AND to_regclass('public.infinitepay_evento') IS NOT NULL
  AND to_regclass('public.infinitepay_alerta') IS NOT NULL
  AND to_regclass('public.infinitepay_saldo') IS NOT NULL
  AND EXISTS (SELECT FROM pg_trigger WHERE tgrelid='public.reserva'::regclass
      AND tgname='prazo_checkout' AND tgenabled IN ('O','A'))
  AND EXISTS (SELECT FROM pg_constraint WHERE conrelid='public.cliente'::regclass
      AND conname='cliente_identificacao_ou_provisorio' AND convalidated)
  AND EXISTS (SELECT FROM pg_attribute WHERE attrelid='public.cliente'::regclass
      AND attname='data_nascimento' AND NOT attnotnull AND NOT attisdropped),
  false)
