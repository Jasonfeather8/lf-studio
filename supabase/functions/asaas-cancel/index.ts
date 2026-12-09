// Cancela a assinatura recorrente do profissional no Asaas, preservando o acesso
// até o fim do período já pago. Autenticação feita dentro da função (verify_jwt: false).
import { createClient } from 'https://esm.sh/@supabase/supabase-js@2.45.0';

import { asaasFetch } from '../_shared/asaas.ts';
import { corsHeaders, jsonResponse } from '../_shared/http.ts';

const FUNCTION_NAME = 'asaas-cancel';

class RequestError extends Error {
  status: number;
  constructor(message: string, status = 400) {
    super(message);
    this.status = status;
  }
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response(null, { status: 204, headers: corsHeaders });
  if (req.method !== 'POST') return jsonResponse({ error: 'Método não permitido.' }, 405);

  try {
    const supabaseUrl = Deno.env.get('SUPABASE_URL') ?? '';
    const anonKey = Deno.env.get('SUPABASE_ANON_KEY') ?? '';
    const userClient = createClient(supabaseUrl, anonKey, {
      global: { headers: { Authorization: req.headers.get('Authorization') ?? '' } },
      auth: { persistSession: false, autoRefreshToken: false },
    });
    const { data: { user }, error: authError } = await userClient.auth.getUser();
    if (authError || !user) throw new RequestError('Usuário não autenticado.', 401);

    const adminClient = createClient(supabaseUrl, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') ?? '', {
      auth: { persistSession: false, autoRefreshToken: false },
    });

    const { data: subscription, error: subscriptionError } = await adminClient
      .from('subscriptions')
      .select('id, plan_id, asaas_subscription_id, current_period_end')
      .eq('profile_id', user.id)
      .not('asaas_subscription_id', 'is', null)
      .order('created_at', { ascending: false })
      .limit(1)
      .maybeSingle();
    if (subscriptionError) throw subscriptionError;
    if (!subscription?.asaas_subscription_id) return jsonResponse({ ok: true, accessUntil: null }, 200);

    await asaasFetch(`/subscriptions/${encodeURIComponent(subscription.asaas_subscription_id)}`, { method: 'DELETE' });

    const currentPeriodEnd = subscription.current_period_end as string | null;
    const shouldDowngrade = !currentPeriodEnd || new Date(currentPeriodEnd) <= new Date();
    const updateValues: Record<string, unknown> = {
      asaas_subscription_id: null,
      canceled_at: new Date().toISOString(),
    };

    if (shouldDowngrade) {
      const { data: freePlan, error: freePlanError } = await adminClient
        .from('plans')
        .select('id')
        .eq('code', 'free')
        .maybeSingle();
      if (freePlanError) throw freePlanError;
      if (!freePlan) throw new RequestError('Plano gratuito não encontrado.', 500);
      updateValues.plan_id = freePlan.id;
      updateValues.status = 'ACTIVE';
      updateValues.grace_period_end = null;
    }

    const { error: updateError } = await adminClient
      .from('subscriptions')
      .update(updateValues)
      .eq('id', subscription.id)
      .eq('profile_id', user.id);
    if (updateError) throw updateError;

    console.log(`[${FUNCTION_NAME}] Subscription canceled`, { accessUntil: currentPeriodEnd, downgraded: shouldDowngrade });
    return jsonResponse({ ok: true, accessUntil: currentPeriodEnd }, 200);
  } catch (error) {
    const status = error instanceof RequestError ? error.status : 500;
    const message = error instanceof Error ? error.message : 'Erro inesperado ao cancelar a assinatura.';
    console.error(`[${FUNCTION_NAME}] Failed to cancel subscription`, { message });
    return jsonResponse({ error: message }, status);
  }
});
