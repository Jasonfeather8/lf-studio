import { supabase } from '@/integrations/supabase/client';
import { Plan, PlanFeature } from '@/types';

export type Subscription = {
  id: string;
  profile_id: string;
  plan_id: string;
  status: 'ACTIVE' | 'OVERDUE' | 'CANCELED' | 'PENDING';
  billing_cycle: 'MONTHLY' | 'YEARLY';
  value: number;
  asaas_customer_id: string | null;
  asaas_subscription_id: string | null;
  current_period_end: string | null;
  grace_period_end: string | null;
  started_at: string | null;
  canceled_at: string | null;
  created_at: string;
  updated_at: string;
};

export type SubscriptionPayment = {
  id: string;
  subscription_id: string;
  asaas_payment_id: string;
  status: string;
  billing_type: string;
  value: number;
  due_date: string;
  paid_at: string | null;
  invoice_url: string | null;
  created_at: string;
};

/** Plano com os benefícios vindos da consulta aninhada do banco. */
export type PlanWithFeatures = Plan & { plan_features: PlanFeature[] };

/** Repassa para a tela a mensagem devolvida pela Edge Function, quando houver. */
async function throwFunctionError(error: { message: string; context?: unknown }): Promise<never> {
  const context = error.context as { json?: () => Promise<{ error?: string }> } | undefined;
  const body = await context?.json?.().catch(() => undefined);
  throw new Error(body?.error ?? error.message);
}

/** Assinatura do profissional, planos disponíveis e histórico de pagamentos. */
export const subscriptionService = {
  getMine: async (): Promise<{ subscription: Subscription; plan: Plan } | null> => {
    const { data: { user }, error: authError } = await supabase.auth.getUser();
    if (authError) throw authError;
    if (!user) throw new Error('Usuário não autenticado.');

    const { data: subscription, error } = await supabase
      .from('subscriptions')
      .select('*')
      .eq('profile_id', user.id)
      .in('status', ['ACTIVE', 'OVERDUE', 'PENDING'])
      .order('created_at', { ascending: false })
      .limit(1)
      .maybeSingle();
    if (error) throw error;
    if (!subscription) return null;

    const { data: plan, error: planError } = await supabase
      .from('plans')
      .select('*')
      .eq('id', subscription.plan_id)
      .single();
    if (planError) throw planError;

    return { subscription: subscription as Subscription, plan: plan as Plan };
  },

  getAvailablePlans: async (): Promise<PlanWithFeatures[]> => {
    const { data, error } = await supabase
      .from('plans')
      .select('*, plan_features(*)')
      .eq('is_active', true)
      .neq('audience', 'internal')
      .order('sort_order');
    if (error) throw error;
    return (data ?? []) as PlanWithFeatures[];
  },

  getPayments: async (subscriptionId: string): Promise<SubscriptionPayment[]> => {
    const { data, error } = await supabase
      .from('subscription_payments')
      .select('*')
      .eq('subscription_id', subscriptionId)
      .order('due_date', { ascending: false });
    if (error) throw error;
    return (data ?? []) as SubscriptionPayment[];
  },

  startCheckout: async (input: {
    plan_id: string;
    billing_cycle: 'MONTHLY' | 'YEARLY';
    billing_type: 'CREDIT_CARD' | 'PIX';
    cpfCnpj: string;
  }): Promise<{ url: string | null; mode: string }> => {
    const { data, error } = await supabase.functions.invoke('asaas-checkout', {
      body: { ...input, return_url: `${window.location.origin}/plan` },
    });
    if (error) await throwFunctionError(error);
    return data as { url: string | null; mode: string };
  },

  cancel: async (): Promise<{ ok: true; accessUntil: string | null }> => {
    const { data, error } = await supabase.functions.invoke('asaas-cancel', { body: {} });
    if (error) await throwFunctionError(error);
    return data as { ok: true; accessUntil: string | null };
  },
};
