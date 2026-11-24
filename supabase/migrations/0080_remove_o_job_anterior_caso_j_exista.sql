do $block$
begin
  if exists (select 1 from cron.job where jobname = 'ai-cleanup-old-conversations') then
    perform cron.unschedule('ai-cleanup-old-conversations');
  end if;
end
$block$;