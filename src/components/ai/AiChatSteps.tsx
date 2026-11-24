import React from 'react';
import { Check, Loader2 } from 'lucide-react';
import { AiChatStep } from '../../types';

/**
 * Acompanhamento do que a IA está fazendo: cada etapa anunciada fica na lista e
 * a última em andamento gira até a próxima chegar.
 */
export default function AiChatSteps({ steps }: { steps: AiChatStep[] }) {
  return (
    <ol className="space-y-1.5">
      {steps.map((step) => {
        const isCurrent = !step.done;

        return (
          <li key={step.id} className="flex items-center gap-2 text-[11px] font-semibold">
            {isCurrent ? (
              <Loader2 className="h-3.5 w-3.5 shrink-0 animate-spin text-primary dark:text-primary-fixed-dim" />
            ) : (
              <Check className="h-3.5 w-3.5 shrink-0 text-primary/60 dark:text-primary-fixed-dim/60" />
            )}
            <span
              className={
                isCurrent
                  ? 'text-on-surface dark:text-neutral-200'
                  : 'text-on-surface-variant dark:text-neutral-500'
              }
            >
              {step.label}
            </span>
          </li>
        );
      })}
    </ol>
  );
}
