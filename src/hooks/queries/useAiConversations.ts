import { useCallback, useEffect } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { aiConversationService } from '../../services/aiConversationService';
import { useChatStore } from '../../store/chatStore';
import { KEYS } from '../keys';

export function useAiConversationsQuery() {
  return useQuery({
    queryKey: KEYS.AI_CONVERSATIONS,
    queryFn: () => aiConversationService.list(),
  });
}

export function useCreateAiConversationMutation() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: () => aiConversationService.create(),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: KEYS.AI_CONVERSATIONS }),
  });
}

export function useRenameAiConversationMutation() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({ id, title }: { id: string; title: string }) =>
      aiConversationService.rename(id, title),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: KEYS.AI_CONVERSATIONS }),
  });
}

export function useDeleteAiConversationMutation() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (id: string) => aiConversationService.remove(id),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: KEYS.AI_CONVERSATIONS }),
  });
}

/**
 * Liga a lista de conversas (servidor) à conversa aberta e às mensagens
 * (estado local do chat): abre a última usada, cria uma quando não existe
 * nenhuma, carrega o histórico e mantém a seleção coerente após excluir.
 */
export function useAiConversations() {
  const query = useAiConversationsQuery();
  const { mutateAsync: createConversation } = useCreateAiConversationMutation();
  const { mutateAsync: renameConversation } = useRenameAiConversationMutation();
  const { mutateAsync: deleteConversation } = useDeleteAiConversationMutation();

  const conversationId = useChatStore((state) => state.conversationId);
  const isLoadingMessages = useChatStore((state) => state.isLoadingMessages);
  const isStreaming = useChatStore((state) => state.streamingMessageId !== null);
  const conversations = query.data ?? [];

  const open = useCallback(async (id: string) => {
    const store = useChatStore.getState();
    if (store.conversationId === id && store.isInitialized) return;

    store.setMessages([]);
    store.setError(null);
    store.clearProgress();
    store.setConversationId(id);
    store.setLoadingMessages(true);

    try {
      const messages = await aiConversationService.loadMessages(id);
      useChatStore.getState().setMessages(messages);
    } catch (caught) {
      useChatStore.getState().setError({
        code: 'HISTORY',
        message: (caught as Error)?.message ?? 'Não foi possível carregar o histórico da conversa.',
        retryable: true,
      });
    } finally {
      const current = useChatStore.getState();
      current.setLoadingMessages(false);
      current.markInitialized();
    }
  }, []);

  const startNew = useCallback(async () => {
    const store = useChatStore.getState();

    // Enquanto a conversa é criada o envio fica bloqueado, como acontece ao
    // carregar o histórico. Sem isso o primeiro pedido podia sair antes de a
    // conversa existir e a criação tardia substituía as mensagens da tela,
    // descartando o pedido e a resposta que já estava chegando.
    store.setLoadingMessages(true);

    try {
      const created = await createConversation();
      const current = useChatStore.getState();

      current.setMessages([]);
      current.setError(null);
      current.clearProgress();
      current.setConversationId(created.id);
      current.markInitialized();
    } finally {
      useChatStore.getState().setLoadingMessages(false);
    }
  }, [createConversation]);

  const rename = useCallback(
    async (id: string, title: string) => {
      const clean = title.trim();
      if (!clean) return;
      await renameConversation({ id, title: clean });
    },
    [renameConversation],
  );

  const remove = useCallback(
    async (id: string) => {
      const remaining = conversations.filter((conversation) => conversation.id !== id);
      await deleteConversation(id);

      const store = useChatStore.getState();
      if (store.conversationId !== id) return;

      // A conversa aberta foi excluída: assume a próxima da lista ou abre uma nova.
      if (remaining.length > 0) {
        await open(remaining[0].id);
        return;
      }

      await startNew();
    },
    [conversations, deleteConversation, open, startNew],
  );

  // Primeiro acesso: reabre a última conversa usada; sem nenhuma, cria uma.
  // Nunca durante uma resposta em andamento, para não descartar o que está
  // sendo escrito na tela.
  useEffect(() => {
    if (isStreaming) return;
    if (!query.isSuccess) return;
    if (useChatStore.getState().isInitialized) return;

    const list = query.data ?? [];

    if (list.length > 0) {
      void open(list[0].id);
      return;
    }

    void startNew().catch((caught: Error) => {
      useChatStore.getState().setError({
        code: 'CONVERSATIONS',
        message: caught?.message ?? 'Não foi possível abrir uma conversa.',
        retryable: true,
      });
    });
  }, [isStreaming, query.isSuccess, query.data, open, startNew]);

  const retryList = useCallback(() => {
    void query.refetch();
  }, [query]);

  return {
    conversations,
    conversationId,
    isLoading: query.isLoading,
    isLoadingMessages,
    error: (query.error as Error | null) ?? null,
    openConversation: open,
    startNewConversation: startNew,
    renameConversation: rename,
    deleteConversation: remove,
    retryList,
  };
}
