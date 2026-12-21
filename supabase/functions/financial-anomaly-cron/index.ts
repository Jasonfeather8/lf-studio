import { createClient } from 'https://esm.sh/@supabase/supabase-js@2.45.0';
import { runFinancialAnomalyScan } from '../_shared/financialAnomalies.ts';
import { corsHeaders, jsonResponse } from '../_shared/http.ts';

const CRON_SECRET_NAME = 'financial_anomaly_cron';

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response(null, { status: 204, headers: corsHeaders });
  if (req.method !== 'POST') return jsonResponse({ error: 'Método não permitido.' }, 405);

  let body: Record<string, unknown> = {};
  try {
    const parsed = await req.json();
    if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
      body = parsed as Record<string, unknown>;
    }
  } catch {
    body = {};
  }

  const supabaseUrl = Deno.env.get('SUPABASE_URL') ?? '';
  const serviceRoleKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') ?? '';
  if (!supabaseUrl || !serviceRoleKey) {
    console.error('[financial-anomaly-cron] Missing Supabase environment configuration');
    return jsonResponse({ error: 'Serviço indisponível no momento.' }, 500);
  }

  const db = createClient(supabaseUrl, serviceRoleKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
  const envSecret = (
    Deno.env.get('FINANCIAL_ANOMALY_CRON_SECRET')
    ?? Deno.env.get('CRON_SECRET')
    ?? ''
  ).trim();

  const { data: storedSecret, error: storedSecretError } = await db
    .from('cron_secrets')
    .select('secret')
    .eq('name', CRON_SECRET_NAME)
    .maybeSingle();

  if (storedSecretError) {
    console.error('[financial-anomaly-cron] Failed to read the cron secret', {
      message: storedSecretError.message,
    });
    return jsonResponse({ error: 'Serviço indisponível no momento.' }, 500);
  }

  const acceptedSecrets = [envSecret, (storedSecret?.secret ?? '').trim()]
    .filter((value) => value.length > 0);
  const headerSecret = req.headers.get('x-cron-secret') ?? '';
  const bodySecret = typeof body.cron_secret === 'string' ? body.cron_secret : '';
  const suppliedSecret = (headerSecret || bodySecret).trim();
  if (acceptedSecrets.length === 0 || !acceptedSecrets.includes(suppliedSecret)) {
    console.warn('[financial-anomaly-cron] Unauthorized call', {
      segredos_aceitos: acceptedSecrets.length,
      recebido_tamanho: suppliedSecret.length,
      via: headerSecret ? 'cabecalho' : (bodySecret ? 'corpo' : 'nenhum'),
    });
    return jsonResponse({ error: 'Não autorizado.' }, 401);
  }

  const summary = await runFinancialAnomalyScan(db, 60);
  console.log('[financial-anomaly-cron] Scan finished', summary);
  return jsonResponse({ ok: true, ...summary }, 200);
});
