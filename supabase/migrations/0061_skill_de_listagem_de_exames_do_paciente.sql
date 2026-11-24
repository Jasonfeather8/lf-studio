create or replace function public.ai_list_patient_exams(p_patient_id uuid)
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
  v_exams jsonb;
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
    limit 100
  ) r;

  return jsonb_build_object(
    'paciente_id', p_patient_id,
    'total', jsonb_array_length(v_exams),
    'exames', v_exams
  );
end;
$function$;