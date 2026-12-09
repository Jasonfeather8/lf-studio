select cron.alter_job(
  job_id := (select jobid from cron.job where jobname = 'billing-downgrade'),
  command := format(
    $cmd$select
  net.http_post(
      url:='https://ztbhwbkqiknsoqflofqr.supabase.co/functions/v1/billing-cron',
      headers:='{"Content-Type":"application/json"}'::jsonb,
      body:=%L::jsonb,
      timeout_milliseconds:=15000
  );$cmd$,
    json_build_object('cron_secret', (select secret from public.cron_secrets where name = 'billing_cron'))::text
  )
) as resultado