create or replace function public.ai_update_patient(
  p_patient_id uuid,
  p_patologia_principal text default null,
  p_observacoes_clinicas text default null,
  p_status text default null,
  p_nome_completo text default null,
  p_telefone text default null,
  p_documento_cpf text default null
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
  v_status text;
  v_alterados text[] := '{}';
begin
  if v_uid is null then
    return jsonb_build_object('ok', false, 'id', null, 'error_code', 'NOT_AUTHENTICATED',
      'error_message', 'Sessão não identificada. Faça login novamente.');
  end if;

  if v_role not in ('admin', 'physio') then
    return jsonb_build_object('ok', false, 'id', null, 'error_code', 'FORBIDDEN',
      'error_message', 'Apenas o profissional responsável pode editar o cadastro do paciente.');
  end if;

  if p_patient_id is null then
    return jsonb_build_object('ok', false, 'id', null, 'error_code', 'MISSING_PATIENT_ID',
      'error_message', 'Informe o paciente que será atualizado.');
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

  if p_status is not null then
    v_status := lower(trim(p_status));
    if v_status not in ('ativo', 'inativo') then
      return jsonb_build_object('ok', false, 'id', null, 'error_code', 'INVALID_STATUS',
        'error_message', 'A situação do paciente deve ser "ativo" ou "inativo".');
    end if;
  end if;

  if p_nome_completo is not null and trim(p_nome_completo) = '' then
    return jsonb_build_object('ok', false, 'id', null, 'error_code', 'INVALID_NAME',
      'error_message', 'O nome completo não pode ficar vazio.');
  end if;

  if p_patologia_principal is null and p_observacoes_clinicas is null and v_status is null
     and p_nome_completo is null and p_telefone is null and p_documento_cpf is null then
    return jsonb_build_object('ok', false, 'id', null, 'error_code', 'NOTHING_TO_UPDATE',
      'error_message', 'Nenhum campo foi informado para atualização.');
  end if;

  if p_patologia_principal is not null or p_observacoes_clinicas is not null or v_status is not null then
    update public.patients
       set patologia_principal = case when p_patologia_principal is not null then trim(p_patologia_principal) else patients.patologia_principal end,
           observacoes_clinicas = case when p_observacoes_clinicas is not null then p_observacoes_clinicas else patients.observacoes_clinicas end,
           status = coalesce(v_status, patients.status)
     where id = v_patient.id;

    if p_patologia_principal is not null then v_alterados := v_alterados || 'patologia_principal'; end if;
    if p_observacoes_clinicas is not null then v_alterados := v_alterados || 'observacoes_clinicas'; end if;
    if v_status is not null then v_alterados := v_alterados || 'status'; end if;
  end if;

  if p_nome_completo is not null or p_telefone is not null or p_documento_cpf is not null then
    update public.profiles
       set nome_completo = case when p_nome_completo is not null then trim(p_nome_completo) else profiles.nome_completo end,
           telefone = case when p_telefone is not null then trim(p_telefone) else profiles.telefone end,
           documento_cpf = case when p_documento_cpf is not null then trim(p_documento_cpf) else profiles.documento_cpf end,
           updated_at = now()
     where id = v_patient.profile_id;

    if p_nome_completo is not null then v_alterados := v_alterados || 'nome_completo'; end if;
    if p_telefone is not null then v_alterados := v_alterados || 'telefone'; end if;
    if p_documento_cpf is not null then v_alterados := v_alterados || 'documento_cpf'; end if;
  end if;

  return jsonb_build_object(
    'ok', true,
    'id', v_patient.id,
    'error_code', null,
    'error_message', null,
    'acao', 'atualizado',
    'patient_id', v_patient.id,
    'profile_id', v_patient.profile_id,
    'campos_alterados', to_jsonb(v_alterados)
  );
end;
$function$;