import { serve } from 'https://deno.land/std@0.190.0/http/server.ts';
import { createClient } from 'https://esm.sh/@supabase/supabase-js@2.45.0';

import { compactConversationIfNeeded } from '../_shared/compaction.ts';
import { corsHeaders, encodeEvent, jsonResponse, readBearerToken, sseHeaders } from '../_shared/http.ts';
import {
  AI_NOT_CONFIGURED_CODE,
  AIRequestError,
  openChatStream,
  readApiKey,
  readModels,
  readSseData,
} from '../_shared/openai.ts';
import { loadAssistantSettings, loadRequesterContext } from './context.ts';
import { insertMessage, loadConversationHistory, resolveConversation } from './history.ts';
import { buildSystemPrompt } from './prompt.ts';
import { buildToolDefinitions, executeTool, TOOL_LABELS, WRITE_TOOLS } from './tools.ts';
import type { AppRole, ToolAttachment, ToolContext } from './types.ts';

const MAX_MESSAGE_LENGTH = 4000;
const MAX_TOOL_ROUNDS = 6;

interface PendingToolCall {
  id: string;
  name: string;
  args: string;
}

const parseToolArguments = (raw: string): Record<string, unknown> => {
  if (!raw.trim()) return {};
  try {
    const parsed = JSON.parse(raw);
    return typeof parsed === 'object' && parsed !== null && !Array.isArray(parsed) ? parsed : {};
  } catch {
    return {};
  }
};

const buildAttachmentPart = (attachment: ToolAttachment): Record<string, unknown> => {
  if (attachment.mimeType === 'application/pdf') {
    return {
      type: 'file',
      file: {
        filename: attachment.filename,
        file_data: `data:application/pdf;base64,${attachment.base64}`,
      },
    };
  }

  return {
    type: 'image_url',
    image_url: { url: `data:${attachment.mimeType};base64,${attachment.base64}` },
  };
};

const isForbiddenRole = (role: string): boolean => role !== 'admin' && role !== 'super_admin';

