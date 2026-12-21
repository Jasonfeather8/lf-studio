CREATE OR REPLACE FUNCTION public.ai_get_evolution_report(p_patient_id uuid, p_weeks integer DEFAULT 8)
RETURNS jsonb
LANGUAGE plpgsql
STABLE SECURITY DEFINER
SET search_path TO 'public'
AS $function$
declare
  v_uid uuid := auth.uid();
  v_role text := public.current_app_role();
  v_physio uuid;
  v_profile_id uuid;
  v_patologia text;
  v_patient_name text;
  v_prof_name text;
  v_weeks integer := least(greatest(coalesce(p_weeks, 8), 1), 26);
  v_end date;
  v_start date;
  v_sessoes integer;
  v_registros integer;
  v_media_borg numeric;
  v_dor integer;
  v_esperadas integer;
  v_adesao integer;
  v_semanas jsonb;
  v_observacoes jsonb;
begin
  if v_uid is null then
    raise exception 'Não autenticado.' using errcode = '42501';
  end if;

  select p.physio_id, p.profile_id, p.patologia_principal
    into v_physio, v_profile_id, v_patologia
    from public.patients p
   where p.id = p_patient_id;

  if v_physio is null then
    raise exception 'Paciente não encontrado.' using errcode = 'P0002';
  end if;

  if v_role <> 'admin' or v_physio <> v_uid then
    raise exception 'Acesso negado a este paciente.' using errcode = '42501';
  end if;

  select pr.nome_completo into v_patient_name from public.profiles pr where pr.id = v_profile_id;
  select pr.nome_completo into v_prof_name from public.profiles pr where pr.id = v_physio;

  v_end := current_date;
  v_start := v_end - (v_weeks * 7 - 1);

  select
    count(distinct date_trunc('day', a.data_execucao)::date),
    count(*),
    coalesce(round(avg(a.borg_rating)::numeric, 1), 0),
    count(*) filter (where a.sentiu_dor)
    into v_sessoes, v_registros, v_media_borg, v_dor
    from public.patient_adherence a
   where a.patient_id = p_patient_id
     and a.data_execucao >= v_start
     and a.data_execucao < (v_end + 1);

  select count(*)
    into v_esperadas
    from generate_series(v_start, v_end, interval '1 day') as gs
   where exists (
     select 1
       from public.prescriptions pr
      where pr.patient_id = p_patient_id
        and pr.status = 'ativo'
        and gs::date >= pr.data_inicio
        and (pr.data_fim is null or gs::date <= pr.data_fim)
        and extract(dow from gs)::int = any (pr.dias_semana)
   );

  v_adesao := case
    when v_esperadas > 0 then least(100, round((v_sessoes::numeric / v_esperadas) * 100))
    else 0
  end;

  with semanas as (
    select
      i,
      (v_end - ((v_weeks - i) * 7 - 1)) as inicio,
      (v_end - ((v_weeks - i - 1) * 7)) as fim
    from generate_series(0, v_weeks - 1) as i
  ),
  execucoes as (
    select
      s.i,
      count(distinct date_trunc('day', a.data_execucao)::date) as sessoes,
      coalesce(round(avg(a.borg_rating)::numeric, 1), 0) as media_borg,
      count(*) filter (where a.sentiu_dor) as episodios_dor
    from semanas s
    left join public.patient_adherence a
      on a.patient_id = p_patient_id
     and a.data_execucao >= s.inicio
     and a.data_execucao < (s.fim + 1)
    group by s.i
  ),
  esperadas as (
    select s.i, count(d.dia) as dias_esperados
    from semanas s
    left join lateral (
      select gs::date as dia
      from generate_series(s.inicio, s.fim, interval '1 day') as gs
      where exists (
        select 1
          from public.prescriptions pr
         where pr.patient_id = p_patient_id
           and pr.status = 'ativo'
           and gs::date >= pr.data_inicio
           and (pr.data_fim is null or gs::date <= pr.data_fim)
           and extract(dow from gs)::int = any (pr.dias_semana)
      )
    ) d on true
    group by s.i
  )
  select jsonb_agg(
           jsonb_build_object(
             'rotulo', 'Sem ' || (s.i + 1),
             'inicio', s.inicio,
             'fim', s.fim,
             'sessoes', coalesce(e.sessoes, 0),
             'esperadas', coalesce(esp.dias_esperados, 0),
             'adesao', case
               when coalesce(esp.dias_esperados, 0) > 0
                 then least(100, round((coalesce(e.sessoes, 0)::numeric / esp.dias_esperados) * 100))
               else 0
             end,
             'media_borg', coalesce(e.media_borg, 0),
             'episodios_dor', coalesce(e.episodios_dor, 0)
           )
           order by s.i
         )
    into v_semanas
    from semanas s
    left join execucoes e on e.i = s.i
    left join esperadas esp on esp.i = s.i;

  select coalesce(jsonb_agg(t.dor_relato), '[]'::jsonb)
    into v_observacoes
    from (
      select a.dor_relato
        from public.patient_adherence a
       where a.patient_id = p_patient_id
         and a.data_execucao >= v_start
         and a.dor_relato is not null
         and btrim(a.dor_relato) <> ''
       order by a.data_execucao desc
       limit 8
    ) t;

  return jsonb_build_object(
    'paciente', jsonb_build_object(
      'nome', v_patient_name,
      'patologia_principal', v_patologia
    ),
    'profissional', jsonb_build_object('nome', v_prof_name),
    'janela_semanas', v_weeks,
    'periodo', jsonb_build_object('inicio', v_start, 'fim', v_end),
    'totais', jsonb_build_object(
      'sessoes', v_sessoes,
      'dias_esperados', v_esperadas,
      'adesao', v_adesao,
      'registros', v_registros,
      'media_borg', v_media_borg,
      'registros_com_dor', v_dor
    ),
    'semanas', coalesce(v_semanas, '[]'::jsonb),
    'observacoes_dor', v_observacoes
  );
end;
$function$;