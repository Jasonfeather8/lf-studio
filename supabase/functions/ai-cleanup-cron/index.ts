import { serve } from 'https://deno.land/std@0.190.0/http/server.ts';
import { createClient } from 'https://esm.sh/@supabase/supabase-js@2.45.0';

import { corsHeaders, jsonResponse } from '../_shared/http.ts';

/** Conversas sem uso por mais tempo que isto são removidas. */
const RETENTION_DAYS = 60;

/** Nome do segredo compartilhado com o agendador, guardado em public.cron_secrets. */
const CRON_SECRET_NAME = 'ai_cleanup_cron';

serve(async (req) => {
  if (req.method === 'OPTIONS') {
    return new Response(null, { status: 204, headers: corsHeaders });
  }

  if (req.method !== 'POST') {
    return jsonResponse({ error: 'Método não permitido.' }, 405);
  }

  const supabaseUrl = Deno.env.get('SUPABASE_URL') ?? '';
  const serviceRoleKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') ?? '';
  if (!supabaseUrl || !serviceRoleKey) {
    console.error('[ai-cleanup-cron] Missing environment configuration');
    return jsonResponse({ error: 'Serviço indisponível no momento.' }, 500);
  }

  const db = createClient(supabaseUrl, serviceRoleKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  });

  // O segredo esperado vem da variável de ambiente quando ela existe e, na falta
  // dela, da tabela cron_secrets — o mesmo valor que o agendador envia no corpo.
  let expectedSecret = Deno.env.get('AI_CRON_SECRET')?.trim() ?? '';
  if (!expectedSecret) {
    const { data, error } = await db
      .from('cron_secrets')
      .select('secret')
      .eq('name', CRON_SECRET_NAME)
      .maybeSingle();

    if (error) {
      console.error('[ai-cleanup-cron] Failed to read the cron secret', { message: error.message });
      return jsonResponse({ error: 'Serviço indisponível no momento.' }, 500);
    }

    expectedSecret = (data?.secret ?? '').trim();
  }

  if (!expectedSecret) {
    console.error('[ai-cleanup-cron] Cron secret is not configured');
    return jsonResponse({ error: 'Serviço indisponível no momento.' }, 500);
  }

  let payload: Record<string, unknown>;
  try {
    payload = (await req.json()) as Record<string, unknown>;
  } catch {
    return jsonResponse({ error: 'Corpo da requisição inválido.' }, 400);
  }

  const providedSecret = typeof payload.cron_secret === 'string' ? payload.cron_secret : '';
  if (providedSecret !== expectedSecret) {
    console.warn('[ai-cleanup-cron] Invalid cron secret');
    return jsonResponse({ error: 'Acesso não autorizado.' }, 401);
  }

  const cutoff = new Date(Date.now() - RETENTION_DAYS * 24 * 60 * 60 * 1000).toISOString();

  try {
    const { data, error } = await db
      .from('ai_conversations')
      .delete()
      .lt('last_activity_at', cutoff)
      .select('id');

    if (error) {
      console.error('[ai-cleanup-cron] Failed to delete conversations', { message: error.message });
      return jsonResponse({ error: 'Não foi possível limpar as conversas vencidas.' }, 500);
    }

    const removed = data?.length ?? 0;
    console.log('[ai-cleanup-cron] Cleanup finished', { removed, cutoff });

    return jsonResponse({ success: true, removed, cutoff }, 200);
  } catch (error) {
    console.error('[ai-cleanup-cron] Unexpected error', { message: (error as Error)?.message });
    return jsonResponse({ error: 'Não foi possível limpar as conversas vencidas.' }, 500);
  }
});
