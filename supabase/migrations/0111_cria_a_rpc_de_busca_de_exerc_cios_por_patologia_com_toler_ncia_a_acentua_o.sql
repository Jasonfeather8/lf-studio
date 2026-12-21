create or replace function public.ai_get_exercises_by_pathology(
  p_patologia text,
  p_limit integer default 30
)
returns jsonb
language plpgsql
stable
security definer
set search_path = 'public'
as $function$
declare
  v_uid uuid := auth.uid();
  v_role text := public.current_app_role();
  v_limit integer := least(greatest(coalesce(p_limit, 30), 1), 100);
  v_termo text := public.normalizar_termo_busca(p_patologia);
  v_rows jsonb;
begin
  if v_uid is null then
    raise exception 'Não autenticado.' using errcode = '42501';
  end if;

  if v_role not in ('admin', 'physio', 'super_admin') then
    raise exception 'Acesso negado à base de exercícios.' using errcode = '42501';
  end if;

  if v_termo = '' then
    return jsonb_build_object(
      'patologia', trim(coalesce(p_patologia, '')),
      'termo_normalizado', '',
      'total', 0,
      'tem_correspondencia', false,
      'exercicios', '[]'::jsonb
    );
  end if;

  select coalesce(
           jsonb_agg(
             to_jsonb(r) - 'prioridade'
             order by r.prioridade, r.tem_video desc, r.nome
           ),
           '[]'::jsonb
         )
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
      (ev.id is not null) as tem_video,
      case
        when m.exatas > 0 then 'etiqueta'
        when m.aproximadas > 0 then 'etiqueta_aproximada'
        when public.normalizar_termo_busca(e.nome) like '%' || v_termo || '%' then 'nome'
        else 'descricao'
      end as correspondencia,
      case
        when m.exatas > 0 then 1
        when m.aproximadas > 0 then 2
        when public.normalizar_termo_busca(e.nome) like '%' || v_termo || '%' then 3
        else 4
      end as prioridade
    from public.exercises e
    left join public.exercise_videos ev on ev.exercise_id = e.id
    cross join lateral (
      select
        count(*) filter (
          where public.normalizar_termo_busca(t.valor) = v_termo
        ) as exatas,
        count(*) filter (
          where public.normalizar_termo_busca(t.valor) like '%' || v_termo || '%'
             or v_termo like '%' || public.normalizar_termo_busca(t.valor) || '%'
        ) as aproximadas
      from jsonb_array_elements_text(coalesce(e.tags_patologia, '[]'::jsonb)) as t(valor)
    ) m
    where e.status = 'ativo'
      and (
        (v_role = 'super_admin' and e.physio_id is null)
        or (v_role <> 'super_admin' and (e.physio_id = v_uid or e.physio_id is null))
      )
      and (
        m.exatas > 0
        or m.aproximadas > 0
        or public.normalizar_termo_busca(e.nome) like '%' || v_termo || '%'
        or public.normalizar_termo_busca(coalesce(e.descricao, '')) like '%' || v_termo || '%'
      )
    order by prioridade, tem_video desc, e.nome
    limit v_limit
  ) r;

  return jsonb_build_object(
    'patologia', trim(coalesce(p_patologia, '')),
    'termo_normalizado', v_termo,
    'total', jsonb_array_length(v_rows),
    'tem_correspondencia', jsonb_array_length(v_rows) > 0,
    'exercicios', v_rows
  );
end;
$function$;