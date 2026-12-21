create or replace function public.ai_scan_abandonment_radar(p_dias integer default 14)
returns jsonb
language plpgsql
security definer
set search_path = 'public'
as $function$
declare
  v_dias integer := least(greatest(coalesce(p_dias, 14), 7), 60);
  v_limiar integer := 30;
  v_semana text := to_char(now(), 'IYYY-IW');
begin
  return (
    with scores as (
      select * from public.ai_abandonment_scores(v_dias)
    ),
    candidatos as (
      select
        s.patient_id,
        s.physio_id,
        s.paciente_nome,
        s.paciente_avatar,
        s.physio_nome,
        s.physio_email,
        s.score,
        s.execucoes_atual,
        s.execucoes_anterior,
        s.borg_atual,
        s.borg_anterior,
        s.dor_atual,
        s.sessoes_previstas,
        s.dias_sem_registro,
        s.queda_frequencia,
        s.aumento_esforco,
        s.dor_crescente,
        s.sessoes_perdidas,
        s.inatividade,
        'radar_abandono:' || s.patient_id::text || ':' || v_semana as dedupe_key,
        case
          when s.score >= 70 then 'critica'
          when s.score >= 50 then 'alta'
          else 'media'
        end as severidade,
        'Risco de abandono: ' || s.paciente_nome as titulo,
        concat_ws(' · ',
          case when s.execucoes_anterior > 0 then
            format('execuções: %s nos últimos %s dias contra %s nos %s anteriores', s.execucoes_atual, v_dias, s.execucoes_anterior, v_dias)
          end,
          case when s.borg_atual is not null then
            format('esforço percebido: %s%s', round(s.borg_atual, 1),
              case when s.borg_anterior is not null then format(' contra %s antes', round(s.borg_anterior, 1)) else '' end)
          end,
          case when s.dor_atual > 0 then format('registros com dor: %s', s.dor_atual) end,
          case when s.sessoes_previstas > s.execucoes_atual then
            format('sessões previstas não realizadas: %s de %s', s.sessoes_previstas - s.execucoes_atual, s.sessoes_previstas)
          end,
          case when s.dias_sem_registro > 0 then format('%s dias sem registro', s.dias_sem_registro) end
        ) as descricao,
        case
          when s.dias_sem_registro >= v_dias then format('Entrar em contato: o paciente está há %s dias sem registrar execuções.', s.dias_sem_registro)
          when s.sessoes_perdidas >= 0.5 then 'Revisar a prescrição e reforçar a rotina: a maior parte das sessões previstas não foi realizada.'
          when s.aumento_esforco >= 0.5 then 'Avaliar a carga do treino: o esforço percebido aumentou.'
          when s.dor_crescente >= 0.5 then 'Verificar a evolução da dor e ajustar a conduta.'
          else 'Conversar com o paciente sobre a rotina de execução.'
        end as acao_sugerida
      from scores s
      where s.score >= v_limiar
        and s.physio_id is not null
    ),
    existentes as (
      select a.dedupe_key
      from public.ai_alerts a
      where a.tipo = 'radar_abandono'
        and a.dedupe_key is not null
    ),
    gravados as (
      insert into public.ai_alerts (scope, tipo, severidade, titulo, descricao, owner_id, patient_id, payload, dedupe_key)
      select
        'clinica',
        'radar_abandono',
        c.severidade,
        c.titulo,
        c.descricao,
        c.physio_id,
        c.patient_id,
        jsonb_build_object(
          'score', c.score,
          'janela_dias', v_dias,
          'execucoes_atual', c.execucoes_atual,
          'execucoes_anterior', c.execucoes_anterior,
          'borg_atual', c.borg_atual,
          'borg_anterior', c.borg_anterior,
          'dor_atual', c.dor_atual,
          'sessoes_previstas', c.sessoes_previstas,
          'dias_sem_registro', c.dias_sem_registro,
          'sinais', jsonb_build_object(
            'queda_frequencia', c.queda_frequencia,
            'aumento_esforco', c.aumento_esforco,
            'dor_crescente', c.dor_crescente,
            'sessoes_perdidas', c.sessoes_perdidas,
            'inatividade', c.inatividade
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
      returning id, owner_id, patient_id, severidade, titulo, descricao, payload, dedupe_key
    ),
    enriquecido as (
      select
        g.id,
        g.owner_id,
        g.patient_id,
        g.severidade,
        g.titulo,
        g.descricao,
        g.payload,
        c.paciente_nome,
        c.paciente_avatar,
        c.physio_nome,
        c.physio_email,
        c.score,
        not exists (select 1 from existentes e where e.dedupe_key = g.dedupe_key) as novo
      from gravados g
      join candidatos c on c.dedupe_key = g.dedupe_key
    )
    select jsonb_build_object(
      'janela_dias', v_dias,
      'limiar', v_limiar,
      'semana', v_semana,
      'pacientes_avaliados', (select count(*) from scores),
      'alertas', (select count(*) from enriquecido),
      'novos', (select count(*) from enriquecido where novo),
      'por_profissional', coalesce((
        select jsonb_agg(
          jsonb_build_object(
            'owner_id', t.owner_id,
            'nome', t.nome,
            'email', t.email,
            'total', t.total,
            'novos', t.novos,
            'alertas', t.alertas
          )
          order by t.criticos desc, t.total desc, t.nome
        )
        from (
          select
            e.owner_id,
            max(e.physio_nome) as nome,
            max(e.physio_email) as email,
            (count(*))::int as total,
            (count(*) filter (where e.novo))::int as novos,
            (count(*) filter (where e.severidade = 'critica'))::int as criticos,
            jsonb_agg(
              jsonb_build_object(
                'id', e.id,
                'patient_id', e.patient_id,
                'paciente', e.paciente_nome,
                'avatar', e.paciente_avatar,
                'severidade', e.severidade,
                'titulo', e.titulo,
                'descricao', e.descricao,
                'score', e.score,
                'acao_sugerida', e.payload ->> 'acao_sugerida',
                'novo', e.novo
              )
              order by e.score desc, e.paciente_nome
            ) as alertas
          from enriquecido e
          group by e.owner_id
        ) t
      ), '[]'::jsonb)
    )
  );
end;
$function$;