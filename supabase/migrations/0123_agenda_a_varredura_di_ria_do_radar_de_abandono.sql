select cron.schedule(
  'abandonment-radar-scan',
  '0 11 * * *',
  format($cmd$select net.http_post(
      url:='https://ztbhwbkqiknsoqflofqr.supabase.co/functions/v1/abandonment-radar-cron',
      headers:='{"Content-Type":"application/json"}'::jsonb,
      body:=%L::jsonb,
      timeout_milliseconds:=20000
  );$cmd$,
    json_build_object('cron_secret', (select secret from public.cron_secrets where name = 'abandonment_radar_cron'))::text
  )
)