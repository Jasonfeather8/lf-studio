import React, { useMemo } from 'react';
import { AiChatMessage } from '../../types';
import { splitChartBlocks } from '../../utils/aiChart';
import AiChart from './AiChart';
import AiMarkdown from './AiMarkdown';

export default function AiMessageBubble({ message }: { message: AiChatMessage }) {
  const isUser = message.role === 'user';
  const segments = useMemo(
    () => (isUser ? [] : splitChartBlocks(message.content)),
    [isUser, message.content],
  );

  if (isUser) {
    return (
      <div data-testid="ai-message-user" className="flex justify-end">
        <div className="max-w-[85%] whitespace-pre-wrap break-words rounded-2xl rounded-br-md bg-primary px-4 py-3 text-sm leading-relaxed text-white">
          {message.content}
        </div>
      </div>
    );
  }

  return (
    <div data-testid="ai-message-assistant" className="flex justify-start">
      <div className="min-w-0 max-w-[85%] space-y-2 rounded-2xl rounded-bl-md bg-surface-container-low px-4 py-3 text-on-surface dark:bg-neutral-800 dark:text-neutral-100">
        {message.content.length === 0 ? (
          <span className="text-on-surface-variant dark:text-neutral-400">…</span>
        ) : (
          segments.map((segment, index) =>
            segment.type === 'chart' ? (
              <AiChart key={index} raw={segment.value} />
            ) : (
              <AiMarkdown key={index} content={segment.value} />
            ),
          )
        )}
      </div>
    </div>
  );
}
