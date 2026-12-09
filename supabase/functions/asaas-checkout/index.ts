// Gera a contratação (ou a troca) de plano do profissional.
// O checkout recorrente do Asaas só aceita cartão, então o PIX usa o endpoint de assinaturas.
// Autenticação feita dentro da função (verify_jwt: false).
import { createClient } from 'https://esm.sh/@supabase/supabase-js@2.45.0';

import { asaasCheckoutUrl, asaasFetch } from '../_shared/asaas.ts';
import { corsHeaders, jsonResponse } from '../_shared/http.ts';

const FUNCTION_NAME = 'asaas-checkout';

class RequestError extends Error {
  status: number;
  constructor(message: string, status = 400) {
    super(message);
    this.status = status;
  }
}

const onlyDigits = (value: string | null | undefined) => (value ?? '').replace(/\D/g, '');
const today = () => new Date().toISOString().slice(0, 10);

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response(null, { status: 204, headers: corsHeaders });
  if (req.method !== 'POST') return jsonResponse({ error: 'Método não permitido.' }, 405);

  try {
    const {
      plan_id,
      billing_cycle = 'MONTHLY',
      billing_type = 'CREDIT_CARD',
      cpfCnpj,
      name,
      phone,
      email,
      return_url,
    } = await req.json();

    if (typeof plan_id !== 'string' || !plan_id) throw new RequestError('Plano inválido.');
    if (billing_cycle !== 'MONTHLY' && billing_cycle !== 'YEARLY') throw new RequestError('Ciclo de cobrança inválido.');
    if (return_url !== undefined && typeof return_url !== 'string') throw new RequestError('URL de retorno inválida.');
    if (billing_type !== 'CREDIT_CARD' && billing_type !== 'PIX') throw new RequestError('Forma de pagamento inválida.');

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

    const [{ data: profile, error: profileError }, { data: plan, error: planError }] = await Promise.all([
      adminClient.from('profiles').select('id, nome_completo, email, telefone, documento_cpf').eq('id', user.id).maybeSingle(),
      adminClient.from('plans').select('*').eq('id', plan_id).eq('is_active', true).maybeSingle(),
    ]);
    if (profileError) throw profileError;
    if (!profile) throw new RequestError('Perfil do usuário não encontrado.', 404);
    if (planError) throw planError;
    if (!plan) throw new RequestError('Plano não encontrado ou inativo.');
    if (plan.audience === 'internal') throw new RequestError('Plano indisponível para assinatura.');

    const providedTaxId = onlyDigits(cpfCnpj);
    if (providedTaxId && !profile.documento_cpf) {
      const { error: saveTaxIdError } = await adminClient
        .from('profiles')
        .update({ documento_cpf: providedTaxId })
        .eq('id', user.id);
      if (saveTaxIdError) throw saveTaxIdError;
    }

    const value = billing_cycle === 'YEARLY' ? plan.price_yearly : plan.price_monthly;
    if (billing_cycle === 'YEARLY' && value === null) {
      throw new RequestError('Este plano não possui preço anual.');
    }
    if (typeof value !== 'number' || !Number.isFinite(value)) throw new RequestError('Ciclo de cobrança inválido.');

    const { data: latestSubscription, error: subscriptionError } = await adminClient
      .from('subscriptions')
      .select('asaas_customer_id')
      .eq('profile_id', user.id)
      .not('asaas_customer_id', 'is', null)
      .order('created_at', { ascending: false })
      .limit(1)
      .maybeSingle();
    if (subscriptionError) throw subscriptionError;

    let customer = latestSubscription?.asaas_customer_id as string | null;
    if (!customer) {
      const taxId = onlyDigits(cpfCnpj ?? profile.documento_cpf);
      if (!taxId) throw new RequestError('CPF/CNPJ é obrigatório para gerar o pagamento.');

      const customerData = await asaasFetch('/customers', {
        method: 'POST',
        body: JSON.stringify({
          name: name ?? profile.nome_completo,
          cpfCnpj: taxId,
          email: email ?? profile.email,
          mobilePhone: onlyDigits(phone ?? profile.telefone),
          externalReference: user.id,
        }),
      });
      customer = customerData.id;
      if (typeof customer !== 'string' || !customer) throw new Error('Asaas não retornou o ID do cliente.');

      const { error: saveCustomerError } = await adminClient
        .from('subscriptions')
        .update({ asaas_customer_id: customer })
        .eq('profile_id', user.id);
      if (saveCustomerError) throw saveCustomerError;
    }

    const externalReference = `${user.id}|${plan.id}|${billing_cycle}`;
    const { data: currentSubscription, error: currentSubscriptionError } = await adminClient
      .from('subscriptions')
      .select('id, plan_id, status, billing_cycle, asaas_subscription_id, current_period_end')
      .eq('profile_id', user.id)
      .in('status', ['ACTIVE', 'OVERDUE', 'PENDING'])
      .order('created_at', { ascending: false })
      .limit(1)
      .maybeSingle();
    if (currentSubscriptionError) throw currentSubscriptionError;

    // Já existe assinatura recorrente no Asaas: apenas atualiza o valor/ciclo e o plano local.
    if (currentSubscription?.asaas_subscription_id) {
      await asaasFetch(`/subscriptions/${encodeURIComponent(currentSubscription.asaas_subscription_id)}`, {
        method: 'PUT',
        body: JSON.stringify({
          value,
          cycle: billing_cycle,
          description: plan.name,
          externalReference,
          updatePendingPayments: true,
        }),
      });

      const { error: updateError } = await adminClient
        .from('subscriptions')
        .update({ plan_id: plan.id, billing_cycle, value })
        .eq('id', currentSubscription.id)
        .eq('profile_id', user.id);
      if (updateError) throw updateError;

      let url: string | null = null;
      if (billing_type === 'PIX') {
        const payments = await asaasFetch(`/subscriptions/${encodeURIComponent(currentSubscription.asaas_subscription_id)}/payments`);
        const pendingPayment = payments.data?.find((payment: { status?: string }) =>
          payment.status === 'PENDING' || payment.status === 'OVERDUE');
        url = typeof pendingPayment?.invoiceUrl === 'string' ? pendingPayment.invoiceUrl : null;
      }

      console.log(`[${FUNCTION_NAME}] Subscription updated`, { plan: plan.code, billing_cycle, billing_type });
      return jsonResponse({ mode: 'updated', url }, 200);
    }

    const callbackBase = return_url ?? Deno.env.get('APP_URL') ?? '';
    if (!callbackBase) throw new RequestError('URL de retorno não configurada.');
    const callbackUrl = new URL(callbackBase);
    const successUrl = new URL(callbackUrl);
    const cancelUrl = new URL(callbackUrl);
    const expiredUrl = new URL(callbackUrl);
    successUrl.searchParams.set('payment', 'success');
    cancelUrl.searchParams.set('payment', 'cancel');
    expiredUrl.searchParams.set('payment', 'expired');

    if (billing_type === 'CREDIT_CARD') {
      const checkout = await asaasFetch('/checkouts', {
        method: 'POST',
        body: JSON.stringify({
          billingTypes: ['CREDIT_CARD'],
          chargeTypes: ['RECURRENT'],
          minutesToExpire: 60,
          externalReference,
          callback: {
            successUrl: successUrl.toString(),
            cancelUrl: cancelUrl.toString(),
            expiredUrl: expiredUrl.toString(),
          },
          items: [{
            name: plan.name,
            description: plan.description ?? plan.name,
            quantity: 1,
            value,
          }],
          subscription: { cycle: billing_cycle, nextDueDate: today() },
        }),
      });
      if (typeof checkout.id !== 'string') throw new Error('Asaas não retornou o ID do checkout.');

      console.log(`[${FUNCTION_NAME}] Checkout created`, { plan: plan.code, billing_cycle });
      return jsonResponse({ url: asaasCheckoutUrl(checkout.id), mode: 'checkout' }, 200);
    }

    const subscription = await asaasFetch('/subscriptions', {
      method: 'POST',
      body: JSON.stringify({
        customer,
        billingType: 'PIX',
        nextDueDate: today(),
        value,
        cycle: billing_cycle,
        description: plan.name,
        externalReference,
      }),
    });
    if (typeof subscription.id !== 'string') throw new Error('Asaas não retornou o ID da assinatura.');

    const paymentData = await asaasFetch(`/subscriptions/${encodeURIComponent(subscription.id)}/payments`);
    const invoiceUrl = paymentData.data?.[0]?.invoiceUrl;
    if (typeof invoiceUrl !== 'string' || !invoiceUrl) throw new Error('Asaas não retornou o link de pagamento PIX.');

    console.log(`[${FUNCTION_NAME}] PIX subscription created`, { plan: plan.code, billing_cycle });
    return jsonResponse({ url: invoiceUrl, mode: 'subscription' }, 200);
  } catch (error) {
    const status = error instanceof RequestError ? error.status : 500;
    const message = error instanceof Error ? error.message : 'Erro inesperado ao gerar o pagamento.';
    console.error(`[${FUNCTION_NAME}] Failed to start checkout`, { message });
    return jsonResponse({ error: message }, status);
  }
});
