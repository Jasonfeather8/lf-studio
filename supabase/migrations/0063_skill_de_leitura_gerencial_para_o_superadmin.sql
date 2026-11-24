create or replace function public.ai_admin_overview(p_search text default '', p_limit integer default 100)
returns jsonb
language plpgsql
stable
security definer
set search_path = 'public'
as $function$
declare
  v_uid uuid := auth.uid();
  v_role text := public.current_app_role();
  v_limit integer := least(greatest(coalesce(p_limit, 100), 1), 500);
  v_search text := coalesce(trim(p_search), '');
  v_result jsonb;
begin
  if v_uid is null then
    raise exception 'Não autenticado.' using errcode = '42501';
  end if;

  if v_role <> 'super_admin' then
    raise exception 'Acesso restrito ao super administrador.' using errcode = '42501';
  end if;

  with base as (
    select
      p.id,
      p.nome_completo,
      p.email,
      p.telefone,
      p.role::text as role,
      p.created_at as criado_em,
      s.status as assinatura_status,
      s.billing_cycle,
      s.value as assinatura_valor,
      s.current_period_end,
      s.grace_period_end,
      s.canceled_at as cancelado_em,
      s.started_at as assinatura_iniciada_em,
      pl.code as plano_code,
      pl.name as plano_nome,
      coalesce(pl.price_monthly, 0) as plano_preco_mensal,
      (select count(*) from public.patients pt where pt.physio_id = p.id and pt.status = 'ativo') as pacientes_ativos,
      (select max(l.accessed_at) from public.app_access_logs l where l.profile_id = p.id) as ultimo_acesso,
      (select count(*) from public.app_access_logs l where l.profile_id = p.id and l.accessed_at >= now() - interval '30 days') as acessos_30d
    from public.profiles p
    left join public.subscriptions s on s.profile_id = p.id and s.status in ('ACTIVE','OVERDUE','PENDING')
    left join public.plans pl on pl.id = s.plan_id
    where p.role in ('admin','physio')
  ),
  filtrado as (
    select b.* from base b
    where v_search = ''
       or coalesce(b.nome_completo, '') ilike '%' || v_search || '%'
       or coalesce(b.email, '') ilike '%' || v_search || '%'
  )
  select jsonb_build_object(
    'gerado_em', now(),
    'filtro_busca', nullif(v_search, ''),
    'kpis', jsonb_build_object(
      'total_clientes', (select count(*) from filtrado),
      'clientes_com_plano_pago', (select count(*) from filtrado where plano_preco_mensal > 0),
      'clientes_free', (select count(*) from filtrado where plano_preco_mensal = 0),
      'assinaturas_inadimplentes', (select count(*) from filtrado where assinatura_status in ('OVERDUE','PENDING')),
      'cancelados', (select count(*) from filtrado where cancelado_em is not null),
      'mrr', (select coalesce(round(sum(case when billing_cycle = 'YEARLY' then assinatura_valor / 12 else assinatura_valor end) filter (where plano_preco_mensal > 0), 2), 0) from filtrado)
    ),
    'por_plano', (
      select coalesce(jsonb_agg(to_jsonb(pp) order by pp.clientes desc), '[]'::jsonb)
      from (
        select
          coalesce(plano_code, 'sem_plano') as plano,
          coalesce(plano_nome, 'Sem plano') as plano_nome,
          count(*) as clientes,
          count(*) filter (where cancelado_em is not null) as cancelados,
          coalesce(round(sum(case when billing_cycle = 'YEARLY' then assinatura_valor / 12 else assinatura_valor end), 2), 0) as mrr
        from filtrado
        group by 1, 2
      ) pp
    ),
    'clientes', (
      select coalesce(jsonb_agg(to_jsonb(c) order by c.criado_em desc), '[]'::jsonb)
      from (select * from filtrado order by criado_em desc limit v_limit) c
    ),
    'acessos_ontem', (
      select coalesce(jsonb_agg(to_jsonb(a) order by a.acessos desc), '[]'::jsonb)
      from (
        select pr.nome_completo, pr.email, count(*) as acessos
        from public.app_access_logs l
        join public.profiles pr on pr.id = l.profile_id
        where l.accessed_at >= date_trunc('day', now()) - interval '1 day'
          and l.accessed_at < date_trunc('day', now())
        group by 1, 2
        order by 3 desc
        limit 20
      ) a
    )
  )
  into v_result;

  return v_result;
end;
$function$;