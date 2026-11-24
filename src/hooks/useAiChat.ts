import { useCallback, useRef } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { aiChatService } from '../services/aiChatService';
import { useChatStore } from '../store/chatStore';
import { KEYS } from './keys';

const newId = (): string =>
  typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
    ? crypto.randomUUID()
    : `tmp-${Date.now()}-${Math.random().toString(16).slice(2)}`;

export function useAiChat() {
  const messages = useChatStore((state) => state.messages);
  const status = useChatStore((state) => state.status);
  const streamingMessageId = useChatStore((state) => state.streamingMessageId);
  const error = useChatStore((state) => state.error);

  const abortRef = useRef<AbortController | null>(null);
  const queryClient = useQueryClient();

  const send = useCallback(async (text: string) => {
    const content = text.trim();
    if (!content) return;

    const store = useChatStore.getState();
    if (store.streamingMessageId) return;

    store.appendMessage({
      id: newId(),
      role: 'user',
      content,
      created_at: new Date().toISOString(),
    });
    store.beginStreamingMessage(newId());
    store.setError(null);
    store.setStatus({ stage: 'thinking', label: 'Analisando seu pedido' });

    const controller = new AbortController();
    abortRef.current = controller;

    try {
      await aiChatService.send({
        conversationId: useChatStore.getState().conversationId,
        message: content,
        signal: controller.signal,
        handlers: {
          onMeta: (data) => useChatStore.getState().setConversationId(data.conversation_id),
          onStatus: (data) => useChatStore.getState().setStatus({ stage: data.stage, label: data.label }),
          onRetry: (data) =>
            useChatStore.getState().setStatus({ stage: 'thinking', label: data.message }),
          onDelta: (data) => useChatStore.getState().appendDelta(data.text),
          onDone: (data) => {
            useChatStore.getState().completeStreamingMessage(data.content);
            // O título automático e a ordem por atividade mudam a cada resposta.
            void queryClient.invalidateQueries({ queryKey: KEYS.AI_CONVERSATIONS });
          },
          onError: (data) =>
            useChatStore.getState().setError({
              code: data.code,
              message: data.message,
              retryable: data.retryable,
            }),
        },
      });
    } catch (caught) {
      const failure = caught as Error;
      if (failure?.name !== 'AbortError') {
        useChatStore.getState().setError({
          code: 'CONNECTION',
          message: failure?.message ?? 'A conexão com a inteligência artificial falhou.',
          retryable: true,
        });
      }
    } finally {
      abortRef.current = null;
      const store = useChatStore.getState();
      store.discardEmptyStreamingMessage();
      store.setStatus(null);
    }
  }, [queryClient]);

  const stop = useCallback(() => {
    abortRef.current?.abort();
  }, []);

  const clearError = useCallback(() => {
    useChatStore.getState().setError(null);
  }, []);

  return {
    messages,
    status,
    error,
    isStreaming: streamingMessageId !== null,
    send,
    stop,
    clearError,
  };
}
