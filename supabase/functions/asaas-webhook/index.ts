// Recebe os eventos do Asaas, registra cada um de forma idempotente em
// asaas_webhook_events e atualiza assinaturas e pagamentos locais.
// No painel do Asaas, o token de autenticação precisa ser igual ao segredo ASAAS_WEBHOOK_TOKEN.
import { createClient } from 'https://esm.sh/@supabase/supabase-js@2.45.0';

import { runFinancialAnomalyScan } from '../_shared/financialAnomalies.ts';
import { corsHeaders, jsonResponse } from '../_shared/http.ts';

const FUNCTION_NAME = 'asaas-webhook';

type JsonObject = Record<string, unknown>;

type SubscriptionRow = {
  id: string;
  profile_id: string;
  plan_id: string;
  billing_cycle: string;
  asaas_customer_id: string | null;
  asaas_subscription_id: string | null;
  current_period_end: string | null;
  grace_period_end: string | null;
};

const asObject = (value: unknown): JsonObject | null =>
  value !== null && typeof value === 'object' && !Array.isArray(value) ? (value as JsonObject) : null;

const nonEmptyString = (value: unknown): string | null =>
  typeof value === 'string' && value.length > 0 ? value : null;

const validDate = (value: unknown): string | null => {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return null;
  const date = new Date(`${value}T00:00:00.000Z`);
  return Number.isNaN(date.getTime()) || date.toISOString().slice(0, 10) !== value ? null : value;
};

function addCycle(dateStr: string, cycle: unknown) {
  const date = new Date(`${dateStr}T00:00:00.000Z`);
  const year = date.getUTCFullYear() + (cycle === 'YEARLY' ? 1 : 0);
  const month = date.getUTCMonth() + (cycle === 'YEARLY' ? 0 : 1);
  const day = date.getUTCDate();
  const lastDay = new Date(Date.UTC(year, month + 1, 0)).getUTCDate();
  return new Date(Date.UTC(year, month, Math.min(day, lastDay))).toISOString().slice(0, 10);
}

