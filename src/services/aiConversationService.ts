import { supabase } from '@/integrations/supabase/client';
import { AiChatMessage, AiChatToolRun, AiConversation } from '../types';

const CONVERSATION_COLUMNS = 'id, title, created_at, last_activity_at';

/**
 * Lê o usuário da sessão atual. O `user_id` é obrigatório na criação porque a
 * política de RLS exige `user_id = auth.uid()`; nas demais operações o próprio
 * banco restringe as linhas ao dono.
 */
const requireUserId = async (): Promise<string> => {
  const { data: { session } } = await supabase.auth.getSession();
  const userId = session?.user?.id;

  if (!userId) {
    throw new Error('Sua sessão expirou. Entre novamente para continuar.');
  }

  return userId;
};

/** As habilidades gravadas na mensagem são exibidas de forma discreta. */
const toToolRuns = (value: unknown): AiChatToolRun[] | undefined => {
  if (!Array.isArray(value)) return undefined;

  const runs = value
    .filter((item): item is Record<string, unknown> => typeof item === 'object' && item !== null)
    .map((item) => ({ name: String(item.name ?? ''), ok: item.ok === true }))
    .filter((run) => run.name.length > 0);

  return runs.length > 0 ? runs : undefined;
};

export const aiConversationService = {
  /** Conversas do usuário, da mais recente para a mais antiga. */
  list: async (): Promise<AiConversation[]> => {
    const { data, error } = await supabase
      .from('ai_conversations')
      .select(CONVERSATION_COLUMNS)
      .order('last_activity_at', { ascending: false });

    if (error) throw error;
    return (data ?? []) as AiConversation[];
  },

  create: async (): Promise<AiConversation> => {
    const userId = await requireUserId();

    const { data, error } = await supabase
      .from('ai_conversations')
      .insert({ user_id: userId })
      .select(CONVERSATION_COLUMNS)
      .single();

    if (error || !data) {
      throw error ?? new Error('Não foi possível abrir uma nova conversa.');
    }

    return data as AiConversation;
  },

  rename: async (id: string, title: string): Promise<void> => {
    const { error } = await supabase
      .from('ai_conversations')
      .update({ title })
      .eq('id', id);

    if (error) throw error;
  },

  /** As mensagens da conversa saem junto por `ON DELETE CASCADE`. */
  remove: async (id: string): Promise<void> => {
    const { error } = await supabase.from('ai_conversations').delete().eq('id', id);

    if (error) throw error;
  },

  /**
   * Remove uma mensagem específica. Usado ao reenviar um pedido que falhou: a
   * mensagem sem resposta sai do histórico para não aparecer em duplicidade.
   */
  removeMessage: async (id: string): Promise<void> => {
    const { error } = await supabase.from('ai_messages').delete().eq('id', id);

    if (error) throw error;
  },

  /**
   * Histórico completo da conversa, do mais antigo para o mais recente. A janela
   * enviada ao modelo é responsabilidade da função de chat; aqui o usuário
   * precisa poder reler tudo o que já conversou.
   */
  loadMessages: async (conversationId: string): Promise<AiChatMessage[]> => {
    const { data, error } = await supabase
      .from('ai_messages')
      .select('id, role, content, tool_calls, created_at')
      .eq('conversation_id', conversationId)
      .in('role', ['user', 'assistant'])
      .order('created_at', { ascending: true });

    if (error) throw error;

    return ((data ?? []) as Array<Record<string, unknown>>)
      .filter((row) => typeof row.content === 'string' && row.content.trim().length > 0)
      .map((row) => ({
        id: String(row.id),
        role: row.role === 'user' ? ('user' as const) : ('assistant' as const),
        content: String(row.content),
        created_at: String(row.created_at),
        tools: toToolRuns(row.tool_calls),
      }));
  },
};
