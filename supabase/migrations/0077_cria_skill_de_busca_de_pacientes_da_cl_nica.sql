create or replace function public.ai_search_patients(p_search text default '', p_limit integer default 20)
returns jsonb
language plpgsql
stable
security definer
set search_path = 'public'
as $function$
declare
  v_uid uuid := auth.uid();
  v_role text := public.current_app_role();
  v_limit integer := least(greatest(coalesce(p_limit, 20), 1), 50);
  v_search text := coalesce(trim(p_search), '');
  v_rows jsonb;
begin
  if v_uid is null then
    raise exception 'Não autenticado.' using errcode = '42501';
  end if;

  if v_role not in ('admin', 'physio') then
    raise exception 'O superadministrador não tem acesso à lista de pacientes das clínicas.' using errcode = '42501';
  end if;

  select coalesce(jsonb_agg(to_jsonb(r) order by r.nome_completo), '[]'::jsonb)
    into v_rows
  from (
    select
      pa.id,
      pr.nome_completo,
      pr.documento_cpf,
      pr.telefone,
      pa.patologia_principal,
      pa.status,
      pa.created_at
    from public.patients pa
    join public.profiles pr on pr.id = pa.profile_id
    where pa.physio_id = v_uid
      and (
        v_search = ''
        or coalesce(pr.nome_completo, '') ilike '%' || v_search || '%'
        or coalesce(pr.documento_cpf, '') ilike '%' || v_search || '%'
      )
    order by pr.nome_completo
    limit v_limit
  ) r;

  return jsonb_build_object(
    'total', jsonb_array_length(v_rows),
    'busca', v_search,
    'pacientes', v_rows
  );
end;
$function$;