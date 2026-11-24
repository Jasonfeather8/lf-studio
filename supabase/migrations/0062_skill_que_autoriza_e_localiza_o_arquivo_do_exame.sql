create or replace function public.ai_get_patient_exam_file(p_exam_id uuid, p_expires_in integer default 3600)
returns jsonb
language plpgsql
stable
security definer
set search_path = 'public'
as $function$
declare
  v_uid uuid := auth.uid();
  v_titulo text;
  v_arquivo text;
  v_data timestamptz;
  v_patient uuid;
  v_physio uuid;
  v_profile_id uuid;
  v_path text;
begin
  if v_uid is null then
    raise exception 'Não autenticado.' using errcode = '42501';
  end if;

  select x.titulo, x.arquivo_url, x.data_upload, x.patient_id
    into v_titulo, v_arquivo, v_data, v_patient
    from public.patient_exams x
   where x.id = p_exam_id;

  if v_patient is null then
    raise exception 'Documento não encontrado.' using errcode = 'P0002';
  end if;

  select p.physio_id, p.profile_id
    into v_physio, v_profile_id
    from public.patients p
   where p.id = v_patient;

  if v_physio <> v_uid and v_profile_id <> v_uid then
    raise exception 'Acesso negado a este documento.' using errcode = '42501';
  end if;

  v_path := case
    when v_arquivo is null or v_arquivo = '#' then null
    when v_arquivo like 'http%' then
      case
        when position('/patient-exams/' in v_arquivo) > 0
          then split_part(substring(v_arquivo from position('/patient-exams/' in v_arquivo) + 15), '?', 1)
        else null
      end
    else split_part(v_arquivo, '?', 1)
  end;

  return jsonb_build_object(
    'id', p_exam_id,
    'titulo', v_titulo,
    'enviado_em', v_data,
    'bucket', 'patient-exams',
    'storage_path', v_path,
    'expira_em_segundos', least(greatest(coalesce(p_expires_in, 3600), 60), 86400),
    'disponivel', v_path is not null
  );
end;
$function$;