serve(async (req) => {
  if (req.method === 'OPTIONS') {
    return new Response(null, { status: 204, headers: corsHeaders });
  }

  if (req.method !== 'POST') {
    return jsonResponse({ error: 'Método não permitido.' }, 405);
  }

  const supabaseUrl = Deno.env.get('SUPABASE_URL') ?? '';
  const anonKey = Deno.env.get('SUPABASE_ANON_KEY') ?? '';
  const serviceRoleKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') ?? '';

  if (!supabaseUrl || !anonKey || !serviceRoleKey) {
    console.error('[ai-chat] Missing environment configuration');
    return jsonResponse({ error: 'Serviço indisponível no momento.' }, 500);
  }

  const token = readBearerToken(req);
  if (!token) {
    console.warn('[ai-chat] Missing bearer token');
    return jsonResponse({ error: 'Autenticação necessária.' }, 401);
  }

  const authClient = createClient(supabaseUrl, anonKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
  const { data: { user }, error: authError } = await authClient.auth.getUser(token);

  if (authError || !user) {
    console.warn('[ai-chat] Invalid bearer token');
    return jsonResponse({ error: 'Autenticação necessária.' }, 401);
  }

  const role = (user.app_metadata?.role ?? '') as string;
  if (isForbiddenRole(role)) {
    console.warn('[ai-chat] Forbidden role', { role });
    return jsonResponse({ error: 'Acesso não autorizado.' }, 403);
  }

  let body: Record<string, unknown>;
  try {
    body = (await req.json()) as Record<string, unknown>;
  } catch {
    return jsonResponse({ error: 'Corpo da requisição inválido.' }, 400);
  }

  const message = typeof body.message === 'string' ? body.message.trim() : '';
  const requestedConversationId = typeof body.conversation_id === 'string' ? body.conversation_id.trim() : '';

  if (!message) {
    return jsonResponse({ error: 'Escreva uma mensagem para a IA.' }, 400);
  }
  if (message.length > MAX_MESSAGE_LENGTH) {
    return jsonResponse({ error: 'A mensagem está muito longa. Divida em partes menores.' }, 400);
  }

  // service_role: usado apenas para conversas, mensagens e Storage.
  const dbAdmin = createClient(supabaseUrl, serviceRoleKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  });

  // JWT do usuário: é o que dá identidade às funções do banco (auth.uid()).
  const dbUser = createClient(supabaseUrl, anonKey, {
    auth: { persistSession: false, autoRefreshToken: false },
    global: { headers: { Authorization: `Bearer ${token}` } },
  });

  const stream = new ReadableStream<Uint8Array>({
    async start(controller) {
      let clientGone = false;

      const send = (event: string, data: unknown) => {
        if (clientGone) return;
        try {
          controller.enqueue(encodeEvent(event, data));
        } catch {
          clientGone = true;
        }
      };

      const close = () => {
        try {
          controller.close();
        } catch {
          // stream já encerrado
        }
      };

      try {
        if (!readApiKey()) {
          send('error', {
            code: AI_NOT_CONFIGURED_CODE,
            message:
              'A inteligência artificial ainda não foi ativada. Peça ao administrador para cadastrar a chave de acesso da OpenAI.',
            retryable: false,
          });
          close();
          return;
        }

        const conversationId = await resolveConversation(
          dbAdmin,
          user.id,
          requestedConversationId || null,
          message,
        );
        const userMessageId = await insertMessage(dbAdmin, conversationId, 'user', message);

        send('meta', { conversation_id: conversationId, user_message_id: userMessageId });

        const [requester, settings, history] = await Promise.all([
          loadRequesterContext(dbAdmin, user, role as AppRole),
          loadAssistantSettings(dbAdmin, user.id),
          loadConversationHistory(dbAdmin, conversationId),
        ]);

        const models = readModels();
        const tools = buildToolDefinitions(role as AppRole);
        const toolContext: ToolContext = {
          role: role as AppRole,
          userId: user.id,
          dbUser,
          dbAdmin,
        };

        const chatMessages: Array<Record<string, unknown>> = [
          { role: 'system', content: buildSystemPrompt(requester, settings.assistantName, settings.customPrompt) },
        ];

        if (history.summary) {
          chatMessages.push({
            role: 'system',
            content: `Resumo compactado do que já foi conversado antes desta janela. Use como contexto e não repita literalmente:\n${JSON.stringify(history.summary)}`,
          });
        }

        chatMessages.push(...history.messages);

        let model = models.text;
        let finalContent = '';
        let tokens: number | null = null;
        const executedTools: Array<{ name: string; ok: boolean }> = [];

        send('status', { stage: 'thinking', label: 'Analisando seu pedido' });

        for (let round = 0; round < MAX_TOOL_ROUNDS; round++) {
          const isLastRound = round === MAX_TOOL_ROUNDS - 1;
          const payload: Record<string, unknown> = {
            model,
            messages: chatMessages,
            stream_options: { include_usage: true },
          };
          if (!isLastRound) {
            payload.tools = tools;
            payload.tool_choice = 'auto';
          }

          const handle = await openChatStream(payload, (notice) => {
            send('retry', {
              attempt: notice.attempt,
              max_attempts: notice.total,
              message: 'Reconectando com a inteligência artificial...',
            });
          });

          let assistantText = '';
          let finishReason: string | null = null;
          const pendingCalls = new Map<number, PendingToolCall>();

          try {
            for await (const raw of readSseData(handle.response.body as ReadableStream<Uint8Array>)) {
              if (clientGone) break;
              if (raw === '[DONE]') break;

              let chunk: Record<string, unknown>;
              try {
                chunk = JSON.parse(raw) as Record<string, unknown>;
              } catch {
                continue;
              }

              const usage = chunk.usage as Record<string, unknown> | undefined;
              if (usage && typeof usage.total_tokens === 'number') tokens = usage.total_tokens;

              const choices = chunk.choices as Array<Record<string, unknown>> | undefined;
              const choice = choices?.[0];
              if (!choice) continue;

              const delta = (choice.delta ?? {}) as Record<string, unknown>;

              if (typeof delta.content === 'string' && delta.content.length > 0) {
                assistantText += delta.content;
                send('delta', { text: delta.content });
              }

              if (Array.isArray(delta.tool_calls)) {
                for (const rawCall of delta.tool_calls as Array<Record<string, unknown>>) {
                  const index = typeof rawCall.index === 'number' ? rawCall.index : 0;
                  const current = pendingCalls.get(index) ?? { id: '', name: '', args: '' };
                  if (typeof rawCall.id === 'string' && rawCall.id) current.id = rawCall.id;

                  const fn = rawCall.function as Record<string, unknown> | undefined;
                  if (fn && typeof fn.name === 'string' && fn.name) current.name = fn.name;
                  if (fn && typeof fn.arguments === 'string') current.args += fn.arguments;

                  pendingCalls.set(index, current);
                }
              }

              if (typeof choice.finish_reason === 'string') finishReason = choice.finish_reason;
            }
          } finally {
            handle.release();
          }

          finalContent += assistantText;

          const pending = [...pendingCalls.entries()]
            .sort((left, right) => left[0] - right[0])
            .map(([, call]) => call)
            .filter((call) => call.name.length > 0 && call.id.length > 0);

          if (pending.length === 0 || finishReason === 'stop') break;

          chatMessages.push({
            role: 'assistant',
            content: assistantText.length > 0 ? assistantText : null,
            tool_calls: pending.map((call) => ({
              id: call.id,
              type: 'function',
              function: { name: call.name, arguments: call.args || '{}' },
            })),
          });

          for (const call of pending) {
            const label = TOOL_LABELS[call.name] ?? 'Consultando o sistema';
            send('status', { stage: 'tool_call', label });

            const outcome = await executeTool(call.name, parseToolArguments(call.args), toolContext);

            chatMessages.push({
              role: 'tool',
              tool_call_id: call.id,
              content: JSON.stringify(outcome.payload),
            });

            executedTools.push({ name: call.name, ok: !outcome.errorCode });

            if (outcome.attachment) {
              send('status', { stage: 'reading_document', label: 'Lendo o documento anexado' });
              chatMessages.push({
                role: 'user',
                content: [
                  {
                    type: 'text',
                    text: 'Documento recuperado do prontuário do paciente. Leia o conteúdo e use na resposta.',
                  },
                  buildAttachmentPart(outcome.attachment),
                ],
              });
              model = models.vision;
            }

            if (outcome.errorCode && WRITE_TOOLS.has(call.name)) {
              send('error', {
                code: outcome.errorCode,
                message: outcome.errorMessage ?? 'Não foi possível concluir a operação.',
                retryable: false,
              });
            }

            send('status', { stage: 'tool_result', label: `${label} — concluído` });
          }

          send('status', { stage: 'thinking', label: 'Escrevendo a resposta' });
        }

        if (!finalContent.trim()) {
          finalContent = 'Não consegui montar uma resposta agora. Pode reformular o pedido?';
        }

        const assistantMessageId = await insertMessage(dbAdmin, conversationId, 'assistant', finalContent, {
          tool_calls: executedTools.length > 0 ? executedTools : null,
          tokens,
        });

        send('done', {
          conversation_id: conversationId,
          message_id: assistantMessageId,
          content: finalContent,
          tokens,
        });

        // Manutenção interna: o usuário já recebeu a resposta. Falhas aqui não
        // interrompem a conversa — a próxima mensagem tenta compactar de novo.
        try {
          await compactConversationIfNeeded(dbAdmin, conversationId);
        } catch (error) {
          console.warn('[ai-chat] Falha ao compactar a conversa', { message: (error as Error)?.message });
        }

        close();
      } catch (error) {
        const failure = error instanceof AIRequestError ? error : null;
        console.error('[ai-chat] Falha no processamento', { message: (error as Error)?.message });

        send('error', {
          code: failure?.code ?? 'AI_UNAVAILABLE',
          message:
            failure?.message ?? 'Algo deu errado ao falar com a inteligência artificial. Tente novamente.',
          retryable: failure ? failure.retryable : true,
        });
        close();
      }
    },
  });

  return new Response(stream, { status: 200, headers: sseHeaders });
});
