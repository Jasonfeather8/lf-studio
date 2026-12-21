create or replace function public.ai_platform_churn_by_plan(p_periodo text default '12m')
returns jsonb
language plpgsql
stable
security definer
set search_path = 'public'
as $function$
declare
  v_uid uuid := auth.uid();
  v_role text := public.current_app_role();
  v_periodo text := lower(coalesce(nullif(trim(p_periodo), ''), '12m'));
  v_inicio timestamptz;
  v_fim timestamptz := now();
  v_rotulo text;
begin
  if v_uid is null then
    raise exception 'Não autenticado.' using errcode = '42501';
  end if;

  if v_role <> 'super_admin' then
    raise exception 'Acesso restrito ao super administrador.' using errcode = '42501';
  end if;

  case v_periodo
    when 'mes' then v_inicio := date_trunc('month', now()); v_rotulo := 'mês atual';
    when 'mes_anterior' then v_inicio := date_trunc('month', now()) - interval '1 month'; v_fim := date_trunc('month', now()); v_rotulo := 'mês anterior';
    when '30d' then v_inicio := now() - interval '30 days'; v_rotulo := 'últimos 30 dias';
    when '90d' then v_inicio := now() - interval '90 days'; v_rotulo := 'últimos 90 dias';
    when 'ano' then v_inicio := date_trunc('year', now()); v_rotulo := 'ano atual';
    when '12m' then v_inicio := now() - interval '12 months'; v_rotulo := 'últimos 12 meses';
    else raise exception 'Período inválido. Use mes, mes_anterior, 30d, 90d, ano ou 12m.' using errcode = '22023';
  end case;

  return (
    with base as (
      select
        coalesce(pl.code, 'sem_plano') as plano,
        coalesce(pl.name, 'Sem plano') as plano_nome,
        coalesce(pl.price_monthly, 0) as plano_preco,
        s.status as assinatura_status,
        s.billing_cycle,
        coalesce(s.value, 0) as assinatura_valor,
        s.started_at,
        s.canceled_at
      from public.profiles p
      left join lateral (
        select s.*
        from public.subscriptions s
        where s.profile_id = p.id and s.status in ('ACTIVE','OVERDUE','PENDING')
        order by s.started_at desc
        limit 1
      ) s on true
      left join public.plans pl on pl.id = s.plan_id
      where p.role in ('admin','physio')
    )
    select jsonb_build_object(
      'periodo', v_periodo,
      'periodo_rotulo', v_rotulo,
      'por_plano', (
        select coalesce(jsonb_agg(to_jsonb(t) order by t.taxa_cancelamento_pct desc, t.clientes desc), '[]'::jsonb)
        from (
          select
            plano,
            max(plano_nome) as plano_nome,
            count(*) as clientes,
            count(*) filter (where assinatura_status = 'ACTIVE') as ativos,
            count(*) filter (where canceled_at is not null) as cancelados_total,
            count(*) filter (where canceled_at >= v_inicio and canceled_at < v_fim) as cancelados_no_periodo,
            count(*) filter (where started_at >= v_inicio and started_at < v_fim) as novos_no_periodo,
            case when count(*) = 0 then 0 else round((count(*) filter (where canceled_at is not null))::numeric * 100 / count(*), 2) end as taxa_cancelamento_pct,
            coalesce(round(sum(case when billing_cycle = 'YEARLY' then assinatura_valor / 12 else assinatura_valor end) filter (where plano_preco > 0), 2), 0) as mrr
          from base
          group by plano
        ) t
      )
    )
  );
end;
$function$;