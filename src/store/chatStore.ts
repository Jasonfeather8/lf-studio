import { create } from 'zustand';
import { AiChatError, AiChatMessage, AiChatRetryNotice, AiChatStage, AiChatStep } from '../types';

/** Quantas etapas ficam visíveis antes das mais antigas saírem da tela. */
const MAX_STEPS = 6;

const newId = (): string =>
  typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
    ? crypto.randomUUID()
    : `tmp-${Date.now()}-${Math.random().toString(16).slice(2)}`;

interface ChatState {
  conversationId: string | null;
  /** Indica que a conversa inicial já foi escolhida nesta sessão da página. */
  isInitialized: boolean;
  /** Verdadeiro enquanto o histórico da conversa aberta é carregado. */
  isLoadingMessages: boolean;
  messages: AiChatMessage[];
  /** Etapas já anunciadas pela IA enquanto ela trabalha. */
  steps: AiChatStep[];
  /** Preenchido quando a IA está reconectando, para avisar na tela. */
  retryNotice: AiChatRetryNotice | null;
  /**
   * Mensagem do usuário que já foi gravada e ficou sem resposta. Guardada para
   * que o reenvio não duplique o histórico.
   */
  pendingUserMessageId: string | null;
  /** Preenchido enquanto uma resposta está sendo recebida. */
  streamingMessageId: string | null;
  error: AiChatError | null;

  setConversationId: (id: string | null) => void;
  markInitialized: () => void;
  setMessages: (messages: AiChatMessage[]) => void;
  setLoadingMessages: (isLoading: boolean) => void;
  appendMessage: (message: AiChatMessage) => void;
  beginStreamingMessage: (id: string) => void;
  appendDelta: (text: string) => void;
  completeStreamingMessage: (content: string, tools?: AiChatMessage['tools']) => void;
  /** Remove a resposta em andamento quando nada chegou a ser escrito. */
  discardEmptyStreamingMessage: () => void;
  pushStep: (stage: AiChatStage, label: string) => void;
  setRetryNotice: (notice: AiChatRetryNotice | null) => void;
  setPendingUserMessageId: (id: string | null) => void;
  /** Limpa o acompanhamento da execução ao encerrar a resposta. */
  clearProgress: () => void;
  /** Remove o último turno do usuário e devolve o texto, para reenvio. */
  dropLastTurn: () => string | null;
  setError: (error: AiChatError | null) => void;
}

export const useChatStore = create<ChatState>()((set, get) => ({
  conversationId: null,
  isInitialized: false,
  isLoadingMessages: false,
  messages: [],
  steps: [],
  retryNotice: null,
  pendingUserMessageId: null,
  streamingMessageId: null,
  error: null,

  setConversationId: (id) => set({ conversationId: id }),
  markInitialized: () => set({ isInitialized: true }),
  setMessages: (messages) => set({ messages }),
  setLoadingMessages: (isLoading) => set({ isLoadingMessages: isLoading }),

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

  /**
   * Cada anúncio novo encerra o anterior. Repetir o mesmo rótulo apenas mantém a
   * etapa em andamento, sem duplicar a linha na tela.
   */
  pushStep: (stage, label) => {
    const { steps } = get();
    const last = steps[steps.length - 1];

    if (last && last.label === label) {
      if (!last.done) return;
      set({ steps: [...steps.slice(0, -1), { ...last, done: false }] });
      return;
    }

    set({
      steps: [
        ...steps.map((step) => ({ ...step, done: true })),
        { id: newId(), stage, label, done: false },
      ].slice(-MAX_STEPS),
    });
  },

  setRetryNotice: (notice) => set({ retryNotice: notice }),
  setPendingUserMessageId: (id) => set({ pendingUserMessageId: id }),

  clearProgress: () => set({ steps: [], retryNotice: null }),

  dropLastTurn: () => {
    const { messages } = get();
    let lastUserIndex = -1;

    for (let index = messages.length - 1; index >= 0; index -= 1) {
      if (messages[index].role === 'user') {
        lastUserIndex = index;
        break;
      }
    }

    if (lastUserIndex === -1) return null;

    set({
      messages: messages.slice(0, lastUserIndex),
      streamingMessageId: null,
      steps: [],
      retryNotice: null,
    });

    return messages[lastUserIndex].content;
  },

  setError: (error) => set({ error }),
}));
