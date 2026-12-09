// Rotina diária de cobrança: rebaixa para o plano gratuito as assinaturas vencidas
// (depois do período de graça) e as canceladas pelo próprio profissional, cancelando
// também a assinatura correspondente no Asaas. Disparada pelo agendador do banco.
import { createClient } from 'https://esm.sh/@supabase/supabase-js@2.45.0';

import { asaasFetch } from '../_shared/asaas.ts';
import { corsHeaders, jsonResponse } from '../_shared/http.ts';

const FUNCTION_NAME = 'billing-cron';

/** Nome do segredo compartilhado com o agendador, guardado em public.cron_secrets. */
const CRON_SECRET_NAME = 'billing_cron';

type SubscriptionCandidate = {
  id: string;
  profile_id: string;
  plan_id: string;
  status: string;
  asaas_subscription_id: string | null;
  grace_period_end: string | null;
  current_period_end: string | null;
  canceled_at: string | null;
  updated_at: string;
};

const errorMessage = (error: unknown) => (error instanceof Error ? error.message : String(error));

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response(null, { status: 204, headers: corsHeaders });
  if (req.method !== 'POST') return jsonResponse({ error: 'Método não permitido.' }, 405);

  let body: Record<string, unknown> = {};
  try {
    body = (await req.json()) as Record<string, unknown>;
  } catch {
    body = {};
  }

  const supabaseUrl = Deno.env.get('SUPABASE_URL') ?? '';
  const serviceRoleKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') ?? '';
  if (!supabaseUrl || !serviceRoleKey) {
    console.error(`[${FUNCTION_NAME}] Missing environment configuration`);
    return jsonResponse({ error: 'Serviço indisponível no momento.' }, 500);
  }

  const supabase = createClient(supabaseUrl, serviceRoleKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  });

  // O segredo esperado vem das variáveis de ambiente quando existem e, na falta delas,
  // da tabela cron_secrets — o mesmo valor que o agendador envia no corpo da requisição.
  let expectedSecret = (Deno.env.get('BILLING_CRON_SECRET') ?? Deno.env.get('CRON_SECRET') ?? '').trim();
  if (!expectedSecret) {
    const { data, error } = await supabase
      .from('cron_secrets')
      .select('secret')
      .eq('name', CRON_SECRET_NAME)
      .maybeSingle();

    if (error) {
      console.error(`[${FUNCTION_NAME}] Failed to read the cron secret`, { message: error.message });
      return jsonResponse({ error: 'Serviço indisponível no momento.' }, 500);
    }

    expectedSecret = (data?.secret ?? '').trim();
  }

  if (!expectedSecret) {
    console.error(`[${FUNCTION_NAME}] Cron secret is not configured`);
    return jsonResponse({ error: 'Serviço indisponível no momento.' }, 500);
  }

  const suppliedSecret = req.headers.get('x-cron-secret')
    ?? (typeof body.cron_secret === 'string' ? body.cron_secret : '');
  let authorized = suppliedSecret === expectedSecret;

  // Um super administrador autenticado também pode disparar a rotina manualmente.
  if (!authorized) {
    const anonKey = Deno.env.get('SUPABASE_ANON_KEY') ?? '';
    if (anonKey) {
      const userClient = createClient(supabaseUrl, anonKey, {
        global: { headers: { Authorization: req.headers.get('Authorization') ?? '' } },
        auth: { persistSession: false, autoRefreshToken: false },
      });
      const { data: { user } } = await userClient.auth.getUser();
      authorized = user?.app_metadata?.role === 'super_admin';
    }
  }

  if (!authorized) {
    console.warn(`[${FUNCTION_NAME}] Unauthorized call`);
    return jsonResponse({ error: 'Não autorizado.' }, 401);
  }

  const { data: freePlan, error: freePlanError } = await supabase
    .from('plans')
    .select('id')
    .eq('code', 'free')
    .maybeSingle();
  if (freePlanError) return jsonResponse({ error: freePlanError.message }, 500);
  if (!freePlan) return jsonResponse({ error: 'Plano gratuito não encontrado.' }, 500);

  const { data: subscriptions, error: subscriptionsError } = await supabase
    .from('subscriptions')
    .select('id, profile_id, plan_id, status, asaas_subscription_id, grace_period_end, current_period_end, canceled_at, updated_at');
  if (subscriptionsError) return jsonResponse({ error: subscriptionsError.message }, 500);

  const now = new Date();
  const nowIso = now.toISOString();
  const errors: { id: string; error: string }[] = [];
  let downgraded = 0;
  let canceled = 0;

  const candidates = ((subscriptions ?? []) as SubscriptionCandidate[]).filter((subscription) => {
    const overdueDeadline = subscription.grace_period_end !== null
      ? new Date(subscription.grace_period_end)
      : new Date(new Date(subscription.updated_at).getTime() + 7 * 24 * 60 * 60 * 1000);

    const overdue = subscription.status === 'OVERDUE' && overdueDeadline < now;
    const userCanceled = subscription.canceled_at !== null
      && (subscription.current_period_end === null || new Date(subscription.current_period_end) <= now)
      && subscription.plan_id !== freePlan.id;

    return overdue || userCanceled;
  });

  for (const subscription of candidates) {
    if (subscription.asaas_subscription_id) {
      try {
        await asaasFetch(`/subscriptions/${encodeURIComponent(subscription.asaas_subscription_id)}`, { method: 'DELETE' });
        canceled += 1;
      } catch (error) {
        const message = errorMessage(error);
        // 404 significa que a assinatura já não existe no Asaas: não há cobrança pendente a cancelar.
        if (!message.includes('Asaas 404')) {
          errors.push({ id: subscription.id, error: `Falha ao cancelar no Asaas: ${message}` });
          continue;
        }
      }
    }

    const { error: updateError } = await supabase
      .from('subscriptions')
      .update({
        plan_id: freePlan.id,
        status: 'ACTIVE',
        grace_period_end: null,
        asaas_subscription_id: null,
        canceled_at: subscription.canceled_at ?? nowIso,
        updated_at: nowIso,
      })
      .eq('id', subscription.id)
      .eq('profile_id', subscription.profile_id);

    if (updateError) {
      errors.push({ id: subscription.id, error: `Falha ao atualizar assinatura: ${updateError.message}` });
      continue;
    }

    downgraded += 1;
  }

  console.log(`[${FUNCTION_NAME}] Billing routine finished`, { downgraded, canceled, errors: errors.length });
  return jsonResponse({ ok: true, downgraded, canceled, errors }, 200);
});
