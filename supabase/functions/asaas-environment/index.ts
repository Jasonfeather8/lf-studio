import { createClient } from 'https://esm.sh/@supabase/supabase-js@2.45.0';

import { corsHeaders, jsonResponse } from '../_shared/http.ts';

const FUNCTION_NAME = 'asaas-environment';

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response(null, { status: 204, headers: corsHeaders });
  if (req.method !== 'POST') return jsonResponse({ error: 'Método não permitido.' }, 405);

  try {
    const authorization = req.headers.get('Authorization') ?? '';
    const userClient = createClient(
      Deno.env.get('SUPABASE_URL') ?? '',
      Deno.env.get('SUPABASE_ANON_KEY') ?? '',
      {
        global: { headers: { Authorization: authorization } },
        auth: { persistSession: false, autoRefreshToken: false },
      },
    );
    const { data: { user }, error: authError } = await userClient.auth.getUser();
    if (authError || !user) return jsonResponse({ error: 'Usuário não autenticado.' }, 401);
    if (user.app_metadata?.role !== 'super_admin') {
      return jsonResponse({ error: 'Acesso restrito ao super administrador.' }, 403);
    }

    const configuredBaseUrl = (Deno.env.get('ASAAS_BASE_URL') ?? '').trim();
    const apiKey = (Deno.env.get('ASAAS_API_KEY') ?? '').trim();
    const webhookToken = (Deno.env.get('ASAAS_WEBHOOK_TOKEN') ?? '').trim();
    const ambiente = !configuredBaseUrl
      ? 'nao_configurado'
      : configuredBaseUrl.includes('sandbox')
        ? 'sandbox'
        : 'producao';
    const checkoutHost = ambiente === 'sandbox'
      ? 'https://sandbox.asaas.com'
      : ambiente === 'producao'
        ? 'https://asaas.com'
        : null;

    return jsonResponse({
      ambiente,
      url_base: configuredBaseUrl || null,
      url_checkout: checkoutHost,
      chave_configurada: apiKey.length > 0,
      token_webhook_configurado: webhookToken.length > 0,
    }, 200);
  } catch {
    console.error(`[${FUNCTION_NAME}] Erro inesperado ao consultar o ambiente de cobrança.`);
    return jsonResponse({ error: 'Erro interno ao consultar o ambiente de cobrança.' }, 500);
  }
});
