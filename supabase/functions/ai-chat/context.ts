import type { SupabaseClient, User } from 'https://esm.sh/@supabase/supabase-js@2.45.0';
import type { AppRole, RequesterContext } from './types.ts';

const loadClinicContext = async (db: SupabaseClient, userId: string): Promise<Record<string, unknown>> => {
  const [pacientesAtivos, exerciciosProprios, subscriptionResult] = await Promise.all([
    db.from('patients').select('id', { count: 'exact', head: true }).eq('physio_id', userId).eq('status', 'ativo'),
    db.from('exercises').select('id', { count: 'exact', head: true }).eq('physio_id', userId),
    db
      .from('subscriptions')
      .select('status, billing_cycle, value, current_period_end, plans(name, code, max_patients)')
      .eq('profile_id', userId)
      .order('created_at', { ascending: false })
      .limit(1)
      .maybeSingle(),
  ]);

  const subscription = subscriptionResult.data;
  const plan = (subscription?.plans ?? null) as Record<string, unknown> | null;

  return {
    pacientes_ativos: pacientesAtivos.count ?? 0,
    exercicios_proprios: exerciciosProprios.count ?? 0,
    assinatura: subscription
      ? {
          situacao: subscription.status,
          ciclo: subscription.billing_cycle,
          valor: subscription.value,
          vencimento: subscription.current_period_end,
          plano: plan ? plan.name : null,
          codigo_do_plano: plan ? plan.code : null,
          limite_de_pacientes: plan ? plan.max_patients : null,
        }
      : null,
  };
};

const loadPlatformContext = async (db: SupabaseClient): Promise<Record<string, unknown>> => {
  const [clinicas, pacientes, assinaturasAtivas] = await Promise.all([
    db.from('profiles').select('id', { count: 'exact', head: true }).eq('role', 'admin'),
    db.from('patients').select('id', { count: 'exact', head: true }),
    db.from('subscriptions').select('id', { count: 'exact', head: true }).eq('status', 'ACTIVE'),
  ]);

  return {
    clinicas_cadastradas: clinicas.count ?? 0,
    pacientes_na_plataforma: pacientes.count ?? 0,
    assinaturas_ativas: assinaturasAtivas.count ?? 0,
  };
};

/**
 * Monta os dados do solicitante que acompanham o prompt. O escopo é sempre o
 * do próprio usuário: nada aqui consulta dados de outra clínica.
 */
export async function loadRequesterContext(
  db: SupabaseClient,
  user: User,
  role: AppRole,
): Promise<RequesterContext> {
  const { data: profile } = await db
    .from('profiles')
    .select('nome_completo, email')
    .eq('id', user.id)
    .maybeSingle();

  const clinica =
    role === 'super_admin' ? await loadPlatformContext(db) : await loadClinicContext(db, user.id);

  return {
    papel: role,
    usuario: {
      id: user.id,
      nome_completo: (profile?.nome_completo ?? '') as string,
      email: (profile?.email ?? user.email ?? '') as string,
    },
    clinica,
  };
}

export const loadAssistantSettings = async (
  db: SupabaseClient,
  userId: string,
): Promise<{ customPrompt: string; assistantName: string }> => {
  const { data } = await db
    .from('ai_user_settings')
    .select('custom_prompt, assistant_name')
    .eq('user_id', userId)
    .maybeSingle();

  return {
    customPrompt: ((data?.custom_prompt ?? '') as string).trim(),
    assistantName: ((data?.assistant_name ?? '') as string).trim(),
  };
};
