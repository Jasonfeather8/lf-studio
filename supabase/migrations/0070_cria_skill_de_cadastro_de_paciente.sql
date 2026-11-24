create or replace function public.ai_create_patient(
  p_profile_id uuid,
  p_patologia_principal text default null,
  p_observacoes_clinicas text default null,
  p_physio_id uuid default null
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
  v_owner uuid;
  v_profile public.profiles%rowtype;
  v_id uuid;
begin
  if v_uid is null then
    return jsonb_build_object('ok', false, 'id', null, 'error_code', 'NOT_AUTHENTICATED',
      'error_message', 'Sessão não identificada. Faça login novamente.');
  end if;

  if v_role not in ('admin', 'super_admin') then
    return jsonb_build_object('ok', false, 'id', null, 'error_code', 'FORBIDDEN',
      'error_message', 'Apenas o administrador da clínica pode cadastrar pacientes.');
  end if;

  if p_profile_id is null then
    return jsonb_build_object('ok', false, 'id', null, 'error_code', 'MISSING_PROFILE_ID',
      'error_message', 'Crie primeiro o usuário de acesso do paciente e informe o perfil gerado.');
  end if;

  if v_role = 'admin' then
    v_owner := v_uid;
  else
    v_owner := coalesce(p_physio_id, v_uid);
    if not exists (
      select 1 from public.profiles pr
       where pr.id = v_owner and pr.role in ('admin', 'physio')
    ) then
      return jsonb_build_object('ok', false, 'id', null, 'error_code', 'INVALID_OWNER',
        'error_message', 'Informe a clínica responsável (physio_id de um profissional válido).');
    end if;
  end if;

  select * into v_profile from public.profiles where id = p_profile_id;
  if not found then
    return jsonb_build_object('ok', false, 'id', null, 'error_code', 'PROFILE_NOT_FOUND',
      'error_message', 'Usuário de acesso não encontrado. Crie o usuário antes de cadastrar o paciente.');
  end if;

  if v_profile.role = 'super_admin' then
    return jsonb_build_object('ok', false, 'id', null, 'error_code', 'INVALID_PROFILE',
      'error_message', 'Não é possível cadastrar um superadministrador como paciente.');
  end if;

  if v_role = 'admin' and v_profile.physio_id is not null and v_profile.physio_id <> v_uid then
    return jsonb_build_object('ok', false, 'id', null, 'error_code', 'FORBIDDEN',
      'error_message', 'Este usuário já está vinculado a outra clínica.');
  end if;

  if exists (select 1 from public.patients pa where pa.profile_id = p_profile_id) then
    return jsonb_build_object('ok', false, 'id', null, 'error_code', 'ALREADY_EXISTS',
      'error_message', 'Este usuário já está cadastrado como paciente.');
  end if;

  if v_profile.physio_id is distinct from v_owner then
    update public.profiles
       set physio_id = v_owner,
           updated_at = now()
     where id = p_profile_id;
  end if;

  insert into public.patients (profile_id, physio_id, patologia_principal, observacoes_clinicas, status)
  values (
    p_profile_id,
    v_owner,
    nullif(trim(coalesce(p_patologia_principal, '')), ''),
    nullif(trim(coalesce(p_observacoes_clinicas, '')), ''),
    'ativo'
  )
  returning id into v_id;

  return jsonb_build_object(
    'ok', true,
    'id', v_id,
    'error_code', null,
    'error_message', null,
    'acao', 'criado',
    'patient_id', v_id,
    'profile_id', p_profile_id,
    'physio_id', v_owner,
    'nome_completo', v_profile.nome_completo,
    'email', v_profile.email
  );
end;
$function$;