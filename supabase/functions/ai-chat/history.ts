import type { SupabaseClient } from 'https://esm.sh/@supabase/supabase-js@2.45.0';
import type { ChatMessageRow } from './types.ts';

/** Quantas mensagens recentes acompanham o resumo compactado. */
const HISTORY_WINDOW = 40;
const HISTORY_FETCH_LIMIT = 200;
const TITLE_MAX_LENGTH = 60;
/** Mesmo valor do padrão da coluna `title` em `ai_conversations`. */
const DEFAULT_TITLE = 'Nova conversa';

export interface LoadedHistory {
  summary: Record<string, unknown> | null;
  messages: Array<Record<string, unknown>>;
}

const buildTitle = (message: string): string => {
  const flat = message.replace(/\s+/g, ' ').trim();
  if (flat.length <= TITLE_MAX_LENGTH) return flat || 'Nova conversa';
  return `${flat.slice(0, TITLE_MAX_LENGTH - 1).trimEnd()}…`;
};

/**
 * Devolve a conversa informada se ela pertencer ao usuário; caso contrário cria
 * uma nova. O filtro por `user_id` é obrigatório porque este cliente usa
 * service_role e portanto não passa por RLS.
 */
export async function resolveConversation(
  db: SupabaseClient,
  userId: string,
  conversationId: string | null,
  firstMessage: string,
): Promise<string> {
  if (conversationId) {
    const { data } = await db
      .from('ai_conversations')
      .select('id, title')
      .eq('id', conversationId)
      .eq('user_id', userId)
      .maybeSingle();

    if (data?.id) {
      // Conversas abertas pelo app nascem com o título padrão; a primeira
      // mensagem é que dá o nome definitivo. Falha aqui não impede a resposta.
      if (data.title === DEFAULT_TITLE) {
        await db
          .from('ai_conversations')
          .update({ title: buildTitle(firstMessage) })
          .eq('id', data.id)
          .eq('user_id', userId);
      }

      return data.id as string;
    }
  }

  const { data: created, error } = await db
    .from('ai_conversations')
    .insert({ user_id: userId, title: buildTitle(firstMessage) })
    .select('id')
    .single();

  if (error || !created) {
    throw new Error('Não foi possível abrir a conversa.');
  }

  return created.id as string;
}

export async function insertMessage(
  db: SupabaseClient,
  conversationId: string,
  role: 'user' | 'assistant',
  content: string,
  extra?: { tool_calls?: unknown; tokens?: number | null },
): Promise<string> {
  const { data, error } = await db
    .from('ai_messages')
    .insert({
      conversation_id: conversationId,
      role,
      content,
      tool_calls: extra?.tool_calls ?? null,
      tokens: extra?.tokens ?? null,
    })
    .select('id')
    .single();

  if (error || !data) {
    throw new Error('Não foi possível registrar a mensagem.');
  }

  return data.id as string;
}

/**
 * Carrega o contexto da conversa: o resumo compactado mais recente e a janela
 * de mensagens posterior a ele. Sem resumo, usa apenas a janela recente.
 */
export async function loadConversationHistory(
  db: SupabaseClient,
  conversationId: string,
): Promise<LoadedHistory> {
  const { data: summaryRow } = await db
    .from('ai_conversation_summaries')
    .select('state, covers_up_to_message_id, updated_at')
    .eq('conversation_id', conversationId)
    .order('updated_at', { ascending: false })
    .limit(1)
    .maybeSingle();

  const summary = (summaryRow?.state ?? null) as Record<string, unknown> | null;
  const cutoffId = (summaryRow?.covers_up_to_message_id ?? null) as string | null;

  let cutoffAt: string | null = null;
  if (cutoffId) {
    const { data: cutoffRow } = await db
      .from('ai_messages')
      .select('created_at')
      .eq('id', cutoffId)
      .maybeSingle();
    cutoffAt = (cutoffRow?.created_at ?? null) as string | null;
  }

  let query = db
    .from('ai_messages')
    .select('id, role, content, tool_calls, created_at')
    .eq('conversation_id', conversationId)
    .order('created_at', { ascending: false })
    .limit(HISTORY_FETCH_LIMIT);

  if (cutoffAt) {
    query = query.gt('created_at', cutoffAt);
  }

  const { data: rows } = await query;

  // A busca vem do mais novo para o mais antigo justamente para que a janela
  // traga sempre as mensagens mais recentes, mesmo em conversas muito longas.
  const window = ((rows ?? []) as ChatMessageRow[])
    .reverse()
    .filter((row) => (row.role === 'user' || row.role === 'assistant') && row.content.trim().length > 0)
    .slice(-HISTORY_WINDOW);

  return {
    summary,
    messages: window.map((row) => ({ role: row.role, content: row.content })),
  };
}