function parseExternalReference(value: unknown) {
  if (typeof value !== 'string') return null;
  const [profileId, planId, billingCycle, ...extra] = value.split('|');
  if (!profileId || !planId || extra.length || (billingCycle !== 'MONTHLY' && billingCycle !== 'YEARLY')) return null;
  return { profileId, planId, billingCycle };
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response(null, { status: 204, headers: corsHeaders });
  if (req.method !== 'POST') return jsonResponse({ error: 'Método não permitido.' }, 405);

  const webhookToken = Deno.env.get('ASAAS_WEBHOOK_TOKEN');
  if (!webhookToken || req.headers.get('asaas-access-token') !== webhookToken) {
    console.warn(`[${FUNCTION_NAME}] Invalid webhook token`);
    return jsonResponse({ error: 'Invalid token' }, 401);
  }

  try {
    const body = asObject(await req.json());
    const eventId = nonEmptyString(body?.id);
    const event = nonEmptyString(body?.event);
    if (!body || !eventId || !event) return jsonResponse({ error: 'Missing id or event' }, 400);

    const payment = asObject(body.payment);
    const subscription = asObject(body.subscription);
    const supabase = createClient(
      Deno.env.get('SUPABASE_URL') ?? '',
      Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') ?? '',
      { auth: { persistSession: false, autoRefreshToken: false } },
    );

    // Idempotência: cada evento do Asaas é processado uma única vez.
    const { error: eventInsertError } = await supabase
      .from('asaas_webhook_events')
      .insert({ event_id: eventId, event_type: event, payload: body });
    if (eventInsertError?.code === '23505') {
      const { data: existingEvent, error: existingEventError } = await supabase
        .from('asaas_webhook_events')
        .select('processed_at')
        .eq('event_id', eventId)
        .maybeSingle();
      if (existingEventError) throw existingEventError;
      if (existingEvent?.processed_at) {
        console.log(`[${FUNCTION_NAME}] Duplicate event ignored`, { event, eventId });
        return jsonResponse({ received: true, duplicate: true }, 200);
      }
    } else if (eventInsertError) {
      throw eventInsertError;
    }

    const externalReference = parseExternalReference(
      payment?.externalReference ?? subscription?.externalReference,
    );

    const resolveSubscription = async (): Promise<SubscriptionRow | null> => {
      const asaasSubscriptionId = nonEmptyString(payment?.subscription) ?? nonEmptyString(subscription?.id);
      if (asaasSubscriptionId) {
        const { data, error } = await supabase
          .from('subscriptions')
          .select('id, profile_id, plan_id, billing_cycle, asaas_customer_id, asaas_subscription_id, current_period_end, grace_period_end')
          .eq('asaas_subscription_id', asaasSubscriptionId)
          .order('created_at', { ascending: false })
          .limit(1)
          .maybeSingle();
        if (error) throw error;
        if (data) return data as SubscriptionRow;
      }

      if (externalReference) {
        const { data, error } = await supabase
          .from('subscriptions')
          .select('id, profile_id, plan_id, billing_cycle, asaas_customer_id, asaas_subscription_id, current_period_end, grace_period_end')
          .eq('profile_id', externalReference.profileId)
          .in('status', ['ACTIVE', 'OVERDUE', 'PENDING'])
          .order('created_at', { ascending: false })
          .limit(1)
          .maybeSingle();
        if (error) throw error;
        if (data) return data as SubscriptionRow;
      }

      const customerId = nonEmptyString(payment?.customer) ?? nonEmptyString(subscription?.customer);
      if (customerId) {
        const { data, error } = await supabase
          .from('subscriptions')
          .select('id, profile_id, plan_id, billing_cycle, asaas_customer_id, asaas_subscription_id, current_period_end, grace_period_end')
          .eq('asaas_customer_id', customerId)
          .order('created_at', { ascending: false })
          .limit(1)
          .maybeSingle();
        if (error) throw error;
        if (data) return data as SubscriptionRow;
      }

      return null;
    };

    const matchedSubscription = await resolveSubscription();
    if (!matchedSubscription && (payment || subscription)) {
      console.error(`[${FUNCTION_NAME}] Subscription not found for event`, { event, eventId });
      return jsonResponse({ error: 'Assinatura não encontrada para o evento.' }, 500);
    }

    if (matchedSubscription) {
      const updateSubscription = async (values: Record<string, unknown>) => {
        const { error } = await supabase
          .from('subscriptions')
          .update(values)
          .eq('id', matchedSubscription.id);
        if (error) throw error;
      };

      const upsertPayment = async () => {
        const paymentId = nonEmptyString(payment?.id);
        if (!paymentId) return;

        const paymentStatus = nonEmptyString(payment?.status);
        const billingType = nonEmptyString(payment?.billingType);
        const dueDate = validDate(payment?.dueDate);
        const paidAtValue = payment?.paymentDate ?? payment?.clientPaymentDate;
        const paidAt = typeof paidAtValue === 'string' && !Number.isNaN(Date.parse(paidAtValue))
          ? paidAtValue
          : null;
        const invoiceUrl = nonEmptyString(payment?.invoiceUrl);
        const value = typeof payment?.value === 'number' && Number.isFinite(payment.value)
          ? payment.value
          : null;

        const { error } = await supabase
          .from('subscription_payments')
          .upsert({
            subscription_id: matchedSubscription.id,
            asaas_payment_id: paymentId,
            status: paymentStatus,
            billing_type: billingType,
            value,
            due_date: dueDate,
            paid_at: paidAt,
            invoice_url: invoiceUrl,
          }, { onConflict: 'asaas_payment_id' });
        if (error) throw error;
      };

      switch (event) {
        case 'SUBSCRIPTION_CREATED':
        case 'SUBSCRIPTION_UPDATED': {
          const values: Record<string, unknown> = {};
          const subscriptionId = nonEmptyString(subscription?.id);
          const customerId = nonEmptyString(subscription?.customer);
          const value = typeof subscription?.value === 'number' && Number.isFinite(subscription.value)
            ? subscription.value
            : null;
          const cycle = externalReference?.billingCycle
            ?? (subscription?.cycle === 'MONTHLY' || subscription?.cycle === 'YEARLY' ? subscription.cycle : null);

          if (subscriptionId) values.asaas_subscription_id = subscriptionId;
          if (customerId) values.asaas_customer_id = customerId;
          if (value !== null) values.value = value;
          if (cycle) values.billing_cycle = cycle;
          if (externalReference) values.plan_id = externalReference.planId;
          if (subscription?.status === 'ACTIVE') values.status = 'ACTIVE';
          if (subscription?.status === 'INACTIVE') values.status = 'CANCELED';

          if (Object.keys(values).length) await updateSubscription(values);
          break;
        }
        case 'PAYMENT_RECEIVED':
        case 'PAYMENT_CONFIRMED': {
          const values: Record<string, unknown> = { status: 'ACTIVE' };
          const customerId = nonEmptyString(payment?.customer);
          const dueDate = validDate(payment?.dueDate);

          if (externalReference) values.plan_id = externalReference.planId;
          if (customerId) values.asaas_customer_id = customerId;
          if (dueDate) {
            values.current_period_end = addCycle(
              dueDate,
              externalReference?.billingCycle ?? matchedSubscription.billing_cycle,
            );
          }

          await updateSubscription(values);
          await upsertPayment();
          break;
        }
        case 'PAYMENT_OVERDUE':
          await updateSubscription({
            status: 'OVERDUE',
            grace_period_end: matchedSubscription.grace_period_end
              ?? new Date(Date.now() + 7 * 24 * 60 * 60 * 1000).toISOString(),
          });
          await upsertPayment();
          break;
        case 'PAYMENT_REFUNDED':
        case 'PAYMENT_CHARGEBACK_REQUESTED':
          await updateSubscription({ status: 'CANCELED' });
          await upsertPayment();
          break;
        case 'SUBSCRIPTION_DELETED':
        case 'SUBSCRIPTION_INACTIVATED': {
          const values: Record<string, unknown> = {
            asaas_subscription_id: null,
            canceled_at: new Date().toISOString(),
          };

          const periodEnd = matchedSubscription.current_period_end;
          if (!periodEnd || new Date(periodEnd) <= new Date()) {
            const { data: freePlan, error } = await supabase
              .from('plans')
              .select('id')
              .eq('code', 'free')
              .maybeSingle();
            if (error) throw error;
            if (!freePlan?.id) throw new Error('Plano gratuito não encontrado.');
            values.plan_id = freePlan.id;
            values.status = 'ACTIVE';
            values.grace_period_end = null;
          }

          await updateSubscription(values);
          break;
        }
        default:
          break;
      }
    }

    const { error: processedError } = await supabase
      .from('asaas_webhook_events')
      .update({ processed_at: new Date().toISOString() })
      .eq('event_id', eventId);
    if (processedError) throw processedError;

    const ANOMALY_EVENTS = new Set([
      'PAYMENT_OVERDUE',
      'PAYMENT_REFUNDED',
      'PAYMENT_CHARGEBACK_REQUESTED',
      'SUBSCRIPTION_DELETED',
      'SUBSCRIPTION_INACTIVATED',
    ]);

    if (ANOMALY_EVENTS.has(event)) {
      try {
        await runFinancialAnomalyScan(supabase, 60);
      } catch (anomalyError) {
        console.error(`[${FUNCTION_NAME}] Financial anomaly scan failed`, {
          message: anomalyError instanceof Error ? anomalyError.message : String(anomalyError),
        });
      }
    }

    console.log(`[${FUNCTION_NAME}] Event processed`, { event, eventId, matched: !!matchedSubscription });
    return jsonResponse({ received: true }, 200);
  } catch (error) {
    console.error(`[${FUNCTION_NAME}] Error`, { message: error instanceof Error ? error.message : String(error) });
    return jsonResponse({ error: error instanceof Error ? error.message : 'Unexpected error' }, 500);
  }
});
