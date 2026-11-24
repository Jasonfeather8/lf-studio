create or replace function public.ai_get_exercises(p_search text default '', p_limit integer default 50)
returns jsonb
language plpgsql
stable
security definer
set search_path = 'public'
as $function$
declare
  v_uid uuid := auth.uid();
  v_role text := public.current_app_role();
  v_limit integer := least(greatest(coalesce(p_limit, 50), 1), 200);
  v_search text := coalesce(trim(p_search), '');
  v_rows jsonb;
begin
  if v_uid is null then
    raise exception 'Não autenticado.' using errcode = '42501';
  end if;

  if v_role not in ('admin', 'physio', 'super_admin') then
    raise exception 'Acesso negado à base de exercícios.' using errcode = '42501';
  end if;

  select coalesce(jsonb_agg(to_jsonb(r) order by r.escopo, r.nome), '[]'::jsonb)
    into v_rows
  from (
    select
      e.id,
      e.nome,
      coalesce(e.descricao, '') as descricao,
      coalesce(e.tags_aparelho, '[]'::jsonb) as tags_aparelho,
      coalesce(e.tags_patologia, '[]'::jsonb) as tags_patologia,
      coalesce(e.tags_objetivo, '[]'::jsonb) as tags_objetivo,
      case when e.physio_id is null then 'global' else 'clinica' end as escopo,
      (ev.id is not null) as tem_video
    from public.exercises e
    left join public.exercise_videos ev on ev.exercise_id = e.id
    where e.status = 'ativo'
      and (
        (v_role = 'super_admin' and e.physio_id is null)
        or (v_role <> 'super_admin' and (e.physio_id = v_uid or e.physio_id is null))
      )
      and (
        v_search = ''
        or e.nome ilike '%' || v_search || '%'
        or coalesce(e.descricao, '') ilike '%' || v_search || '%'
      )
    order by e.nome
    limit v_limit
  ) r;

  return jsonb_build_object(
    'escopo', case when v_role = 'super_admin' then 'global' else 'clinica_e_global' end,
    'total', jsonb_array_length(v_rows),
    'exercicios', v_rows
  );
end;
$function$;