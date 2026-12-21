select cron.schedule(
  'financial-anomaly-scan',
  '15 12 * * *',
  format($cmd$select net.http_post(
      url:='https://ztbhwbkqiknsoqflofqr.supabase.co/functions/v1/financial-anomaly-cron',
      headers:='{"Content-Type":"application/json"}'::jsonb,
      body:=%L::jsonb,
      timeout_milliseconds:=20000
  );$cmd$,
    json_build_object('cron_secret', (select secret from public.cron_secrets where name = 'financial_anomaly_cron'))::text
  )
)