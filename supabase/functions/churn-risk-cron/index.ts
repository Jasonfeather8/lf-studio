import { createClient } from 'https://esm.sh/@supabase/supabase-js@2.45.0';
import { sendEmail } from '../_shared/email.ts';
import { corsHeaders, jsonResponse } from '../_shared/http.ts';
import { AIRequestError, requestChatCompletion, readApiKey, readModels } from '../_shared/openai.ts';

const CRON_SECRET_NAME = 'churn_risk_cron';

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
    console.error('[churn-risk-cron] Missing Supabase environment configuration');
    return jsonResponse({ error: 'Serviço indisponível no momento.' }, 500);
  }

  const supabase = createClient(supabaseUrl, serviceRoleKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  });

  const envSecret = (Deno.env.get('CHURN_RISK_CRON_SECRET') ?? Deno.env.get('CRON_SECRET') ?? '').trim();

  // O agendador grava o segredo em public.cron_secrets e envia esse valor no corpo da requisição.
  // A variável de ambiente continua aceita para permitir rotação sem alterar o agendador.
  const { data: storedSecret, error: storedSecretError } = await supabase
    .from('cron_secrets')
    .select('secret')
    .eq('name', CRON_SECRET_NAME)
    .maybeSingle();

  if (storedSecretError) {
    console.error('[churn-risk-cron] Failed to read the cron secret', { message: storedSecretError.message });
    return jsonResponse({ error: 'Serviço indisponível no momento.' }, 500);
  }

  const acceptedSecrets = [envSecret, (storedSecret?.secret ?? '').trim()]
    .filter((value) => value.length > 0);

  const headerSecret = req.headers.get('x-cron-secret') ?? '';
  const bodySecret = typeof body.cron_secret === 'string' ? body.cron_secret : '';
  const suppliedSecret = (headerSecret || bodySecret).trim();
  if (acceptedSecrets.length === 0 || !acceptedSecrets.includes(suppliedSecret)) {
    console.warn('[churn-risk-cron] Unauthorized call', {
      segredos_aceitos: acceptedSecrets.length,
      recebido_tamanho: suppliedSecret.length,
      via: headerSecret ? 'cabecalho' : (bodySecret ? 'corpo' : 'nenhum'),
    });
    return jsonResponse({ error: 'Não autorizado.' }, 401);
  }

  const { data, error } = await supabase.rpc('ai_scan_churn_risk', { p_dias: 30 });
  if (error) {
    console.error('[churn-risk-cron] Churn risk scan failed', { message: error.message });
    return jsonResponse({ error: error.message }, 500);
  }

  const result = (data ?? {}) as {
    clientes_avaliados?: number;
    alertas?: number;
    novos?: number;
    lista?: Array<{
      alert_id: string;
      profile_id: string;
      nome?: string | null;
      email?: string | null;
      plano?: string | null;
      score?: number | null;
      faixa?: string | null;
      severidade?: string | null;
      titulo?: string | null;
      descricao?: string | null;
      sinal_principal?: string | null;
      acao_sugerida?: string | null;
      novo?: boolean;
    }>;
  };
  const newAlerts = (Array.isArray(result.lista) ? result.lista : []).filter((alert) => alert.novo === true);
  const clientesAvaliados = result.clientes_avaliados ?? 0;
  const alertas = result.alertas ?? 0;
  const novos = result.novos ?? 0;
  const errors: Array<Record<string, string>> = [];
  let sugestoesGeradas = 0;
  let emailsEnviados = 0;
  let emailsFalhos = 0;

  const finish = () => {
    console.log('[churn-risk-cron] Scan finished', {
      clientes_avaliados: clientesAvaliados,
      alertas,
      novos,
      sugestoes_geradas: sugestoesGeradas,
      emails_enviados: emailsEnviados,
      emails_falhos: emailsFalhos,
    });
    return jsonResponse({
      ok: true,
      clientes_avaliados: clientesAvaliados,
      alertas,
      novos,
      sugestoes_geradas: sugestoesGeradas,
      emails_enviados: emailsEnviados,
      emails_falhos: emailsFalhos,
      erros: errors,
    }, 200);
  };

  if (newAlerts.length === 0) return finish();

  const compactAlerts = newAlerts.map((alert) => ({
    profile_id: alert.profile_id,
    nome: alert.nome ?? '',
    plano: alert.plano ?? '',
    score: alert.score ?? 0,
    faixa: alert.faixa ?? '',
    descricao: alert.descricao ?? '',
    sinal_principal: alert.sinal_principal ?? '',
    acao_sugerida: alert.acao_sugerida ?? '',
  }));
  const suggestions = new Map<string, string>();

  if (readApiKey()) {
    const models = readModels();
    // O modelo econômico pode não estar disponível na conta; nesse caso o modelo
    // principal é tentado antes de seguir apenas com a ação sugerida determinística.
    const candidateModels = [models.compact, models.text]
      .filter((model, index, list) => model.length > 0 && list.indexOf(model) === index);

    const requestSuggestions = (model: string) => requestChatCompletion({
      model,
      messages: [
        {
          role: 'system',
          content: 'Você redige sugestões de contato comercial preventivo para retenção de clínicas. Não faça promessas, não invente dados e use somente os dados enviados. Produza uma abordagem curta, concreta e respeitosa por clínica, em 1 a 2 frases.',
        },
        {
          role: 'user',
          content: `Com base apenas nesta lista de dados de plataforma, sugira uma abordagem comercial preventiva por clínica. Retorne somente JSON no formato { "sugestoes": [ { "profile_id": "...", "abordagem": "..." } ] }. Dados: ${JSON.stringify(compactAlerts)}`,
        },
      ],
      response_format: { type: 'json_object' },
    }, () => {});

    const collectSuggestions = (completion: Record<string, unknown>) => {
      const choices = Array.isArray(completion.choices) ? completion.choices : [];
      const message = choices[0] && typeof choices[0] === 'object'
        ? (choices[0] as Record<string, unknown>).message
        : null;
      const content = message && typeof message === 'object'
        ? (message as Record<string, unknown>).content
        : null;
      if (typeof content !== 'string') return;

      const parsed: unknown = JSON.parse(content);
      const rawSuggestions = parsed && typeof parsed === 'object'
        ? (parsed as Record<string, unknown>).sugestoes
        : null;
      if (!Array.isArray(rawSuggestions)) return;

      for (const item of rawSuggestions) {
        if (!item || typeof item !== 'object') continue;
        const suggestion = item as Record<string, unknown>;
        const profileId = typeof suggestion.profile_id === 'string' ? suggestion.profile_id : '';
        const approach = typeof suggestion.abordagem === 'string' ? suggestion.abordagem.trim() : '';
        if (profileId && approach && newAlerts.some((alert) => alert.profile_id === profileId)) {
          suggestions.set(profileId, approach);
        }
      }
    };

    for (const model of candidateModels) {
      try {
        const completion = await requestSuggestions(model);
        collectSuggestions(completion);
        sugestoesGeradas = suggestions.size;
        break;
      } catch (aiError) {
        const modelUnavailable = aiError instanceof AIRequestError && aiError.status === 404;
        console.error('[churn-risk-cron] AI suggestions failed for this model', {
          model,
          message: errorMessage(aiError),
        });
        if (!modelUnavailable) break;
      }
    }
  } else {
    console.log('[churn-risk-cron] OpenAI key is not configured; continuing without AI suggestions');
  }

  if (suggestions.size > 0) {
    const alertIds = newAlerts.map((alert) => alert.alert_id);
    const { data: storedAlerts, error: readAlertsError } = await supabase
      .from('ai_alerts')
      .select('id, payload')
      .in('id', alertIds);

    if (readAlertsError) {
      console.error('[churn-risk-cron] Failed to read alert payloads for AI suggestions', {
        message: readAlertsError.message,
      });
      errors.push({ tipo: 'atualizacao_alerta', erro: readAlertsError.message });
    } else {
      const payloads = new Map<string, Record<string, unknown>>();
      for (const stored of storedAlerts ?? []) {
        const payload = stored.payload && typeof stored.payload === 'object' && !Array.isArray(stored.payload)
          ? stored.payload as Record<string, unknown>
          : {};
        payloads.set(stored.id, payload);
      }
      for (const alert of newAlerts) {
        const suggestion = suggestions.get(alert.profile_id);
        const payload = payloads.get(alert.alert_id);
        if (!suggestion || !payload) continue;
        const { error: updateError } = await supabase
          .from('ai_alerts')
          .update({ payload: { ...payload, sugestao_ia: suggestion } })
          .eq('id', alert.alert_id);
        if (updateError) {
          console.error('[churn-risk-cron] Failed to update an alert with its AI suggestion', {
            alert_id: alert.alert_id,
            message: updateError.message,
          });
          errors.push({ tipo: 'atualizacao_alerta', alert_id: alert.alert_id, erro: updateError.message });
        }
      }
    }
  }

  const { data: superAdmins, error: superAdminsError } = await supabase
    .from('profiles')
    .select('id, nome_completo, email')
    .eq('role', 'super_admin')
    .not('email', 'is', null);

  if (superAdminsError) {
    console.error('[churn-risk-cron] Failed to load super administrator recipients', {
      message: superAdminsError.message,
    });
    errors.push({ tipo: 'destinatarios', erro: superAdminsError.message });
    return finish();
  }

  const alertItems = newAlerts.map((alert) => {
    const approach = suggestions.get(alert.profile_id) ?? alert.acao_sugerida ?? '';
    return `<li style="margin: 0 0 16px; padding: 0 0 14px; border-bottom: 1px solid #e5e7eb;">
      <div style="font-size: 16px; font-weight: 700; color: #111827;">${escapeHtml(alert.nome ?? 'Clínica')}</div>
      <div style="margin: 6px 0; color: #b45309; font-weight: 700;">Plano: ${escapeHtml(alert.plano ?? '')} · Pontuação: ${escapeHtml(String(alert.score ?? 0))} · Faixa: ${escapeHtml(alert.faixa ?? '')}</div>
      <div style="color: #374151; line-height: 1.5;">${escapeHtml(alert.descricao ?? '')}</div>
      <div style="margin-top: 8px; color: #0f766e; line-height: 1.5;"><strong>Abordagem sugerida:</strong> ${escapeHtml(approach)}</div>
    </li>`;
  }).join('');
  const html = `<div style="font-family: Arial, sans-serif; color: #1f2937; max-width: 640px; margin: 0 auto; line-height: 1.5;">
    <h1 style="font-size: 22px;">Clínicas com risco de churn</h1>
    <p>A análise da plataforma identificou clínicas que podem precisar de atenção preventiva. Os dados abaixo se referem somente a assinaturas e ao uso da plataforma.</p>
    <ul style="padding-left: 20px;">${alertItems}</ul>
  </div>`;

  const count = newAlerts.length;
  const subject = `Clientes em risco de churn: ${count} ${count === 1 ? 'clínica precisa' : 'clínicas precisam'} de atenção`;
  for (const admin of superAdmins ?? []) {
    const email = typeof admin.email === 'string' ? admin.email.trim() : '';
    if (!email) continue;
    try {
      const emailResult = await sendEmail({ to: email, subject, html });
      if (emailResult.ok) {
        emailsEnviados += 1;
      } else {
        emailsFalhos += 1;
        errors.push({ tipo: 'email', profile_id: admin.id, erro: emailResult.error });
      }
    } catch (emailError) {
      emailsFalhos += 1;
      errors.push({ tipo: 'email', profile_id: admin.id, erro: errorMessage(emailError) });
    }
  }

  return finish();
});
