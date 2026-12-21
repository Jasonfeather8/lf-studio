create or replace function public.ai_scan_financial_anomalies(p_janela_dias integer default 60)
returns jsonb
language plpgsql
security definer
set search_path = 'public'
as $function$
declare
  v_dias integer := least(greatest(coalesce(p_janela_dias, 60), 7), 365);
  v_limiar_falhas integer := 3;
  v_dias_cancelamento integer := 30;
  v_resultado jsonb;
begin
  with clinicas as (
    select
      p.id,
      coalesce(p.nome_completo, 'Sem nome') as nome_completo,
      p.email
    from public.profiles p
  ),
  falhas as (
    select
      s.id as subscription_id,
      s.profile_id,
      count(*)::int as falhas,
      coalesce(sum(sp.value), 0)::numeric as valor_aberto,
      min(sp.due_date) as primeira_falha,
      max(sp.due_date) as ultima_falha
    from public.subscriptions s
    join public.subscription_payments sp on sp.subscription_id = s.id
    where sp.paid_at is null
      and sp.status in ('OVERDUE','PENDING')
      and sp.due_date is not null
      and sp.due_date >= (current_date - v_dias)
    group by s.id, s.profile_id
    having count(*) >= v_limiar_falhas
  ),
  estornos as (
    select distinct on (sp.asaas_payment_id)
      sp.asaas_payment_id,
      ev.event_type,
      ev.created_at as evento_em,
      sp.subscription_id,
      sp.status as payment_status,
      sp.value,
      sp.due_date,
      s.profile_id
    from public.asaas_webhook_events ev
    join public.subscription_payments sp on sp.asaas_payment_id = (ev.payload -> 'payment' ->> 'id')
    join public.subscriptions s on s.id = sp.subscription_id
    where ev.event_type in ('PAYMENT_REFUNDED','PAYMENT_CHARGEBACK_REQUESTED')
      and ev.created_at >= (now() - make_interval(days => v_dias))
      and sp.asaas_payment_id is not null
    order by sp.asaas_payment_id, ev.created_at desc
  ),
  cancelamentos as (
    select
      s.id as subscription_id,
      s.profile_id,
      s.started_at,
      s.canceled_at,
      greatest(0, floor(extract(epoch from (s.canceled_at - s.started_at)) / 86400.0)::int) as dias_ativos,
      s.value
    from public.subscriptions s
    where s.canceled_at is not null
      and s.canceled_at >= (now() - make_interval(days => v_dias))
      and s.canceled_at - s.started_at < make_interval(days => v_dias_cancelamento)
  ),
  candidatos as (
    select
      'financeiro:falhas:' || f.subscription_id::text as dedupe_key,
      'falhas_cobranca'::text as tipo_anomalia,
      case when f.falhas >= 5 then 'alta' else 'media' end as severidade,
      'Falhas repetidas de cobrança'::text as titulo,
      format('%s tem %s cobranças em aberto nos últimos %s dias.', c.nome_completo, f.falhas, v_dias) as descricao,
      f.profile_id as subject_profile_id,
      jsonb_build_object(
        'tipo_anomalia', 'falhas_cobranca',
        'subscription_id', f.subscription_id,
        'falhas', f.falhas,
        'valor', f.valor_aberto,
        'primeira_falha', f.primeira_falha,
        'ultima_falha', f.ultima_falha,
        'plano', pl.code,
        'plano_nome', pl.name,
        'janela_dias', v_dias
      ) as payload
    from falhas f
    join clinicas c on c.id = f.profile_id
    join public.subscriptions s on s.id = f.subscription_id
    left join public.plans pl on pl.id = s.plan_id
    union all
    select
      'financeiro:estorno:' || e.asaas_payment_id,
      case when e.event_type = 'PAYMENT_REFUNDED' then 'estorno' else 'chargeback' end,
      case when e.event_type = 'PAYMENT_REFUNDED' then 'alta' else 'critica' end,
      case when e.event_type = 'PAYMENT_REFUNDED' then 'Estorno de pagamento' else 'Chargeback solicitado' end,
      format('%s registrou %s no pagamento com vencimento em %s.',
        c.nome_completo,
        case when e.event_type = 'PAYMENT_REFUNDED' then 'um estorno' else 'um chargeback' end,
        to_char(e.due_date, 'DD/MM/YYYY')
      ),
      e.profile_id,
      jsonb_build_object(
        'tipo_anomalia', case when e.event_type = 'PAYMENT_REFUNDED' then 'estorno' else 'chargeback' end,
        'subscription_id', e.subscription_id,
        'asaas_payment_id', e.asaas_payment_id,
        'status', e.payment_status,
        'valor', e.value,
        'due_date', e.due_date,
        'evento_em', e.evento_em,
        'plano', pl.code,
        'plano_nome', pl.name,
        'janela_dias', v_dias
      )
    from estornos e
    join clinicas c on c.id = e.profile_id
    join public.subscriptions s on s.id = e.subscription_id
    left join public.plans pl on pl.id = s.plan_id
    union all
    select
      'financeiro:cancelamento:' || ca.subscription_id::text,
      'cancelamento_rapido',
      'alta',
      'Cancelamento logo após o início',
      format('%s cancelou a assinatura após %s dias de uso.', c.nome_completo, ca.dias_ativos),
      ca.profile_id,
      jsonb_build_object(
        'tipo_anomalia', 'cancelamento_rapido',
        'subscription_id', ca.subscription_id,
        'dias_ativos', ca.dias_ativos,
        'iniciado_em', ca.started_at,
        'cancelado_em', ca.cancelado_at,
        'valor', ca.value,
        'plano', pl.code,
        'plano_nome', pl.name,
        'janela_dias', v_dias
      )
    from cancelamentos ca
    join clinicas c on c.id = ca.profile_id
    join public.subscriptions s on s.id = ca.subscription_id
    left join public.plans pl on pl.id = s.plan_id
  ),
  existentes as (
    select a.dedupe_key
    from public.ai_alerts a
    where a.tipo = 'anomalia_financeira'
      and a.dedupe_key is not null
  ),
  gravados as (
    insert into public.ai_alerts (scope, tipo, severidade, titulo, descricao, owner_id, patient_id, subject_profile_id, payload, dedupe_key)
    select
      'plataforma',
      'anomalia_financeira',
      cd.severidade,
      cd.titulo,
      cd.descricao,
      null,
      null,
      cd.subject_profile_id,
      cd.payload,
      cd.dedupe_key
    from candidatos cd
    on conflict (dedupe_key) where dedupe_key is not null
    do update set
      severidade = excluded.severidade,
      titulo = excluded.titulo,
      descricao = excluded.descricao,
      payload = excluded.payload,
      updated_at = now()
    returning id, subject_profile_id, dedupe_key, severidade, titulo, descricao, payload
  ),
  enriquecido as (
    select
      g.id,
      g.subject_profile_id,
      g.severidade,
      g.titulo,
      g.descricao,
      g.payload,
      c.nome_completo,
      c.email,
      (g.payload ->> 'tipo_anomalia') as tipo_anomalia,
      (g.payload ->> 'plano_nome') as plano_nome,
      nullif(g.payload ->> 'valor', '')::numeric as valor,
      not exists (select 1 from existentes e where e.dedupe_key = g.dedupe_key) as novo
    from gravados g
    join clinicas c on c.id = g.subject_profile_id
  )
  select jsonb_build_object(
    'janela_dias', v_dias,
    'limiar_falhas', v_limiar_falhas,
    'dias_cancelamento', v_dias_cancelamento,
    'anomalias', (select count(*) from enriquecido),
    'novos', (select count(*) from enriquecido where novo),
    'lista', coalesce((
      select jsonb_agg(
        jsonb_build_object(
          'alert_id', e.id,
          'profile_id', e.subject_profile_id,
          'nome', e.nome_completo,
          'email', e.email,
          'tipo_anomalia', e.tipo_anomalia,
          'plano', e.plano_nome,
          'severidade', e.severidade,
          'titulo', e.titulo,
          'descricao', e.descricao,
          'valor', e.valor,
          'novo', e.novo
        )
        order by
          case e.severidade
            when 'critica' then 4
            when 'alta' then 3
            when 'media' then 2
            else 1
          end desc,
          e.titulo,
          e.nome_completo
      )
      from enriquecido e
    ), '[]'::jsonb)
  )
  into v_resultado;

  return v_resultado;
end;
$function$;