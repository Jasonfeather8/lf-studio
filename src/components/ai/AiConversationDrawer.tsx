import React, { useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import { Check, Loader2, MessageSquare, Pencil, Plus, Trash2, X } from 'lucide-react';
import { useUIStore } from '../../store/uiStore';
import { AiConversation } from '../../types';

interface AiConversationDrawerProps {
  isOpen: boolean;
  onClose: () => void;
  conversations: AiConversation[];
  activeId: string | null;
  isLoading: boolean;
  listError: Error | null;
  /** Durante a resposta o histórico fica bloqueado para não misturar conversas. */
  isStreaming: boolean;
  onRetryList: () => void;
  onSelect: (id: string) => void;
  onCreate: () => Promise<void>;
  onRename: (id: string, title: string) => Promise<void>;
  onDelete: (id: string) => Promise<void>;
}

const formatActivity = (value: string): string => {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return '';

  const startOfToday = new Date();
  startOfToday.setHours(0, 0, 0, 0);
  const startOfYesterday = new Date(startOfToday);
  startOfYesterday.setDate(startOfYesterday.getDate() - 1);

  if (date >= startOfToday) return 'Hoje';
  if (date >= startOfYesterday) return 'Ontem';

  return date.toLocaleDateString('pt-BR', { day: '2-digit', month: '2-digit' });
};

export default function AiConversationDrawer({
  isOpen,
  onClose,
  conversations,
  activeId,
  isLoading,
  listError,
  isStreaming,
  onRetryList,
  onSelect,
  onCreate,
  onRename,
  onDelete,
}: AiConversationDrawerProps) {
  const openDeleteModal = useUIStore((state) => state.openDeleteModal);

  const [editingId, setEditingId] = useState<string | null>(null);
  const [draftTitle, setDraftTitle] = useState('');
  const [actionError, setActionError] = useState<string | null>(null);
  const [isCreating, setIsCreating] = useState(false);

  const startEditing = (conversation: AiConversation) => {
    setActionError(null);
    setEditingId(conversation.id);
    setDraftTitle(conversation.title);
  };

  const cancelEditing = () => {
    setEditingId(null);
    setDraftTitle('');
  };

  const confirmRename = async (id: string) => {
    const title = draftTitle.trim();
    if (!title) {
      cancelEditing();
      return;
    }

    try {
      setActionError(null);
      await onRename(id, title);
      cancelEditing();
    } catch (caught) {
      setActionError((caught as Error)?.message ?? 'Não foi possível renomear a conversa.');
    }
  };

  const handleCreate = async () => {
    try {
      setActionError(null);
      setIsCreating(true);
      await onCreate();
      onClose();
    } catch (caught) {
      setActionError((caught as Error)?.message ?? 'Não foi possível abrir uma nova conversa.');
    } finally {
      setIsCreating(false);
    }
  };

  const requestDelete = (conversation: AiConversation) => {
    openDeleteModal(
      'Excluir conversa?',
      `A conversa "${conversation.title}" e todo o histórico dela serão removidos permanentemente.`,
      () => {
        void onDelete(conversation.id).catch((caught: Error) => {
          setActionError(caught?.message ?? 'Não foi possível excluir a conversa.');
        });
      },
    );
  };

  const actionsDisabled = isStreaming || isCreating;

  return (
    <AnimatePresence>
      {isOpen && (
        <div className="absolute inset-0 z-20 flex">
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            onClick={onClose}
            className="absolute inset-0 bg-neutral-950/50 backdrop-blur-sm"
          />

          <motion.aside
            initial={{ x: '-100%' }}
            animate={{ x: 0 }}
            exit={{ x: '-100%' }}
            transition={{ type: 'tween', duration: 0.25, ease: 'easeOut' }}
            className="relative flex h-full w-[86%] max-w-xs flex-col border-r border-surface-container-high bg-surface-container-lowest dark:border-neutral-800 dark:bg-neutral-900"
          >
            <header className="flex shrink-0 items-center justify-between gap-2 border-b border-surface-container-high px-3 py-3 dark:border-neutral-800">
              <h3 className="text-sm font-bold text-on-surface dark:text-white">Conversas</h3>

              <div className="flex items-center gap-1">
                <button
                  type="button"
                  onClick={handleCreate}
                  disabled={actionsDisabled}
                  aria-label="Nova conversa"
                  title="Nova conversa"
                  className="cursor-pointer rounded-lg p-2 text-primary transition-colors hover:bg-surface-container-low disabled:cursor-not-allowed disabled:opacity-40 dark:text-primary-fixed-dim dark:hover:bg-neutral-800"
                >
                  {isCreating ? <Loader2 className="h-4 w-4 animate-spin" /> : <Plus className="h-4 w-4" />}
                </button>

                <button
                  type="button"
                  onClick={onClose}
                  aria-label="Fechar lista"
                  title="Fechar lista"
                  className="cursor-pointer rounded-lg p-2 text-on-surface-variant transition-colors hover:bg-surface-container-low dark:text-neutral-400 dark:hover:bg-neutral-800"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>
            </header>

            {isStreaming && (
              <p className="shrink-0 border-b border-surface-container-high bg-surface-container-low px-3 py-2 text-[10px] font-semibold text-on-surface-variant dark:border-neutral-800 dark:bg-neutral-800/50 dark:text-neutral-400">
                Aguarde a resposta terminar para trocar de conversa.
              </p>
            )}

            {actionError && (
              <p className="shrink-0 border-b border-error/20 bg-error/5 px-3 py-2 text-[10px] font-semibold text-error">
                {actionError}
              </p>
            )}

            <div className="flex-1 overflow-y-auto p-2">
              {isLoading && (
                <div className="flex items-center justify-center gap-2 py-8 text-xs font-semibold text-on-surface-variant dark:text-neutral-400">
                  <Loader2 className="h-4 w-4 animate-spin" />
                  Carregando conversas
                </div>
              )}

              {!isLoading && listError && (
                <div className="space-y-3 px-2 py-8 text-center">
                  <p className="text-xs font-semibold text-error">
                    Não foi possível carregar suas conversas.
                  </p>
                  <button
                    type="button"
                    onClick={onRetryList}
                    className="cursor-pointer rounded-xl border border-surface-container-high px-3 py-2 text-[10px] font-black uppercase tracking-wider text-on-surface-variant transition-colors hover:border-primary hover:text-primary dark:border-neutral-800 dark:text-neutral-300"
                  >
                    Tentar novamente
                  </button>
                </div>
              )}

              {!isLoading && !listError && conversations.length === 0 && (
                <div className="flex flex-col items-center gap-2 px-4 py-10 text-center">
                  <MessageSquare className="h-6 w-6 text-on-surface-variant dark:text-neutral-500" />
                  <p className="text-xs font-semibold text-on-surface-variant dark:text-neutral-400">
                    Nenhuma conversa ainda.
                  </p>
                </div>
              )}

              {!isLoading &&
                !listError &&
                conversations.map((conversation) => {
                  const isActive = conversation.id === activeId;

                  if (editingId === conversation.id) {
                    return (
                      <div
                        key={conversation.id}
                        className="mb-1 flex items-center gap-1 rounded-xl bg-surface-container-low p-1.5 dark:bg-neutral-800"
                      >
                        <input
                          autoFocus
                          value={draftTitle}
                          onChange={(event) => setDraftTitle(event.target.value)}
                          onKeyDown={(event) => {
                            if (event.key === 'Enter') {
                              event.preventDefault();
                              void confirmRename(conversation.id);
                            }
                            if (event.key === 'Escape') cancelEditing();
                          }}
                          maxLength={80}
                          className="min-w-0 flex-1 rounded-lg bg-transparent px-2 py-1.5 text-xs font-semibold text-on-surface focus:outline-none dark:text-white"
                        />
                        <button
                          type="button"
                          onClick={() => void confirmRename(conversation.id)}
                          aria-label="Salvar nome"
                          title="Salvar nome"
                          className="cursor-pointer rounded-lg p-1.5 text-primary transition-colors hover:bg-surface-container dark:text-primary-fixed-dim dark:hover:bg-neutral-700"
                        >
                          <Check className="h-4 w-4" />
                        </button>
                        <button
                          type="button"
                          onClick={cancelEditing}
                          aria-label="Cancelar"
                          title="Cancelar"
                          className="cursor-pointer rounded-lg p-1.5 text-on-surface-variant transition-colors hover:bg-surface-container dark:text-neutral-400 dark:hover:bg-neutral-700"
                        >
                          <X className="h-4 w-4" />
                        </button>
                      </div>
                    );
                  }

                  return (
                    <div
                      key={conversation.id}
                      className={`mb-1 flex items-center gap-1 rounded-xl transition-colors ${
                        isActive
                          ? 'bg-surface-container-low dark:bg-neutral-800'
                          : 'hover:bg-surface-container-low dark:hover:bg-neutral-800/50'
                      }`}
                    >
                      <button
                        type="button"
                        onClick={() => {
                          onSelect(conversation.id);
                          onClose();
                        }}
                        disabled={actionsDisabled || isActive}
                        className="min-w-0 flex-1 cursor-pointer px-3 py-2.5 text-left disabled:cursor-not-allowed"
                      >
                        <p
                          className={`truncate text-xs font-semibold ${
                            isActive
                              ? 'text-primary dark:text-primary-fixed-dim'
                              : 'text-on-surface dark:text-neutral-200'
                          }`}
                        >
                          {conversation.title}
                        </p>
                        <p className="mt-0.5 text-[10px] font-bold uppercase tracking-wider text-on-surface-variant opacity-70 dark:text-neutral-500">
                          {formatActivity(conversation.last_activity_at)}
                        </p>
                      </button>

                      <button
                        type="button"
                        onClick={() => startEditing(conversation)}
                        disabled={actionsDisabled}
                        aria-label="Renomear conversa"
                        title="Renomear conversa"
                        className="shrink-0 cursor-pointer rounded-lg p-2 text-on-surface-variant transition-colors hover:text-primary disabled:cursor-not-allowed disabled:opacity-40 dark:text-neutral-400 dark:hover:text-primary-fixed-dim"
                      >
                        <Pencil className="h-3.5 w-3.5" />
                      </button>

                      <button
                        type="button"
                        onClick={() => requestDelete(conversation)}
                        disabled={actionsDisabled}
                        aria-label="Excluir conversa"
                        title="Excluir conversa"
                        className="mr-1 shrink-0 cursor-pointer rounded-lg p-2 text-on-surface-variant transition-colors hover:text-error disabled:cursor-not-allowed disabled:opacity-40 dark:text-neutral-400"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  );
                })}
            </div>
          </motion.aside>
        </div>
      )}
    </AnimatePresence>
  );
}
