create or replace function public.ai_abandonment_scores(p_dias integer default 14)
returns table (
  patient_id uuid,
  physio_id uuid,
  paciente_nome text,
  paciente_avatar text,
  physio_nome text,
  physio_email text,
  execucoes_atual integer,
  execucoes_anterior integer,
  borg_atual numeric,
  borg_anterior numeric,
  dor_atual integer,
  dor_anterior integer,
  sessoes_previstas integer,
  dias_sem_registro integer,
  queda_frequencia numeric,
  aumento_esforco numeric,
  dor_crescente numeric,
  sessoes_perdidas numeric,
  inatividade numeric,
  score integer
)
language sql
stable
security definer
set search_path = 'public'
as $function$
with parametros as (
  select least(greatest(coalesce(p_dias, 14), 7), 60) as dias, now() as agora
),
janela as (
  select
    dias,
    agora,
    agora - make_interval(days => dias) as inicio_atual,
    agora - make_interval(days => dias * 2) as inicio_anterior
  from parametros
),
pacientes as (
  select
    p.id as patient_id,
    p.physio_id,
    p.created_at,
    coalesce(pp.nome_completo, 'Paciente') as paciente_nome,
    pp.avatar_url as paciente_avatar,
    coalesce(fp.nome_completo, '') as physio_nome,
    coalesce(fp.email, '') as physio_email
  from public.patients p
  left join public.profiles pp on pp.id = p.profile_id
  left join public.profiles fp on fp.id = p.physio_id
  where p.status = 'ativo'
),
aderencia as (
  select
    a.patient_id,
    (count(*) filter (where a.data_execucao >= j.inicio_atual))::int as execucoes_atual,
    (count(*) filter (where a.data_execucao >= j.inicio_anterior and a.data_execucao < j.inicio_atual))::int as execucoes_anterior,
    avg(a.borg_rating) filter (where a.data_execucao >= j.inicio_atual) as borg_atual,
    avg(a.borg_rating) filter (where a.data_execucao >= j.inicio_anterior and a.data_execucao < j.inicio_atual) as borg_anterior,
    (count(*) filter (where a.data_execucao >= j.inicio_atual and a.sentiu_dor))::int as dor_atual,
    (count(*) filter (where a.data_execucao >= j.inicio_anterior and a.data_execucao < j.inicio_atual and a.sentiu_dor))::int as dor_anterior,
    max(a.data_execucao) as ultimo_registro
  from public.patient_adherence a
  cross join janela j
  where a.data_execucao >= j.inicio_anterior
  group by a.patient_id
),
previsto as (
  select
    pr.patient_id,
    (count(*))::int as sessoes_previstas
  from public.prescriptions pr
  join public.prescription_exercises pe on pe.prescription_id = pr.id
  cross join janela j
  cross join lateral generate_series(
    greatest(pr.data_inicio, j.inicio_atual::date),
    j.agora::date,
    interval '1 day'
  ) as dia
  where pr.status = 'ativo'
    and pr.data_inicio <= j.agora::date
    and (pr.data_fim is null or pr.data_fim >= j.inicio_atual::date)
    and (
      case
        when coalesce(array_length(pe.dias_semana, 1), 0) > 0 then extract(dow from dia)::int = any (pe.dias_semana)
        when coalesce(array_length(pr.dias_semana, 1), 0) > 0 then extract(dow from dia)::int = any (pr.dias_semana)
        else true
      end
    )
  group by pr.patient_id
),
metricas as (
  select
    pac.patient_id,
    pac.physio_id,
    pac.paciente_nome,
    pac.paciente_avatar,
    pac.physio_nome,
    pac.physio_email,
    coalesce(ad.execucoes_atual, 0) as execucoes_atual,
    coalesce(ad.execucoes_anterior, 0) as execucoes_anterior,
    ad.borg_atual,
    ad.borg_anterior,
    coalesce(ad.dor_atual, 0) as dor_atual,
    coalesce(ad.dor_anterior, 0) as dor_anterior,
    coalesce(pv.sessoes_previstas, 0) as sessoes_previstas,
    ad.ultimo_registro,
    j.agora,
    j.dias
  from pacientes pac
  cross join janela j
  left join aderencia ad on ad.patient_id = pac.patient_id
  left join previsto pv on pv.patient_id = pac.patient_id
  where pac.created_at <= j.inicio_atual
),
sinais as (
  select
    m.*,
    case
      when m.execucoes_anterior > 0
        then greatest(0::numeric, least(1::numeric, 1 - (m.execucoes_atual::numeric / m.execucoes_anterior)))
      else 0::numeric
    end as queda_frequencia,
    case
      when m.borg_atual is not null and m.borg_anterior is not null
        then greatest(0::numeric, least(1::numeric, (m.borg_atual - m.borg_anterior) / 3.0))
      else 0::numeric
    end as aumento_esforco,
    case
      when m.execucoes_atual > 0
        then greatest(0::numeric, least(1::numeric, (
          (m.dor_atual::numeric / m.execucoes_atual)
          - (case when m.execucoes_anterior > 0 then m.dor_anterior::numeric / m.execucoes_anterior else 0::numeric end)
        ) / 0.3))
      else 0::numeric
    end as dor_crescente,
    case
      when m.sessoes_previstas > 0
        then greatest(0::numeric, least(1::numeric, (m.sessoes_previstas - m.execucoes_atual)::numeric / m.sessoes_previstas))
      else 0::numeric
    end as sessoes_perdidas,
    case
      when m.ultimo_registro is null then 1::numeric
      else least(1::numeric, (extract(epoch from (m.agora - m.ultimo_registro)) / 86400.0) / m.dias)
    end as inatividade,
    case
      when m.ultimo_registro is null then m.dias
      else floor(extract(epoch from (m.agora - m.ultimo_registro)) / 86400.0)::int
    end as dias_sem_registro
  from metricas m
)
select
  s.patient_id,
  s.physio_id,
  s.paciente_nome,
  s.paciente_avatar,
  s.physio_nome,
  s.physio_email,
  s.execucoes_atual,
  s.execucoes_anterior,
  round(s.borg_atual, 2),
  round(s.borg_anterior, 2),
  s.dor_atual,
  s.dor_anterior,
  s.sessoes_previstas,
  s.dias_sem_registro,
  round(s.queda_frequencia, 3),
  round(s.aumento_esforco, 3),
  round(s.dor_crescente, 3),
  round(s.sessoes_perdidas, 3),
  round(s.inatividade, 3),
  round(
      s.queda_frequencia * 25
    + s.aumento_esforco * 20
    + s.dor_crescente * 20
    + s.sessoes_perdidas * 20
    + s.inatividade * 15
  )::int
from sinais s;
$function$;