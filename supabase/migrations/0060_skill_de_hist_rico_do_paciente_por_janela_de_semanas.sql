create or replace function public.ai_get_patient_history(p_patient_id uuid, p_weeks integer default 8)
returns jsonb
language plpgsql
stable
security definer
set search_path = 'public'
as $function$
declare
  v_uid uuid := auth.uid();
  v_physio uuid;
  v_profile_id uuid;
  v_weeks integer := least(greatest(coalesce(p_weeks, 8), 1), 52);
  v_since timestamptz;
  v_records jsonb;
  v_sessions integer;
  v_avg_borg numeric;
  v_pain integer;
begin
  if v_uid is null then
    raise exception 'Não autenticado.' using errcode = '42501';
  end if;

  select p.physio_id, p.profile_id
    into v_physio, v_profile_id
    from public.patients p
   where p.id = p_patient_id;

  if v_physio is null then
    raise exception 'Paciente não encontrado.' using errcode = 'P0002';
  end if;

  if v_physio <> v_uid and v_profile_id <> v_uid then
    raise exception 'Acesso negado a este paciente.' using errcode = '42501';
  end if;

  v_since := now() - make_interval(weeks => v_weeks);

  select
    coalesce(jsonb_agg(to_jsonb(r) order by r.data_execucao desc), '[]'::jsonb),
    count(*),
    coalesce(round(avg(r.esforco_borg), 1), 0),
    count(*) filter (where r.sentiu_dor)
    into v_records, v_sessions, v_avg_borg, v_pain
  from (
    select
      a.data_execucao,
      e.nome as exercicio,
      pr.titulo as prescricao,
      a.borg_rating as esforco_borg,
      a.sentiu_dor,
      a.dor_relato
    from public.patient_adherence a
    join public.prescription_exercises pe on pe.id = a.prescription_exercise_id
    join public.exercises e on e.id = pe.exercise_id
    join public.prescriptions pr on pr.id = pe.prescription_id
    where a.patient_id = p_patient_id
      and a.data_execucao >= v_since
    order by a.data_execucao desc
    limit 500
  ) r;

  return jsonb_build_object(
    'paciente_id', p_patient_id,
    'janela_semanas', v_weeks,
    'desde', v_since,
    'total_registros', v_sessions,
    'media_esforco_borg', v_avg_borg,
    'registros_com_dor', v_pain,
    'registros', v_records
  );
end;
$function$;