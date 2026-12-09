create or replace function public.enforce_patient_limit_on_insert()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  patient_limit integer;
  active_patient_count bigint;
begin
  if new.status = 'ativo' then
    select plans.max_patients
      into patient_limit
      from public.subscriptions
      join public.plans on plans.id = subscriptions.plan_id
      where subscriptions.profile_id = new.physio_id
        and subscriptions.status in ('ACTIVE', 'OVERDUE', 'PENDING')
      order by subscriptions.created_at desc
      limit 1;

    if patient_limit is not null then
      select count(*)
        into active_patient_count
        from public.patients
        where physio_id = new.physio_id
          and status = 'ativo';

      if active_patient_count >= patient_limit then
        raise exception 'Limite de pacientes do plano atingido.' using errcode = 'P0001';
      end if;
    end if;
  end if;

  return new;
end;
$$;