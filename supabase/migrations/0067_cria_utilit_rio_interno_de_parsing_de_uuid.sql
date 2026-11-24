create or replace function public.ai_uuid(p_value text)
returns uuid
language sql
immutable
set search_path = 'public'
as $function$
  select case
    when coalesce(trim(p_value), '') ~ '^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$'
      then trim(p_value)::uuid
    else null
  end;
$function$;