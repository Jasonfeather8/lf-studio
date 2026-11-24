import React, { useState } from 'react';
import { AlertTriangle, Check, Copy, RotateCcw, X } from 'lucide-react';
import { AiChatError } from '../../types';

interface AiChatErrorCardProps {
  error: AiChatError;
  onRetry: () => void;
  onDismiss: () => void;
}

/**
 * Cartão de erro: explica em linguagem clara o que houve, guarda o código do
 * problema para o suporte e permite repetir o pedido sem perder a conversa.
 */
export default function AiChatErrorCard({ error, onRetry, onDismiss }: AiChatErrorCardProps) {
  const [copied, setCopied] = useState(false);

  const copyDetails = async () => {
    const details = `Código: ${error.code}\nMensagem: ${error.message}`;

    try {
      await navigator.clipboard.writeText(details);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 2000);
    } catch {
      setCopied(false);
    }
  };

  return (
    <div className="rounded-2xl border border-error/30 bg-error/5 p-3">
      <div className="flex items-start gap-2">
        <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-error" />
        <div className="min-w-0 flex-1">
          <p className="text-xs font-bold text-error">{error.message}</p>
          <p className="mt-1 text-[10px] font-bold uppercase tracking-wider text-error/70">
            Código: {error.code}
          </p>
        </div>
        <button
          type="button"
          onClick={onDismiss}
          aria-label="Fechar aviso"
          title="Fechar aviso"
          className="cursor-pointer rounded-lg p-1 text-error/70 transition-colors hover:text-error"
        >
          <X className="h-3.5 w-3.5" />
        </button>
      </div>

      <div className="mt-3 flex flex-wrap items-center gap-2">
        {error.retryable && (
          <button
            type="button"
            onClick={onRetry}
            className="flex cursor-pointer items-center gap-1.5 rounded-xl bg-primary px-3 py-2 text-[10px] font-black uppercase tracking-wider text-white transition-opacity hover:opacity-90"
          >
            <RotateCcw className="h-3.5 w-3.5" />
            Tentar novamente
          </button>
        )}

        <button
          type="button"
          onClick={() => void copyDetails()}
          className="flex cursor-pointer items-center gap-1.5 rounded-xl border border-error/30 px-3 py-2 text-[10px] font-black uppercase tracking-wider text-error transition-colors hover:bg-error/10"
        >
          {copied ? <Check className="h-3.5 w-3.5" /> : <Copy className="h-3.5 w-3.5" />}
          {copied ? 'Copiado' : 'Copiar código'}
        </button>
      </div>

      <p className="mt-2 text-[10px] leading-relaxed text-on-surface-variant dark:text-neutral-400">
        Se o problema continuar, fale com o suporte informando o código acima.
      </p>
    </div>
  );
}
