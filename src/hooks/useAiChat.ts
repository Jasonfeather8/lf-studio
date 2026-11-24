import { useCallback, useRef } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { AiChatRequestError, aiChatService } from '../services/aiChatService';
import { aiConversationService } from '../services/aiConversationService';
import { useChatStore } from '../store/chatStore';
import { KEYS } from './keys';

const newId = (): string =>
  typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
    ? crypto.randomUUID()
    : `tmp-${Date.now()}-${Math.random().toString(16).slice(2)}`;

export function useAiChat() {
  const messages = useChatStore((state) => state.messages);
  const steps = useChatStore((state) => state.steps);
  const retryNotice = useChatStore((state) => state.retryNotice);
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
    store.setPendingUserMessageId(null);
    store.setRetryNotice(null);
    store.pushStep('thinking', 'Enviando seu pedido');

    const controller = new AbortController();
    abortRef.current = controller;

    try {
      await aiChatService.send({
        conversationId: useChatStore.getState().conversationId,
        message: content,
        signal: controller.signal,
        handlers: {
          onMeta: (data) => {
            const current = useChatStore.getState();
            current.setConversationId(data.conversation_id);
            current.setPendingUserMessageId(data.user_message_id);
          },
          onStatus: (data) => {
            // O fim de uma habilidade não vira uma etapa: a próxima etapa
            // anunciada é que fecha a anterior.
            if (data.stage === 'tool_result') return;
            useChatStore.getState().pushStep(data.stage, data.label);
          },
          onRetry: (data) => {
            useChatStore.getState().setRetryNotice({
              attempt: data.attempt,
              maxAttempts: data.max_attempts,
            });
          },
          onDelta: (data) => {
            const current = useChatStore.getState();
            current.setRetryNotice(null);
            current.appendDelta(data.text);
          },
          onDone: (data) => {
            const current = useChatStore.getState();
            current.setPendingUserMessageId(null);
            current.completeStreamingMessage(data.content);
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
        const typed = caught instanceof AiChatRequestError ? caught : null;
        useChatStore.getState().setError({
          code: typed?.code ?? 'CONNECTION',
          message: typed?.message ?? 'A conexão com a inteligência artificial falhou.',
          retryable: typed?.retryable ?? true,
        });
      }
    } finally {
      abortRef.current = null;
      const current = useChatStore.getState();
      current.discardEmptyStreamingMessage();
      current.clearProgress();
    }
  }, [queryClient]);

  const stop = useCallback(() => {
    abortRef.current?.abort();
  }, []);

  /**
   * Reenvia o último pedido. A mensagem que ficou sem resposta é removida do
   * banco antes, para o histórico não guardar a tentativa que falhou.
   */
  const retry = useCallback(async () => {
    const store = useChatStore.getState();
    if (store.streamingMessageId) return;

    const text = store.dropLastTurn();
    if (!text) return;

    const pendingId = store.pendingUserMessageId;
    store.setPendingUserMessageId(null);
    store.setError(null);

    if (pendingId) {
      await aiConversationService.removeMessage(pendingId).catch(() => undefined);
    }

    await send(text);
  }, [send]);

  const clearError = useCallback(() => {
    useChatStore.getState().setError(null);
  }, []);

  return {
    messages,
    steps,
    retryNotice,
    error,
    isStreaming: streamingMessageId !== null,
    send,
    stop,
    retry,
    clearError,
  };
}
