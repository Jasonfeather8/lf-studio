create or replace function public.ai_scan_churn_risk(p_dias integer default 30)
returns jsonb
language plpgsql
security definer
set search_path = 'public'
as $function$
declare
  v_dias integer := least(greatest(coalesce(p_dias, 30), 7), 120);
  v_limiar integer := 40;
  v_semana text := to_char(now(), 'IYYY-IW');
begin
  return (
    with scores as (
      select * from public.ai_churn_scores(v_dias)
    ),
    candidatos as (
      select
        s.*,
        'churn_risco:' || s.profile_id::text || ':' || v_semana as dedupe_key,
        'Risco de churn: ' || s.nome_completo as titulo,
        concat_ws(' · ',
          format('acessos: %s nos últimos %s dias contra %s nos %s anteriores', s.acessos_atual, v_dias, s.acessos_anterior, v_dias),
          case when s.dias_sem_ultimo_acesso > 0 then format('%s dias sem acesso', s.dias_sem_ultimo_acesso) end,
          case when s.inadimplencia_dias > 0 then format('inadimplência: %s dias', s.inadimplencia_dias) end,
          format('pacientes ativos: %s', s.pacientes_ativos),
          case when s.cancelado_em is not null then 'assinatura cancelada' end
        ) as descricao
      from scores s
      where s.score >= v_limiar
    ),
    existentes as (
      select a.dedupe_key
      from public.ai_alerts a
      where a.tipo = 'churn_risco'
        and a.dedupe_key is not null
    ),
    gravados as (
      insert into public.ai_alerts (scope, tipo, severidade, titulo, descricao, owner_id, patient_id, subject_profile_id, payload, dedupe_key)
      select
        'plataforma',
        'churn_risco',
        c.faixa,
        c.titulo,
        c.descricao,
        null,
        null,
        c.profile_id,
        jsonb_build_object(
          'score', c.score,
          'faixa', c.faixa,
          'sinal_principal', c.sinal_principal,
          'plano', c.plano,
          'plano_nome', c.plano_nome,
          'assinatura_status', c.assinatura_status,
          'billing_cycle', c.billing_cycle,
          'assinatura_valor', c.assinatura_valor,
          'pacientes_ativos', c.pacientes_ativos,
          'acessos_atual', c.acessos_atual,
          'acessos_anterior', c.acessos_anterior,
          'dias_sem_ultimo_acesso', c.dias_sem_ultimo_acesso,
          'inadimplencia_dias', c.inadimplencia_dias,
          'janela_dias', v_dias,
          'sinais', jsonb_build_object(
            'queda_acessos', c.queda_acessos,
            'queda_pacientes_novos', c.queda_pacientes_novos,
            'inatividade', c.inatividade,
            'inadimplencia', c.inadimplencia,
            'cancelamento', c.cancelamento
          ),
          'acao_sugerida', c.acao_sugerida
        ),
        c.dedupe_key
      from candidatos c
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
        c.plano_nome,
        c.score,
        c.faixa,
        c.sinal_principal,
        c.acao_sugerida,
        not exists (select 1 from existentes e where e.dedupe_key = g.dedupe_key) as novo
      from gravados g
      join candidatos c on c.dedupe_key = g.dedupe_key
    )
    select jsonb_build_object(
      'janela_dias', v_dias,
      'limiar', v_limiar,
      'semana', v_semana,
      'clientes_avaliados', (select count(*) from scores),
      'alertas', (select count(*) from enriquecido),
      'novos', (select count(*) from enriquecido where novo),
      'lista', coalesce((
        select jsonb_agg(
          jsonb_build_object(
            'alert_id', e.id,
            'profile_id', e.subject_profile_id,
            'nome', e.nome_completo,
            'email', e.email,
            'plano', e.plano_nome,
            'score', e.score,
            'faixa', e.faixa,
            'severidade', e.severidade,
            'titulo', e.titulo,
            'descricao', e.descricao,
            'sinal_principal', e.sinal_principal,
            'acao_sugerida', e.acao_sugerida,
            'novo', e.novo
          )
          order by e.score desc, e.nome_completo
        )
        from enriquecido e
      ), '[]'::jsonb)
    )
  );
end;
$function$;