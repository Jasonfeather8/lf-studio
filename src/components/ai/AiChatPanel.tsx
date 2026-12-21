import React, { useEffect, useRef, useState } from 'react';
import { ArrowLeft, History, Loader2, RefreshCw, Send, Sparkles, Square } from 'lucide-react';
import { useAiChat } from '../../hooks/useAiChat';
import { useAiConversations } from '../../hooks/queries/useAiConversations';
import { useUIStore } from '../../store/uiStore';
import AiChatErrorCard from './AiChatErrorCard';
import AiChatSteps from './AiChatSteps';
import AiConversationDrawer from './AiConversationDrawer';
import AiMessageBubble from './AiMessageBubble';

const SUGGESTIONS = [
  'Quais pacientes eu tenho cadastrados?',
  'Como eu anexo um exame a um paciente?',
  'Me ajude a montar uma prescrição',
];

function EmptyState({ onPick }: { onPick: (text: string) => void }) {
  return (
    <div className="flex h-full flex-col items-center justify-center px-2 text-center">
      <div className="mb-4 flex h-14 w-14 items-center justify-center rounded-2xl bg-primary-fixed dark:bg-primary-container">
        <Sparkles className="h-7 w-7 text-primary dark:text-primary-fixed-dim" />
      </div>
      <h3 className="text-base font-bold text-on-surface dark:text-white">Como posso ajudar?</h3>
      <p className="mt-2 max-w-xs text-xs leading-relaxed text-on-surface-variant dark:text-neutral-400">
        Posso consultar pacientes, exercícios, prescrições e exames, explicar o funcionamento do
        sistema e gravar prescrições e cadastros.
      </p>

      <div className="mt-6 w-full space-y-2">
        {SUGGESTIONS.map((suggestion) => (
          <button
            key={suggestion}
            type="button"
            onClick={() => onPick(suggestion)}
            className="w-full cursor-pointer rounded-xl border border-surface-container-high bg-surface-container-lowest px-4 py-3 text-left text-xs font-semibold text-on-surface-variant transition-colors hover:border-primary hover:text-primary dark:border-neutral-800 dark:bg-neutral-900 dark:text-neutral-300 dark:hover:border-primary-fixed-dim dark:hover:text-primary-fixed-dim"
          >
            {suggestion}
          </button>
        ))}
      </div>
    </div>
  );
}

