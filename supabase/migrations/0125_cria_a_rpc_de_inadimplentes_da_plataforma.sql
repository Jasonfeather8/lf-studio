create or replace function public.ai_platform_delinquents(p_dias integer default 15)
returns jsonb
language plpgsql
stable
security definer
set search_path = 'public'
as $function$
declare
  v_uid uuid := auth.uid();
  v_role text := public.current_app_role();
  v_dias integer := least(greatest(coalesce(p_dias, 15), 1), 365);
begin
  if v_uid is null then
    raise exception 'Não autenticado.' using errcode = '42501';
  end if;

  if v_role <> 'super_admin' then
    raise exception 'Acesso restrito ao super administrador.' using errcode = '42501';
  end if;

  return (
    with pendentes as (
      select
        pr.id as profile_id,
        coalesce(pr.nome_completo, 'Sem nome') as nome_completo,
        pr.email,
        coalesce(pl.code, 'sem_plano') as plano,
        coalesce(pl.name, 'Sem plano') as plano_nome,
        coalesce(sp.value, 0) as valor,
        sp.due_date,
        (current_date - sp.due_date)::int as dias_atraso,
        s.status as assinatura_status,
        (select max(l.accessed_at) from public.app_access_logs l where l.profile_id = pr.id) as ultimo_acesso,
        (select count(*) from public.app_access_logs l where l.profile_id = pr.id and l.accessed_at >= sp.due_date::timestamptz)::int as acessos_apos_vencimento
      from public.subscription_payments sp
      join public.subscriptions s on s.id = sp.subscription_id
      join public.profiles pr on pr.id = s.profile_id
      left join public.plans pl on pl.id = s.plan_id
      where sp.paid_at is null
        and sp.status in ('PENDING','OVERDUE')
        and sp.due_date is not null
        and sp.due_date <= current_date - v_dias
    )
    select jsonb_build_object(
      'dias_minimos', v_dias,
      'kpis', jsonb_build_object(
        'total', (select count(*) from pendentes),
        'valor_total', (select coalesce(round(sum(valor), 2), 0) from pendentes),
        'com_acesso_apos_vencimento', (select count(*) from pendentes where acessos_apos_vencimento > 0)
      ),
      'inadimplentes', (
        select coalesce(jsonb_agg(to_jsonb(p) order by p.dias_atraso desc, p.nome_completo), '[]'::jsonb)
        from (
          select * from pendentes order by dias_atraso desc, nome_completo limit 200
        ) p
      )
    )
  );
end;
$function$;