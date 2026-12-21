create or replace function public.ai_create_clinic_exercise(
  p_nome text,
  p_descricao text default null,
  p_tags_aparelho jsonb default null,
  p_tags_patologia jsonb default null,
  p_tags_objetivo jsonb default null,
  p_midia_url text default null
)
returns jsonb
language plpgsql
volatile
security definer
set search_path = 'public'
as $function$
declare
  v_uid uuid := auth.uid();
  v_role text := public.current_app_role();
  v_nome text;
  v_id uuid;
  v_key text;
  v_raw jsonb;
  v_tags jsonb;
  v_aparelho jsonb;
  v_patologia jsonb;
  v_objetivo jsonb;
begin
  if v_uid is null then
    return jsonb_build_object('ok', false, 'id', null, 'error_code', 'NOT_AUTHENTICATED',
      'error_message', 'Sessão não identificada. Faça login novamente.');
  end if;

  if v_role not in ('admin', 'physio') then
    return jsonb_build_object('ok', false, 'id', null, 'error_code', 'FORBIDDEN',
      'error_message', 'Apenas a clínica pode cadastrar exercícios no próprio acervo.');
  end if;

  v_nome := nullif(trim(coalesce(p_nome, '')), '');
  if v_nome is null then
    return jsonb_build_object('ok', false, 'id', null, 'error_code', 'MISSING_NOME',
      'error_message', 'O nome do exercício é obrigatório.');
  end if;

  for v_key, v_raw in
    select key, value
      from jsonb_each(jsonb_build_object(
        'tags_aparelho', p_tags_aparelho,
        'tags_patologia', p_tags_patologia,
        'tags_objetivo', p_tags_objetivo))
  loop
    if v_raw is not null and v_raw <> 'null'::jsonb then
      if jsonb_typeof(v_raw) <> 'array' then
        return jsonb_build_object('ok', false, 'id', null, 'error_code', 'INVALID_TAGS',
          'error_message', 'As etiquetas devem ser uma lista de textos.');
      end if;
      begin
        v_tags := coalesce(
          (select jsonb_agg(trim(x) order by trim(x)) from jsonb_array_elements_text(v_raw) as x where trim(x) <> ''),
          '[]'::jsonb);
      exception when others then
        return jsonb_build_object('ok', false, 'id', null, 'error_code', 'INVALID_TAGS',
          'error_message', 'As etiquetas devem ser uma lista de textos.');
      end;
    else
      v_tags := null;
    end if;

    if v_key = 'tags_aparelho' then
      v_aparelho := v_tags;
    elsif v_key = 'tags_patologia' then
      v_patologia := v_tags;
    else
      v_objetivo := v_tags;
    end if;
  end loop;

  insert into public.exercises
    (physio_id, nome, descricao, midia_url, tags_aparelho, tags_patologia, tags_objetivo, status)
  values (
    v_uid,
    v_nome,
    nullif(trim(coalesce(p_descricao, '')), ''),
    nullif(trim(coalesce(p_midia_url, '')), ''),
    coalesce(v_aparelho, '[]'::jsonb),
    coalesce(v_patologia, '[]'::jsonb),
    coalesce(v_objetivo, '[]'::jsonb),
    'ativo'
  )
  returning id into v_id;

  return jsonb_build_object(
    'ok', true,
    'id', v_id,
    'error_code', null,
    'error_message', null,
    'acao', 'criado',
    'exercise_id', v_id,
    'escopo', 'clinica',
    'nome', v_nome
  );
end;
$function$;