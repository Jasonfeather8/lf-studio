CREATE OR REPLACE FUNCTION public.handle_new_user()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  v_role text;
  v_plan_id uuid;
  v_name text;
  v_physio uuid;
begin
  -- Papel confiável vem de app_metadata (gravável apenas por service_role).
  v_role := nullif(new.raw_app_meta_data->>'role','');

  -- Sem app_metadata, aceita somente papéis não privilegiados vindos do cadastro público.
  -- Nunca aceita 'super_admin' por user_metadata (evita escalonamento de privilégio).
  if v_role is null then
    v_role := nullif(new.raw_user_meta_data->>'role','');
    if v_role is null or v_role not in ('admin','client','physio') then
      v_role := 'client';
    end if;
  end if;

  if v_role not in ('admin','client','super_admin','physio') then
    v_role := 'client';
  end if;

  v_name := coalesce(nullif(new.raw_user_meta_data->>'nome_completo',''), new.email);
  v_physio := nullif(new.raw_user_meta_data->>'physio_id','')::uuid;

  update auth.users
     set raw_app_meta_data = coalesce(raw_app_meta_data,'{}'::jsonb) || jsonb_build_object('role', v_role)
   where id = new.id and coalesce(raw_app_meta_data->>'role','') = '';

  insert into public.profiles (id, role, physio_id, nome_completo, email, telefone, documento_cpf, avatar_url)
  values (new.id, v_role::public.user_role, v_physio, v_name, new.email,
          coalesce(new.raw_user_meta_data->>'telefone',''),
          coalesce(new.raw_user_meta_data->>'documento_cpf',''),
          coalesce(new.raw_user_meta_data->>'avatar_url',''))
  on conflict (id) do nothing;

  if v_role in ('admin','super_admin') then
    select id into v_plan_id
      from public.plans
     where code = case when v_role = 'super_admin' then 'internal' else 'free' end
     limit 1;
    if v_plan_id is null then
      select id into v_plan_id from public.plans where code = 'free' limit 1;
    end if;
    if v_plan_id is not null then
      insert into public.subscriptions (profile_id, plan_id, status, billing_cycle, value)
      select new.id, v_plan_id, 'ACTIVE', 'MONTHLY', 0
      where not exists (select 1 from public.subscriptions s where s.profile_id = new.id);
    end if;
  end if;

  return new;
end;
$function$;