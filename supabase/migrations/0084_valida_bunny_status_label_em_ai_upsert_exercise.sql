create or replace function public.ai_upsert_exercise(
  p_exercise_id uuid default null,
  p_nome text default null,
  p_descricao text default null,
  p_tags_aparelho jsonb default null,
  p_tags_patologia jsonb default null,
  p_tags_objetivo jsonb default null,
  p_status text default null,
  p_midia_url text default null,
  p_video jsonb default null
)
returns jsonb
language plpgsql
security definer
set search_path = 'public'
as $function$
declare
  v_uid uuid := auth.uid();
  v_role text := public.current_app_role();
  v_exist public.exercises%rowtype;
  v_id uuid;
  v_novo boolean := false;
  v_nome text;
  v_status text;
  v_aparelho jsonb;
  v_patologia jsonb;
  v_objetivo jsonb;
  v_key text;
  v_raw jsonb;
  v_tags jsonb;
  v_video jsonb;
  v_bunny_video text;
  v_bunny_library text;
  v_bunny_status integer;
  v_bunny_label text;
  v_thumbnail text;
  v_video_id uuid;
begin
  if v_uid is null then
    return jsonb_build_object('ok', false, 'id', null, 'error_code', 'NOT_AUTHENTICATED',
      'error_message', 'Sessão não identificada. Faça login novamente.');
  end if;

  if v_role <> 'super_admin' then
    return jsonb_build_object('ok', false, 'id', null, 'error_code', 'FORBIDDEN',
      'error_message', 'Apenas o superadministrador pode manter a biblioteca global de exercícios.');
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

  if p_status is not null then
    v_status := lower(trim(p_status));
    if v_status not in ('ativo', 'inativo') then
      return jsonb_build_object('ok', false, 'id', null, 'error_code', 'INVALID_STATUS',
        'error_message', 'A situação do exercício deve ser "ativo" ou "inativo".');
    end if;
  end if;

  v_video := case when p_video is null or p_video = 'null'::jsonb then null else p_video end;
  if v_video is not null then
    if jsonb_typeof(v_video) <> 'object' then
      return jsonb_build_object('ok', false, 'id', null, 'error_code', 'INVALID_VIDEO',
        'error_message', 'Os dados do vídeo devem ser um objeto.');
    end if;

    v_bunny_video := nullif(trim(coalesce(v_video->>'bunny_video_id', '')), '');
    v_bunny_library := nullif(trim(coalesce(v_video->>'bunny_library_id', '')), '');
    if v_bunny_video is null or v_bunny_library is null then
      return jsonb_build_object('ok', false, 'id', null, 'error_code', 'INVALID_VIDEO',
        'error_message', 'Informe bunny_video_id e bunny_library_id do vídeo.');
    end if;

    begin
      v_bunny_status := coalesce(nullif(trim(coalesce(v_video->>'bunny_status', '')), '')::int, 0);
    exception when others then
      return jsonb_build_object('ok', false, 'id', null, 'error_code', 'INVALID_VIDEO',
        'error_message', 'O status numérico do vídeo é inválido.');
    end;

    v_bunny_label := nullif(trim(coalesce(v_video->>'bunny_status_label', '')), '');
    if v_bunny_label is not null
       and v_bunny_label not in ('Enviando', 'Processando', 'Concluído', 'Erro', 'Indisponível') then
      return jsonb_build_object('ok', false, 'id', null, 'error_code', 'INVALID_VIDEO',
        'error_message', 'A situação do vídeo deve ser Enviando, Processando, Concluído, Erro ou Indisponível.');
    end if;
    v_bunny_label := coalesce(v_bunny_label, 'Enviando');

    v_thumbnail := nullif(trim(coalesce(v_video->>'thumbnail_url', '')), '');
  end if;

  if p_exercise_id is not null then
    select * into v_exist from public.exercises where id = p_exercise_id;
    if not found then
      return jsonb_build_object('ok', false, 'id', null, 'error_code', 'EXERCISE_NOT_FOUND',
        'error_message', 'Exercício não encontrado.');
    end if;
    if v_exist.physio_id is not null then
      return jsonb_build_object('ok', false, 'id', null, 'error_code', 'FORBIDDEN',
        'error_message', 'A biblioteca global aceita apenas exercícios globais. Este exercício pertence a uma clínica.');
    end if;

    if p_nome is null and p_descricao is null and v_aparelho is null and v_patologia is null
       and v_objetivo is null and v_status is null and p_midia_url is null and v_video is null then
      return jsonb_build_object('ok', false, 'id', null, 'error_code', 'NOTHING_TO_UPDATE',
        'error_message', 'Nenhum campo foi informado para atualização.');
    end if;

    v_id := v_exist.id;
  else
    v_nome := nullif(trim(coalesce(p_nome, '')), '');
    if v_nome is null then
      return jsonb_build_object('ok', false, 'id', null, 'error_code', 'MISSING_NOME',
        'error_message', 'O nome do exercício é obrigatório.');
    end if;

    insert into public.exercises
      (physio_id, nome, descricao, midia_url, tags_aparelho, tags_patologia, tags_objetivo, status)
    values (
      null,
      v_nome,
      nullif(trim(coalesce(p_descricao, '')), ''),
      nullif(trim(coalesce(p_midia_url, '')), ''),
      coalesce(v_aparelho, '[]'::jsonb),
      coalesce(v_patologia, '[]'::jsonb),
      coalesce(v_objetivo, '[]'::jsonb),
      coalesce(v_status, 'ativo')
    )
    returning id into v_id;

    v_novo := true;
  end if;

  if not v_novo then
    update public.exercises
       set nome = coalesce(nullif(trim(coalesce(p_nome, '')), ''), exercises.nome),
           descricao = case when p_descricao is not null then nullif(trim(p_descricao), '') else exercises.descricao end,
           midia_url = case when p_midia_url is not null then nullif(trim(p_midia_url), '') else exercises.midia_url end,
           tags_aparelho = coalesce(v_aparelho, exercises.tags_aparelho),
           tags_patologia = coalesce(v_patologia, exercises.tags_patologia),
           tags_objetivo = coalesce(v_objetivo, exercises.tags_objetivo),
           status = coalesce(v_status, exercises.status)
     where id = v_id;
  end if;

  if v_bunny_video is not null then
    select id into v_video_id from public.exercise_videos where exercise_id = v_id;

    if v_video_id is null then
      insert into public.exercise_videos
        (exercise_id, bunny_video_id, bunny_library_id, bunny_status, bunny_status_label, thumbnail_url)
      values
        (v_id, v_bunny_video, v_bunny_library, coalesce(v_bunny_status, 0), v_bunny_label, v_thumbnail);
    else
      update public.exercise_videos
         set bunny_video_id = v_bunny_video,
             bunny_library_id = v_bunny_library,
             bunny_status = coalesce(v_bunny_status, exercise_videos.bunny_status),
             bunny_status_label = coalesce(v_bunny_label, exercise_videos.bunny_status_label),
             thumbnail_url = coalesce(v_thumbnail, exercise_videos.thumbnail_url),
             updated_at = now()
       where id = v_video_id;
    end if;
  end if;

  return jsonb_build_object(
    'ok', true,
    'id', v_id,
    'error_code', null,
    'error_message', null,
    'acao', case when v_novo then 'criado' else 'atualizado' end,
    'exercise_id', v_id,
    'escopo', 'global',
    'com_video', v_bunny_video is not null
  );
end;
$function$;