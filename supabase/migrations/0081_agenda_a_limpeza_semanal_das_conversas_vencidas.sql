select cron.schedule(
  'ai-cleanup-old-conversations',
  '0 4 * * 0',
  $job$
  select net.http_post(
      url:='https://ztbhwbkqiknsoqflofqr.supabase.co/functions/v1/ai-cleanup-cron',
      headers:='{"Content-Type":"application/json"}'::jsonb,
      body:='{"cron_secret": "ai_cleanup_cron_sec_74128fhgxq74128"}'::jsonb,
      timeout_milliseconds:=10000
  );
  $job$
);