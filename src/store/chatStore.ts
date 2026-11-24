import { create } from 'zustand';
import { AiChatError, AiChatMessage, AiChatStatus } from '../types';

interface ChatState {
  conversationId: string | null;
  messages: AiChatMessage[];
  status: AiChatStatus | null;
  /** Preenchido enquanto uma resposta está sendo recebida. */
  streamingMessageId: string | null;
  error: AiChatError | null;

  setConversationId: (id: string | null) => void;
  appendMessage: (message: AiChatMessage) => void;
  beginStreamingMessage: (id: string) => void;
  appendDelta: (text: string) => void;
  completeStreamingMessage: (content: string, tools?: AiChatMessage['tools']) => void;
  /** Remove a resposta em andamento quando nada chegou a ser escrito. */
  discardEmptyStreamingMessage: () => void;
  setStatus: (status: AiChatStatus | null) => void;
  setError: (error: AiChatError | null) => void;
}

export const useChatStore = create<ChatState>()((set, get) => ({
  conversationId: null,
  messages: [],
  status: null,
  streamingMessageId: null,
  error: null,

  setConversationId: (id) => set({ conversationId: id }),

  appendMessage: (message) => set((state) => ({ messages: [...state.messages, message] })),

  beginStreamingMessage: (id) =>
    set((state) => ({
      streamingMessageId: id,
      messages: [
        ...state.messages,
        { id, role: 'assistant', content: '', created_at: new Date().toISOString() },
      ],
    })),

  appendDelta: (text) => {
    const { streamingMessageId, messages } = get();
    if (!streamingMessageId) return;

    set({
      messages: messages.map((message) =>
        message.id === streamingMessageId ? { ...message, content: message.content + text } : message,
      ),
    });
  },

  completeStreamingMessage: (content, tools) => {
    const { streamingMessageId, messages } = get();
    if (!streamingMessageId) return;

    set({
      streamingMessageId: null,
      messages: messages.map((message) =>
        message.id === streamingMessageId ? { ...message, content, tools } : message,
      ),
    });
  },

  discardEmptyStreamingMessage: () => {
    const { streamingMessageId, messages } = get();
    if (!streamingMessageId) return;

    const pending = messages.find((message) => message.id === streamingMessageId);
    set({
      streamingMessageId: null,
      messages: pending && pending.content.length === 0
        ? messages.filter((message) => message.id !== streamingMessageId)
        : messages,
    });
  },

  setStatus: (status) => set({ status }),
  setError: (error) => set({ error }),
}));
