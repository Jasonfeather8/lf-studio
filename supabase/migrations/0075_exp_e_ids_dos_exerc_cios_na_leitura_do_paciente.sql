create or replace function public.ai_get_patient_overview(p_patient_id uuid)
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
  v_status text;
  v_patologia text;
  v_obs text;
  v_created timestamptz;
  v_nome text;
  v_cpf text;
  v_telefone text;
  v_email text;
  v_avatar text;
  v_prescriptions jsonb;
  v_exams jsonb;
  v_metrics jsonb;
begin
  if v_uid is null then
    raise exception 'Não autenticado.' using errcode = '42501';
  end if;

  select p.physio_id, p.profile_id, p.status, p.patologia_principal, p.observacoes_clinicas, p.created_at
    into v_physio, v_profile_id, v_status, v_patologia, v_obs, v_created
    from public.patients p
   where p.id = p_patient_id;

  if v_physio is null then
    raise exception 'Paciente não encontrado.' using errcode = 'P0002';
  end if;

  if v_physio <> v_uid and v_profile_id <> v_uid then
    raise exception 'Acesso negado a este paciente.' using errcode = '42501';
  end if;

  select pr.nome_completo, pr.documento_cpf, pr.telefone, pr.email, pr.avatar_url
    into v_nome, v_cpf, v_telefone, v_email, v_avatar
    from public.profiles pr
   where pr.id = v_profile_id;

  select coalesce(jsonb_agg(to_jsonb(r) order by r.data_inicio desc), '[]'::jsonb)
    into v_prescriptions
  from (
    select
      p.id,
      p.titulo,
      p.data_inicio,
      p.data_fim,
      p.dias_semana,
      p.status,
      (
        select coalesce(jsonb_agg(jsonb_build_object(
                 'prescription_exercise_id', pe.id,
                 'exercise_id', pe.exercise_id,
                 'exercicio', e.nome,
                 'series', pe.series,
                 'repeticoes', pe.repeticoes,
                 'tempo_descanso_segundos', pe.tempo_descanso,
                 'local_execucao', pe.local_execucao,
                 'dias_semana', pe.dias_semana,
                 'ordem', pe.ordem
               ) order by pe.ordem), '[]'::jsonb)
          from public.prescription_exercises pe
          join public.exercises e on e.id = pe.exercise_id
         where pe.prescription_id = p.id
      ) as exercicios
    from public.prescriptions p
    where p.patient_id = p_patient_id
      and p.status = 'ativo'
    order by p.data_inicio desc
    limit 20
  ) r;

  select coalesce(jsonb_agg(to_jsonb(r) order by r.data_upload desc), '[]'::jsonb)
    into v_exams
  from (
    select
      x.id,
      x.titulo,
      x.data_upload,
      case
        when lower(coalesce(x.arquivo_url, '')) like '%.pdf%' then 'pdf'
        when lower(coalesce(x.arquivo_url, '')) ~ '\.(png|jpe?g|webp|gif)' then 'imagem'
        else 'arquivo'
      end as tipo
    from public.patient_exams x
    where x.patient_id = p_patient_id
    order by x.data_upload desc
    limit 50
  ) r;

  select jsonb_build_object(
    'periodo_dias', 30,
    'sessoes_registradas', count(*),
    'media_esforco_borg', coalesce(round(avg(a.borg_rating), 1), 0),
    'registros_com_dor', count(*) filter (where a.sentiu_dor),
    'ultimo_registro', max(a.data_execucao)
  )
    into v_metrics
  from public.patient_adherence a
  where a.patient_id = p_patient_id
    and a.data_execucao >= now() - interval '30 days';

  return jsonb_build_object(
    'paciente', jsonb_build_object(
      'id', p_patient_id,
      'nome_completo', v_nome,
      'documento_cpf', v_cpf,
      'telefone', v_telefone,
      'email', v_email,
      'avatar_url', v_avatar,
      'status', v_status,
      'patologia_principal', v_patologia,
      'observacoes_clinicas', v_obs,
      'cadastrado_em', v_created
    ),
    'prescricoes_ativas', v_prescriptions,
    'exames', v_exams,
    'metricas_aderencia_30d', v_metrics
  );
end;
$function$;