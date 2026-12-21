import { serve } from 'https://deno.land/std@0.190.0/http/server.ts';
import { createClient } from 'https://esm.sh/@supabase/supabase-js@2.45.0';

import { corsHeaders, jsonResponse, readBearerToken } from '../_shared/http.ts';
import {
  AI_NOT_CONFIGURED_CODE,
  AIRequestError,
  readApiKey,
  readModels,
  requestChatCompletion,
} from '../_shared/openai.ts';

const aiNotConfiguredResponse = () => jsonResponse({
  error: 'A inteligência artificial ainda não foi ativada. Peça ao administrador para cadastrar a chave de acesso da OpenAI.',
  code: AI_NOT_CONFIGURED_CODE,
}, 503);

const isAnalysisValid = (value: unknown): value is {
  resumo: string;
  destaques: string[];
  recomendacoes: string[];
  conclusao: string;
} => {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) return false;
  const analysis = value as Record<string, unknown>;
  return typeof analysis.resumo === 'string'
    && Array.isArray(analysis.destaques)
    && analysis.destaques.every((item) => typeof item === 'string')
    && Array.isArray(analysis.recomendacoes)
    && analysis.recomendacoes.every((item) => typeof item === 'string')
    && typeof analysis.conclusao === 'string';
};

serve(async (req) => {
  if (req.method === 'OPTIONS') {
    return new Response(null, { status: 204, headers: corsHeaders });
  }

  if (req.method !== 'POST') {
    return jsonResponse({ error: 'Método não permitido.' }, 405);
  }

  const supabaseUrl = Deno.env.get('SUPABASE_URL') ?? '';
  const anonKey = Deno.env.get('SUPABASE_ANON_KEY') ?? '';

  if (!supabaseUrl || !anonKey) {
    console.error('[generate-evolution-report] Missing Supabase environment configuration');
    return jsonResponse({ error: 'Serviço indisponível no momento.' }, 500);
  }

  const token = readBearerToken(req);
  if (!token) {
    return jsonResponse({ error: 'Autenticação necessária.' }, 401);
  }

  const authClient = createClient(supabaseUrl, anonKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
  const { data: { user }, error: authError } = await authClient.auth.getUser(token);

  if (authError || !user) {
    return jsonResponse({ error: 'Autenticação necessária.' }, 401);
  }

  if (user.app_metadata?.role !== 'admin') {
    return jsonResponse({ error: 'Acesso não autorizado.' }, 403);
  }

  let body: unknown;
  try {
    body = await req.json();
  } catch {
    return jsonResponse({ error: 'Paciente não informado.' }, 400);
  }

  if (typeof body !== 'object' || body === null || Array.isArray(body)) {
    return jsonResponse({ error: 'Paciente não informado.' }, 400);
  }
  const patientId = typeof (body as Record<string, unknown>).patient_id === 'string'
    ? ((body as Record<string, unknown>).patient_id as string).trim()
    : '';
  if (!patientId) {
    return jsonResponse({ error: 'Paciente não informado.' }, 400);
  }

  const dbUser = createClient(supabaseUrl, anonKey, {
    auth: { persistSession: false, autoRefreshToken: false },
    global: { headers: { Authorization: `Bearer ${token}` } },
  });
  const { data, error } = await dbUser.rpc('ai_get_evolution_report', {
    p_patient_id: patientId,
    p_weeks: 8,
  });

  if (error) {
    if (error.code === '42501') {
      return jsonResponse({ error: 'Acesso negado a este paciente.' }, 403);
    }
    if (error.code === 'P0002') {
      return jsonResponse({ error: 'Paciente não encontrado.' }, 404);
    }
    console.error('[generate-evolution-report] Failed to load report data', { code: error.code });
    return jsonResponse({ error: 'Não foi possível carregar os dados de evolução.' }, 500);
  }

  if (!readApiKey()) {
    return aiNotConfiguredResponse();
  }

  const systemMessage = 'Você redige laudos de evolução fisioterapêutica para profissionais de saúde. Escreva em português do Brasil, com linguagem clínica, objetiva e profissional. Use **apenas** os números fornecidos no JSON de dados: não estime, não invente tendências que os dados não mostram e não cite informação que não esteja ali. Se o período não tiver registros, diga isso com clareza. Responda somente com o JSON do formato pedido: "resumo" com um parágrafo descritivo da evolução no período (frequência de treinos, esforço percebido e dor relatada); "destaques" com 3 a 5 frases curtas, cada uma citando o número que a sustenta; "recomendacoes" com 2 a 4 frases curtas de conduta para o profissional; "conclusao" com um parágrafo curto de fechamento.';

  const payload: Record<string, unknown> = {
    model: readModels().text,
    messages: [
      { role: 'system', content: systemMessage },
      { role: 'user', content: JSON.stringify(data) },
    ],
    response_format: {
      type: 'json_schema',
      json_schema: {
        name: 'laudo_evolucao',
        strict: true,
        schema: {
          type: 'object',
          additionalProperties: false,
          required: ['resumo', 'destaques', 'recomendacoes', 'conclusao'],
          properties: {
            resumo: { type: 'string' },
            destaques: { type: 'array', items: { type: 'string' } },
            recomendacoes: { type: 'array', items: { type: 'string' } },
            conclusao: { type: 'string' },
          },
        },
      },
    },
  };

  try {
    const completion = await requestChatCompletion(payload, () => {});
    const choices = completion.choices as Array<Record<string, unknown>> | undefined;
    const message = choices?.[0]?.message as Record<string, unknown> | undefined;
    const content = message?.content;
    let analysis: unknown;

    if (typeof content === 'string') {
      try {
        analysis = JSON.parse(content);
      } catch {
        analysis = null;
      }
    }

    if (!isAnalysisValid(analysis)) {
      return jsonResponse({ error: 'A IA não devolveu um laudo válido. Tente novamente.' }, 502);
    }

    return jsonResponse({
      gerado_em: new Date().toISOString(),
      ...(data as Record<string, unknown>),
      analise: analysis,
    }, 200);
  } catch (error) {
    if (error instanceof AIRequestError && error.code === AI_NOT_CONFIGURED_CODE) {
      return aiNotConfiguredResponse();
    }
    if (error instanceof AIRequestError) {
      return jsonResponse({ error: error.message }, 502);
    }
    console.error('[generate-evolution-report] Unexpected AI request failure', error);
    return jsonResponse({ error: 'Não foi possível gerar o laudo. Tente novamente.' }, 502);
  }
});
