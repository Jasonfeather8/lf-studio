import { createClient } from 'https://esm.sh/@supabase/supabase-js@2.45.0';
import { sendEmail } from '../_shared/email.ts';
import { corsHeaders, jsonResponse } from '../_shared/http.ts';

const CRON_SECRET_NAME = 'abandonment_radar_cron';

const errorMessage = (error: unknown) => error instanceof Error ? error.message : String(error);
const escapeHtml = (value: string) => value
  .replaceAll('&', '&amp;')
  .replaceAll('<', '&lt;')
  .replaceAll('>', '&gt;')
  .replaceAll('"', '&quot;')
  .replaceAll("'", '&#039;');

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
    console.error('[abandonment-radar-cron] Missing Supabase environment configuration');
    return jsonResponse({ error: 'Serviço indisponível no momento.' }, 500);
  }

  const supabase = createClient(supabaseUrl, serviceRoleKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  });

  let expectedSecret = (Deno.env.get('ABANDONMENT_RADAR_CRON_SECRET') ?? Deno.env.get('CRON_SECRET') ?? '').trim();
  if (!expectedSecret) {
    const { data, error } = await supabase
      .from('cron_secrets')
      .select('secret')
      .eq('name', CRON_SECRET_NAME)
      .maybeSingle();

    if (error) {
      console.error('[abandonment-radar-cron] Failed to read the cron secret', { message: error.message });
      return jsonResponse({ error: 'Serviço indisponível no momento.' }, 500);
    }
    expectedSecret = (data?.secret ?? '').trim();
  }

  const headerSecret = req.headers.get('x-cron-secret') ?? '';
  const bodySecret = typeof body.cron_secret === 'string' ? body.cron_secret : '';
  const suppliedSecret = headerSecret || bodySecret;
  if (!expectedSecret || suppliedSecret !== expectedSecret) {
    console.warn('[abandonment-radar-cron] Unauthorized call');
    return jsonResponse({ error: 'Não autorizado.' }, 401);
  }

  const { data, error } = await supabase.rpc('ai_scan_abandonment_radar', { p_dias: 14 });
  if (error) {
    console.error('[abandonment-radar-cron] Abandonment radar scan failed', { message: error.message });
    return jsonResponse({ error: error.message }, 500);
  }

  const result = (data ?? {}) as {
    pacientes_avaliados?: number;
    alertas?: number;
    novos?: number;
    por_profissional?: Array<{
      owner_id: string;
      nome?: string | null;
      email?: string | null;
      total?: number;
      alertas?: Array<{
        novo?: boolean;
        paciente?: string;
        severidade?: string;
        score?: number;
        descricao?: string;
        acao_sugerida?: string;
      }>;
    }>;
  };

  const errors: { owner_id: string; error: string }[] = [];
  let emailsEnviados = 0;
  for (const professional of result.por_profissional ?? []) {
    const newAlerts = (professional.alertas ?? []).filter((alert) => alert.novo === true);
    const email = professional.email?.trim();
    if (newAlerts.length === 0 || !email) continue;

    const total = professional.total ?? 0;
    const isSingular = newAlerts.length === 1;
    const subject = `Radar de Abandono: ${total} paciente${isSingular ? '' : 's'} ${isSingular ? 'precisa' : 'precisam'} de atenção`;
    const firstName = professional.nome?.trim().split(/\s+/)[0];
    const greeting = firstName ? `Olá, ${escapeHtml(firstName)}!` : 'Olá!';
    const alertItems = newAlerts.map((alert) => `
      <li style="margin: 0 0 16px; padding: 0 0 14px; border-bottom: 1px solid #e5e7eb;">
        <div style="font-size: 16px; font-weight: 700; color: #111827;">${escapeHtml(alert.paciente ?? 'Paciente')}</div>
        <div style="margin: 6px 0; color: #b45309; font-weight: 700;">Severidade: ${escapeHtml(alert.severidade ?? '')} · Pontuação: ${alert.score ?? 0}</div>
        <div style="color: #374151; line-height: 1.5;">${escapeHtml(alert.descricao ?? '')}</div>
        <div style="margin-top: 8px; color: #0f766e; line-height: 1.5;"><strong>Ação sugerida:</strong> ${escapeHtml(alert.acao_sugerida ?? '')}</div>
      </li>`).join('');
    const html = `
      <div style="font-family: Arial, sans-serif; color: #1f2937; max-width: 640px; margin: 0 auto; line-height: 1.5;">
        <p style="font-size: 16px;">${greeting}</p>
        <p>O Radar de Abandono identificou pacientes que precisam de atenção:</p>
        <ul style="padding-left: 20px;">${alertItems}</ul>
        <p style="color: #4b5563;">Acesse o painel do aplicativo para ver o Radar de Abandono.</p>
      </div>`;

    try {
      const emailResult = await sendEmail({ to: email, subject, html });
      if (emailResult.ok) {
        emailsEnviados += 1;
      } else {
        errors.push({ owner_id: professional.owner_id, error: emailResult.error });
      }
    } catch (emailError) {
      errors.push({ owner_id: professional.owner_id, error: errorMessage(emailError) });
    }
  }

  const pacientesAvaliados = result.pacientes_avaliados ?? 0;
  const alertas = result.alertas ?? 0;
  const novos = result.novos ?? 0;
  console.log('[abandonment-radar-cron] Scan finished', {
    pacientes_avaliados: pacientesAvaliados,
    alertas,
    novos,
    emails_enviados: emailsEnviados,
    emails_falhos: errors.length,
  });

  return jsonResponse({
    ok: true,
    pacientes_avaliados: pacientesAvaliados,
    alertas,
    novos,
    emails_enviados: emailsEnviados,
    emails_falhos: errors.length,
    erros: errors,
  }, 200);
});
