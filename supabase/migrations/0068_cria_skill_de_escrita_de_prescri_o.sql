create or replace function public.ai_upsert_prescription(
  p_patient_id uuid,
  p_titulo text default null,
  p_exercicios jsonb default null,
  p_data_inicio text default null,
  p_data_fim text default null,
  p_dias_semana jsonb default null,
  p_prescription_id uuid default null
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
  v_patient public.patients%rowtype;
  v_exist public.prescriptions%rowtype;
  v_id uuid;
  v_novo boolean := false;
  v_titulo text;
  v_titulo_final text;
  v_inicio date;
  v_fim date;
  v_tem_fim boolean := false;
  v_dias integer[];
  v_dias_definidos boolean := false;
  v_gerenciar boolean := false;
  v_itens jsonb[] := '{}';
  v_item jsonb;
  v_pos integer := 0;
  v_exercise_id uuid;
  v_target uuid;
  v_usados uuid[] := '{}';
  v_series integer;
  v_repeticoes integer;
  v_descanso integer;
  v_local text;
  v_dias_item integer[];
  v_ordem integer;
  v_total integer := 0;
begin
  if v_uid is null then
    return jsonb_build_object('ok', false, 'id', null, 'error_code', 'NOT_AUTHENTICATED',
      'error_message', 'Sessão não identificada. Faça login novamente.');
  end if;

  if v_role not in ('admin', 'physio') then
    return jsonb_build_object('ok', false, 'id', null, 'error_code', 'FORBIDDEN',
      'error_message', 'Apenas o profissional responsável pode criar ou editar prescrições.');
  end if;

  if p_patient_id is null then
    return jsonb_build_object('ok', false, 'id', null, 'error_code', 'MISSING_PATIENT_ID',
      'error_message', 'Informe o paciente da prescrição.');
  end if;

  select * into v_patient from public.patients where id = p_patient_id;
  if not found then
    return jsonb_build_object('ok', false, 'id', null, 'error_code', 'PATIENT_NOT_FOUND',
      'error_message', 'Paciente não encontrado.');
  end if;
  if v_patient.physio_id is distinct from v_uid then
    return jsonb_build_object('ok', false, 'id', null, 'error_code', 'FORBIDDEN',
      'error_message', 'Este paciente não pertence à sua clínica.');
  end if;

  if p_titulo is not null then
    v_titulo := nullif(trim(p_titulo), '');
    if v_titulo is null then
      return jsonb_build_object('ok', false, 'id', null, 'error_code', 'MISSING_TITULO',
        'error_message', 'O título da prescrição não pode ficar vazio.');
    end if;
  elsif p_prescription_id is null then
    return jsonb_build_object('ok', false, 'id', null, 'error_code', 'MISSING_TITULO',
      'error_message', 'O título da prescrição é obrigatório.');
  end if;

  if p_data_inicio is not null then
    begin
      v_inicio := nullif(trim(p_data_inicio), '')::date;
    exception when others then
      return jsonb_build_object('ok', false, 'id', null, 'error_code', 'INVALID_DATE',
        'error_message', 'Data de início inválida. Use o formato AAAA-MM-DD.');
    end;
  end if;

  if p_data_fim is not null then
    v_tem_fim := true;
    begin
      v_fim := nullif(trim(p_data_fim), '')::date;
    exception when others then
      return jsonb_build_object('ok', false, 'id', null, 'error_code', 'INVALID_DATE',
        'error_message', 'Data final inválida. Use o formato AAAA-MM-DD.');
    end;
  end if;

  if p_dias_semana is not null then
    v_dias_definidos := true;
    if jsonb_typeof(p_dias_semana) <> 'array' then
      return jsonb_build_object('ok', false, 'id', null, 'error_code', 'INVALID_DIAS_SEMANA',
        'error_message', 'Os dias da semana devem ser uma lista de números de 0 (domingo) a 6 (sábado).');
    end if;
    begin
      v_dias := coalesce((select array_agg(x::int) from jsonb_array_elements_text(p_dias_semana) as x), '{}'::integer[]);
    exception when others then
      return jsonb_build_object('ok', false, 'id', null, 'error_code', 'INVALID_DIAS_SEMANA',
        'error_message', 'Os dias da semana devem ser números de 0 (domingo) a 6 (sábado).');
    end;
    if exists (select 1 from unnest(v_dias) as d where d < 0 or d > 6) then
      return jsonb_build_object('ok', false, 'id', null, 'error_code', 'INVALID_DIAS_SEMANA',
        'error_message', 'Os dias da semana devem estar entre 0 (domingo) e 6 (sábado).');
    end if;
  end if;

  if p_exercicios is not null then
    v_gerenciar := true;
    if jsonb_typeof(p_exercicios) <> 'array' then
      return jsonb_build_object('ok', false, 'id', null, 'error_code', 'INVALID_EXERCISES',
        'error_message', 'A lista de exercícios deve ser uma lista.');
    end if;

    for v_item in select value from jsonb_array_elements(p_exercicios) loop
      v_pos := v_pos + 1;

      if jsonb_typeof(v_item) <> 'object' then
        return jsonb_build_object('ok', false, 'id', null, 'error_code', 'INVALID_EXERCISES',
          'error_message', 'Cada exercício deve ser um objeto com exercise_id, séries, repetições e descanso.');
      end if;

      v_exercise_id := public.ai_uuid(v_item->>'exercise_id');
      if v_exercise_id is null then
        return jsonb_build_object('ok', false, 'id', null, 'error_code', 'MISSING_EXERCISE_ID',
          'error_message', 'Todo exercício precisa de um exercise_id válido. Use a consulta de exercícios para obter os ids.');
      end if;

      if not exists (
        select 1 from public.exercises e
         where e.id = v_exercise_id
           and (e.physio_id = v_uid or e.physio_id is null)
      ) then
        return jsonb_build_object('ok', false, 'id', null, 'error_code', 'EXERCISE_NOT_FOUND',
          'error_message', 'Exercício não encontrado na sua base nem na biblioteca global.');
      end if;

      begin
        v_series := coalesce(nullif(trim(coalesce(v_item->>'series', '')), '')::int, 3);
        v_repeticoes := coalesce(nullif(trim(coalesce(v_item->>'repeticoes', '')), '')::int, 10);
        v_descanso := coalesce(nullif(trim(coalesce(v_item->>'tempo_descanso', '')), '')::int, 60);
        v_ordem := nullif(trim(coalesce(v_item->>'ordem', '')), '')::int;
        v_dias_item := coalesce(
          (select array_agg(x::int) from jsonb_array_elements_text(coalesce(v_item->'dias_semana', '[]'::jsonb)) as x),
          '{}'::integer[]);
      exception when others then
        return jsonb_build_object('ok', false, 'id', null, 'error_code', 'INVALID_EXERCISE_PARAMS',
          'error_message', 'Séries, repetições, descanso, ordem e dias precisam ser números.');
      end;

      if v_series < 1 or v_repeticoes < 1 or v_descanso < 0 then
        return jsonb_build_object('ok', false, 'id', null, 'error_code', 'INVALID_EXERCISE_PARAMS',
          'error_message', 'Séries e repetições devem ser maiores que zero e o descanso não pode ser negativo.');
      end if;

      if exists (select 1 from unnest(v_dias_item) as d where d < 0 or d > 6) then
        return jsonb_build_object('ok', false, 'id', null, 'error_code', 'INVALID_DIAS_SEMANA',
          'error_message', 'Os dias de execução do exercício devem estar entre 0 (domingo) e 6 (sábado).');
      end if;

      v_itens := v_itens || jsonb_build_object(
        'id', nullif(trim(coalesce(v_item->>'id', '')), ''),
        'exercise_id', v_exercise_id,
        'series', v_series,
        'repeticoes', v_repeticoes,
        'tempo_descanso', v_descanso,
        'local_execucao', coalesce(nullif(trim(coalesce(v_item->>'local_execucao', '')), ''), 'estúdio'),
        'dias_semana', to_jsonb(v_dias_item),
        'ordem', coalesce(v_ordem, v_pos)
      );
    end loop;
  end if;

  if p_prescription_id is not null then
    select * into v_exist from public.prescriptions
     where id = p_prescription_id
       and patient_id = p_patient_id
       and physio_id = v_uid;

    if not found then
      return jsonb_build_object('ok', false, 'id', null, 'error_code', 'PRESCRIPTION_NOT_FOUND',
        'error_message', 'Prescrição não encontrada para este paciente.');
    end if;

    v_inicio := coalesce(v_inicio, v_exist.data_inicio, current_date);
    v_fim := case when v_tem_fim then v_fim else v_exist.data_fim end;
    v_titulo_final := coalesce(v_titulo, v_exist.titulo);

    if v_fim is not null and v_fim < v_inicio then
      return jsonb_build_object('ok', false, 'id', null, 'error_code', 'INVALID_PERIOD',
        'error_message', 'A data final não pode ser anterior à data de início.');
    end if;

    update public.prescriptions
       set titulo = v_titulo_final,
           data_inicio = v_inicio,
           data_fim = v_fim,
           dias_semana = case when v_dias_definidos then v_dias else prescriptions.dias_semana end
     where id = v_exist.id;

    v_id := v_exist.id;
  else
    v_inicio := coalesce(v_inicio, current_date);
    v_fim := v_fim;
    v_titulo_final := v_titulo;

    if v_fim is not null and v_fim < v_inicio then
      return jsonb_build_object('ok', false, 'id', null, 'error_code', 'INVALID_PERIOD',
        'error_message', 'A data final não pode ser anterior à data de início.');
    end if;

    insert into public.prescriptions (patient_id, physio_id, titulo, data_inicio, data_fim, dias_semana, status)
    values (p_patient_id, v_uid, v_titulo_final, v_inicio, v_fim, coalesce(v_dias, '{}'::integer[]), 'ativo')
    returning id into v_id;

    v_novo := true;
  end if;

  if v_gerenciar then
    for v_item in select unnest(v_itens) loop
      v_exercise_id := public.ai_uuid(v_item->>'exercise_id');
      v_series := (v_item->>'series')::int;
      v_repeticoes := (v_item->>'repeticoes')::int;
      v_descanso := (v_item->>'tempo_descanso')::int;
      v_local := v_item->>'local_execucao';
      v_ordem := (v_item->>'ordem')::int;
      v_dias_item := coalesce(
        (select array_agg(x::int) from jsonb_array_elements_text(v_item->'dias_semana') as x),
        '{}'::integer[]);

      v_target := null;
      if nullif(v_item->>'id', '') is not null then
        v_target := public.ai_uuid(v_item->>'id');
        if v_target is not null and not exists (
          select 1 from public.prescription_exercises pe
           where pe.id = v_target and pe.prescription_id = v_id
        ) then
          v_target := null;
        end if;
      end if;

      if v_target is null then
        select pe.id into v_target
          from public.prescription_exercises pe
         where pe.prescription_id = v_id
           and pe.exercise_id = v_exercise_id
           and not (pe.id = any(v_usados))
         order by pe.ordem nulls last, pe.created_at
         limit 1;
      end if;

      if v_target is not null then
        update public.prescription_exercises
           set series = v_series,
               repeticoes = v_repeticoes,
               tempo_descanso = v_descanso,
               local_execucao = v_local,
               dias_semana = v_dias_item,
               ordem = v_ordem
         where id = v_target;
      else
        insert into public.prescription_exercises
          (prescription_id, exercise_id, series, repeticoes, tempo_descanso, local_execucao, dias_semana, ordem)
        values (v_id, v_exercise_id, v_series, v_repeticoes, v_descanso, v_local, v_dias_item, v_ordem)
        returning id into v_target;
      end if;

      v_usados := v_usados || v_target;
      v_total := v_total + 1;
    end loop;

    delete from public.prescription_exercises pe
     where pe.prescription_id = v_id
       and not (pe.id = any(v_usados));
  end if;

  return jsonb_build_object(
    'ok', true,
    'id', v_id,
    'error_code', null,
    'error_message', null,
    'acao', case when v_novo then 'criada' else 'atualizada' end,
    'prescription_id', v_id,
    'patient_id', p_patient_id,
    'titulo', v_titulo_final,
    'data_inicio', v_inicio,
    'data_fim', v_fim,
    'total_exercicios', v_total
  );
end;
$function$;