export default function AiChatPanel({ onClose }: { onClose: () => void }) {
  const { messages, steps, retryNotice, isStreaming, error, send, stop, retry, clearError } =
    useAiChat();
  const {
    conversations,
    conversationId,
    isLoading,
    isLoadingMessages,
    error: listError,
    openConversation,
    startNewConversation,
    renameConversation,
    deleteConversation,
    retryList,
  } = useAiConversations();

  const pendingChatPrompt = useUIStore((state) => state.pendingChatPrompt);
  const consumeChatPrompt = useUIStore((state) => state.consumeChatPrompt);

  const [input, setInput] = useState('');
  const [isDrawerOpen, setIsDrawerOpen] = useState(false);
  const scrollRef = useRef<HTMLDivElement>(null);

  const isPreparing = isLoading || isLoadingMessages;
  const activeTitle = conversations.find((conversation) => conversation.id === conversationId)?.title;

  useEffect(() => {
    const node = scrollRef.current;
    if (node) node.scrollTop = node.scrollHeight;
  }, [messages, steps, error]);

  /**
   * Um atalho de outra tela pode abrir o painel já com o pedido escrito. O
   * rascunho vai para o campo de texto, e não direto para a IA, para o
   * profissional completar o caso antes de enviar.
   */
  useEffect(() => {
    if (!pendingChatPrompt) return;
    setInput(pendingChatPrompt);
    consumeChatPrompt();
  }, [pendingChatPrompt, consumeChatPrompt]);

  const submit = () => {
    const text = input.trim();
    if (!text || isStreaming || isPreparing) return;
    setInput('');
    void send(text);
  };

  return (
    <div className="relative flex h-full w-full flex-col bg-surface-container-lowest dark:bg-neutral-900">
      <header className="flex h-20 shrink-0 items-center gap-3 border-b border-surface-container-high px-4 dark:border-neutral-800">
        <button
          type="button"
          onClick={onClose}
          aria-label="Voltar"
          title="Voltar"
          className="cursor-pointer rounded-lg p-2 text-on-surface-variant transition-colors hover:bg-surface-container-low dark:text-neutral-400 dark:hover:bg-neutral-800"
        >
          <ArrowLeft className="h-5 w-5" />
        </button>

        <div className="flex min-w-0 flex-1 items-center gap-2">
          <Sparkles className="h-5 w-5 shrink-0 text-primary dark:text-primary-fixed-dim" />
          <div className="min-w-0">
            <h2 className="truncate font-bold text-on-surface dark:text-white">
              Inteligência Artificial
            </h2>
            {activeTitle && (
              <p className="truncate text-[10px] font-semibold text-on-surface-variant dark:text-neutral-400">
                {activeTitle}
              </p>
            )}
          </div>
        </div>

        <button
          type="button"
          onClick={() => setIsDrawerOpen(true)}
          aria-label="Conversas"
          title="Conversas"
          className="cursor-pointer rounded-lg p-2 text-on-surface-variant transition-colors hover:bg-surface-container-low dark:text-neutral-400 dark:hover:bg-neutral-800"
        >
          <History className="h-5 w-5" />
        </button>
      </header>

      <div ref={scrollRef} className="flex-1 space-y-4 overflow-y-auto px-4 py-6">
        {isPreparing ? (
          <div className="flex h-full items-center justify-center gap-2 text-xs font-semibold text-on-surface-variant dark:text-neutral-400">
            <Loader2 className="h-4 w-4 animate-spin" />
            Carregando conversa
          </div>
        ) : messages.length === 0 ? (
          <EmptyState onPick={setInput} />
        ) : (
          messages.map((message) => <AiMessageBubble key={message.id} message={message} />)
        )}

        {isStreaming && steps.length > 0 && (
          <div className="rounded-2xl border border-surface-container-high px-3 py-2.5 dark:border-neutral-800">
            <AiChatSteps steps={steps} />
          </div>
        )}

        {error && <AiChatErrorCard error={error} onRetry={() => void retry()} onDismiss={clearError} />}
      </div>

      <form
        onSubmit={(event) => {
          event.preventDefault();
          submit();
        }}
        className="shrink-0 border-t border-surface-container-high p-4 dark:border-neutral-800"
      >
        {retryNotice && (
          <div className="mb-3 flex items-center gap-2 rounded-xl border border-amber-300 bg-amber-50 px-3 py-2 dark:border-amber-500/30 dark:bg-amber-950/30">
            <RefreshCw className="h-3.5 w-3.5 shrink-0 animate-spin text-amber-600 dark:text-amber-400" />
            <p className="text-[11px] font-semibold text-amber-700 dark:text-amber-300">
              Reconectando com a inteligência artificial — tentativa {retryNotice.attempt} de{' '}
              {retryNotice.maxAttempts}
            </p>
          </div>
        )}

        <div className="flex items-end gap-2">
          <textarea
            value={input}
            onChange={(event) => setInput(event.target.value)}
            onKeyDown={(event) => {
              if (event.key === 'Enter' && !event.shiftKey) {
                event.preventDefault();
                submit();
              }
            }}
            rows={1}
            placeholder="Escreva sua mensagem..."
            className="max-h-40 flex-1 resize-none rounded-2xl bg-input-bg px-4 py-3 text-sm transition-all focus:outline-none focus:ring-1 focus:ring-primary dark:bg-neutral-800 dark:text-white dark:focus:ring-primary-fixed"
          />
          {isStreaming ? (
            <button
              type="button"
              onClick={stop}
              aria-label="Parar resposta"
              title="Parar resposta"
              className="cursor-pointer rounded-2xl border border-surface-container-high bg-surface-container-low p-3 text-on-surface-variant transition-colors hover:text-error dark:border-neutral-800 dark:bg-neutral-800 dark:text-neutral-300"
            >
              <Square className="h-5 w-5" />
            </button>
          ) : (
            <button
              type="submit"
              disabled={!input.trim() || isPreparing}
              aria-label="Enviar"
              title="Enviar"
              className="cursor-pointer rounded-2xl bg-primary p-3 text-white transition-opacity disabled:cursor-not-allowed disabled:opacity-40"
            >
              <Send className="h-5 w-5" />
            </button>
          )}
        </div>
        <p className="mt-2 text-[10px] text-on-surface-variant dark:text-neutral-500">
          Enter envia · Shift + Enter quebra a linha
        </p>
      </form>

      <AiConversationDrawer
        isOpen={isDrawerOpen}
        onClose={() => setIsDrawerOpen(false)}
        conversations={conversations}
        activeId={conversationId}
        isLoading={isLoading}
        listError={listError}
        isStreaming={isStreaming}
        onRetryList={retryList}
        onSelect={(id) => void openConversation(id)}
        onCreate={startNewConversation}
        onRename={renameConversation}
        onDelete={deleteConversation}
      />
    </div>
  );
}
