create or replace function public.ai_churn_scores(p_dias integer default 30)
returns table (
  profile_id uuid,
  nome_completo text,
  email text,
  telefone text,
  plano text,
  plano_nome text,
  assinatura_status text,
  billing_cycle text,
  assinatura_valor numeric,
  cancelado_em timestamptz,
  pacientes_ativos integer,
  pacientes_atual integer,
  pacientes_anterior integer,
  acessos_atual integer,
  acessos_anterior integer,
  dias_sem_ultimo_acesso integer,
  inadimplencia_dias integer,
  queda_acessos numeric,
  queda_pacientes_novos numeric,
  inatividade numeric,
  inadimplencia numeric,
  cancelamento numeric,
  score integer,
  faixa text,
  sinal_principal text,
  acao_sugerida text
)
language plpgsql
stable
security definer
set search_path = 'public'
as $function$
declare
  v_uid uuid := auth.uid();
  v_role text := public.current_app_role();
  v_dias integer := least(greatest(coalesce(p_dias, 30), 7), 120);
begin
  if v_uid is not null and v_role <> 'super_admin' then
    raise exception 'Acesso restrito ao super administrador.' using errcode = '42501';
  end if;

  return query
  with janela as (
    select
      v_dias as dias,
      now() as agora,
      now() - make_interval(days => v_dias) as inicio_atual,
      now() - make_interval(days => v_dias * 2) as inicio_anterior
  ),
  clinicas as (
    select
      p.id,
      coalesce(p.nome_completo, 'Sem nome') as nome_completo,
      p.email,
      p.telefone,
      p.created_at
    from public.profiles p
    where p.role in ('admin','physio')
  ),
  assinatura as (
    select distinct on (s.profile_id)
      s.profile_id,
      s.status as assinatura_status,
      s.billing_cycle,
      coalesce(s.value, 0) as assinatura_valor,
      s.canceled_at,
      coalesce(pl.code, 'sem_plano') as plano,
      coalesce(pl.name, 'Sem plano') as plano_nome
    from public.subscriptions s
    left join public.plans pl on pl.id = s.plan_id
    where s.status in ('ACTIVE','OVERDUE','PENDING')
    order by s.profile_id, s.started_at desc
  ),
  pacientes as (
    select
      p.physio_id as profile_id,
      count(*) filter (where p.status = 'ativo') as ativos,
      count(*) filter (where p.created_at >= j.inicio_atual) as atual,
      count(*) filter (where p.created_at >= j.inicio_anterior and p.created_at < j.inicio_atual) as anterior
    from public.patients p
    cross join janela j
    group by p.physio_id
  ),
  acessos as (
    select
      l.profile_id,
      count(*) filter (where l.accessed_at >= j.inicio_atual) as atual,
      count(*) filter (where l.accessed_at >= j.inicio_anterior and l.accessed_at < j.inicio_atual) as anterior,
      max(l.accessed_at) as ultimo
    from public.app_access_logs l
    cross join janela j
    group by l.profile_id
  ),
  inadimplencia as (
    select
      s.profile_id,
      max(greatest(0, current_date - sp.due_date)) as dias
    from public.subscription_payments sp
    join public.subscriptions s on s.id = sp.subscription_id
    where sp.paid_at is null
      and sp.status in ('PENDING','OVERDUE')
      and sp.due_date is not null
    group by s.profile_id
  ),
  metricas as (
    select
      c.id as profile_id,
      c.nome_completo,
      c.email,
      c.telefone,
      coalesce(a.plano, 'sem_plano') as plano,
      coalesce(a.plano_nome, 'Sem plano') as plano_nome,
      a.assinatura_status,
      a.billing_cycle,
      coalesce(a.assinatura_valor, 0) as assinatura_valor,
      a.canceled_at as cancelado_em,
      coalesce(pc.ativos, 0)::int as pacientes_ativos,
      coalesce(pc.atual, 0)::int as pacientes_atual,
      coalesce(pc.anterior, 0)::int as pacientes_anterior,
      coalesce(ac.atual, 0)::int as acessos_atual,
      coalesce(ac.anterior, 0)::int as acessos_anterior,
      case
        when ac.ultimo is null then j.dias
        else floor(extract(epoch from (j.agora - ac.ultimo)) / 86400.0)::int
      end as dias_sem_ultimo_acesso,
      coalesce(i.dias, 0)::int as inadimplencia_dias,
      j.dias,
      j.agora
    from clinicas c
    cross join janela j
    left join assinatura a on a.profile_id = c.id
    left join pacientes pc on pc.profile_id = c.id
    left join acessos ac on ac.profile_id = c.id
    left join inadimplencia i on i.profile_id = c.id
    where c.created_at <= j.inicio_anterior
  ),
  sinais as (
    select
      m.*,
      case
        when m.acessos_atual = 0 and m.pacientes_ativos > 0 then 1::numeric
        when m.acessos_anterior > 0
          then greatest(0::numeric, least(1::numeric, 1 - (m.acessos_atual::numeric / m.acessos_anterior)))
        else 0::numeric
      end as s_queda_acessos,
      case
        when m.pacientes_anterior > 0
          then greatest(0::numeric, least(1::numeric, 1 - (m.pacientes_atual::numeric / m.pacientes_anterior)))
        else 0::numeric
      end as s_queda_pacientes,
      least(1::numeric, m.dias_sem_ultimo_acesso::numeric / m.dias) as s_inatividade,
      least(1::numeric, m.inadimplencia_dias::numeric / m.dias) as s_inadimplencia,
      case when m.cancelado_em is not null then 1::numeric else 0::numeric end as s_cancelamento
    from metricas m
  ),
  pontuado as (
    select
      s.*,
      round(
          s.s_queda_acessos * 25
        + s.s_queda_pacientes * 15
        + s.s_inatividade * 25
        + s.s_inadimplencia * 20
        + s.s_cancelamento * 15
      )::int as score,
      case
        when s.s_cancelamento * 15 >= greatest(s.s_queda_acessos * 25, s.s_queda_pacientes * 15, s.s_inatividade * 25, s.s_inadimplencia * 20) then 'cancelamento'
        when s.s_queda_acessos * 25 >= greatest(s.s_inatividade * 25, s.s_queda_pacientes * 15, s.s_inadimplencia * 20) then 'queda_acessos'
        when s.s_inatividade * 25 >= greatest(s.s_queda_pacientes * 15, s.s_inadimplencia * 20) then 'inatividade'
        when s.s_inadimplencia * 20 >= s.s_queda_pacientes * 15 then 'inadimplencia'
        else 'queda_cadastros'
      end as principal
    from sinais s
  ),
  final as (
    select
      pt.*,
      case
        when pt.score >= 70 then 'critica'
        when pt.score >= 50 then 'alta'
        when pt.score >= 30 then 'media'
        else 'baixa'
      end as faixa,
      case pt.principal
        when 'inatividade' then 'inatividade'
        when 'inadimplencia' then 'inadimplência'
        when 'queda_acessos' then 'queda de uso'
        when 'queda_cadastros' then 'queda de cadastros'
        else 'cancelamento'
      end as sinal_principal,
      case pt.principal
        when 'cancelamento' then 'Contato de retenção: a assinatura foi cancelada. Reaproximar a clínica e entender o motivo antes do encerramento.'
        when 'inatividade' then format('Contato de reengajamento: a clínica está há %s dias sem acessar o aplicativo.', pt.dias_sem_ultimo_acesso)
        when 'inadimplencia' then format('Contato financeiro: há %s dias de inadimplência. Regularizar antes de suspender o acesso.', pt.inadimplencia_dias)
        when 'queda_acessos' then 'Contato de acompanhamento: a clínica tem pacientes ativos e não registra uso do aplicativo. Oferecer treinamento de reaproveitamento.'
        else 'Apoio comercial: a clínica reduziu o ritmo de cadastro de pacientes novos. Revisar a proposta de valor e a rotina de uso.'
      end as acao_sugerida
    from pontuado pt
  )
  select
    f.profile_id,
    f.nome_completo,
    f.email,
    f.telefone,
    f.plano,
    f.plano_nome,
    f.assinatura_status,
    f.billing_cycle,
    f.assinatura_valor,
    f.cancelado_em,
    f.pacientes_ativos,
    f.pacientes_atual,
    f.pacientes_anterior,
    f.acessos_atual,
    f.acessos_anterior,
    f.dias_sem_ultimo_acesso,
    f.inadimplencia_dias,
    round(f.s_queda_acessos, 3),
    round(f.s_queda_pacientes, 3),
    round(f.s_inatividade, 3),
    round(f.s_inadimplencia, 3),
    round(f.s_cancelamento, 3),
    f.score,
    f.faixa,
    f.sinal_principal,
    f.acao_sugerida
  from final f;
end;
$function$;