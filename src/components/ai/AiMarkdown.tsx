import React from 'react';
import ReactMarkdown, { type Components } from 'react-markdown';
import remarkGfm from 'remark-gfm';
import rehypeRaw from 'rehype-raw';
import rehypeSanitize, { defaultSchema } from 'rehype-sanitize';

/**
 * O texto vem de um modelo de linguagem, então é tratado como conteúdo não
 * confiável: o HTML é permitido apenas para o sublinhado e todo o resto passa
 * pelo sanitizador (que remove scripts, eventos e protocolos perigosos).
 */
const schema = {
  ...defaultSchema,
  tagNames: [...(defaultSchema.tagNames ?? []), 'u'],
  attributes: {
    ...defaultSchema.attributes,
    th: [...(defaultSchema.attributes?.th ?? []), 'align'],
    td: [...(defaultSchema.attributes?.td ?? []), 'align'],
  },
};

const components: Components = {
  h1: ({ node, ...props }) => <h1 className="text-base font-black tracking-tight" {...props} />,
  h2: ({ node, ...props }) => <h2 className="text-sm font-black tracking-tight" {...props} />,
  h3: ({ node, ...props }) => <h3 className="text-sm font-bold tracking-tight" {...props} />,
  h4: ({ node, ...props }) => <h4 className="text-xs font-bold" {...props} />,
  h5: ({ node, ...props }) => <h5 className="text-xs font-bold opacity-90" {...props} />,
  h6: ({ node, ...props }) => <h6 className="text-[11px] font-bold uppercase tracking-wider opacity-80" {...props} />,

  p: ({ node, ...props }) => <p className="text-sm leading-relaxed" {...props} />,
  strong: ({ node, ...props }) => <strong className="font-bold" {...props} />,
  em: ({ node, ...props }) => <em className="italic" {...props} />,
  del: ({ node, ...props }) => <del className="line-through opacity-70" {...props} />,
  u: ({ node, ...props }) => <u className="underline underline-offset-2" {...props} />,

  ul: ({ node, ...props }) => <ul className="list-disc space-y-1 pl-5 text-sm leading-relaxed" {...props} />,
  ol: ({ node, ...props }) => <ol className="list-decimal space-y-1 pl-5 text-sm leading-relaxed" {...props} />,
  li: ({ node, ...props }) => <li className="pl-0.5" {...props} />,

  a: ({ node, ...props }) => (
    <a
      {...props}
      target="_blank"
      rel="noopener noreferrer"
      className="font-semibold text-primary underline underline-offset-2 dark:text-primary-fixed-dim"
    />
  ),

  blockquote: ({ node, ...props }) => (
    <blockquote
      className="border-l-2 border-primary/40 pl-3 text-sm italic opacity-90 dark:border-primary-fixed-dim/40"
      {...props}
    />
  ),

  hr: ({ node, ...props }) => (
    <hr className="border-surface-container-high dark:border-neutral-700" {...props} />
  ),

  code: ({ node, className, ...props }) => (
    <code
      {...props}
      className={`rounded bg-black/5 px-1.5 py-0.5 font-mono text-[11px] dark:bg-white/10 ${className ?? ''}`}
    />
  ),

  // O bloco de código herda a largura do chat e rola sozinho quando é maior.
  pre: ({ node, className, ...props }) => (
    <pre
      {...props}
      className={`max-w-full overflow-x-auto rounded-xl bg-surface-container-low p-3 text-[11px] leading-relaxed dark:bg-neutral-900/70 [&>code]:bg-transparent [&>code]:p-0 [&>code]:text-[11px] ${className ?? ''}`}
    />
  ),

  // A planilha mantém a largura do chat e ganha rolagem horizontal própria.
  table: ({ node, ...props }) => (
    <div className="max-w-full overflow-x-auto">
      <table className="w-max min-w-full border-collapse text-xs" {...props} />
    </div>
  ),
  thead: ({ node, ...props }) => <thead className="bg-surface-container-low dark:bg-neutral-900/70" {...props} />,
  th: ({ node, ...props }) => (
    <th
      className="border border-surface-container-high px-2.5 py-1.5 text-left font-bold whitespace-nowrap dark:border-neutral-700"
      {...props}
    />
  ),
  td: ({ node, ...props }) => (
    <td
      className="border border-surface-container-high px-2.5 py-1.5 align-top dark:border-neutral-700"
      {...props}
    />
  ),
};

export default function AiMarkdown({ content }: { content: string }) {
  return (
    <div className="min-w-0 space-y-2 break-words text-sm">
      <ReactMarkdown
        remarkPlugins={[remarkGfm]}
        rehypePlugins={[rehypeRaw, [rehypeSanitize, schema]]}
        components={components}
      >
        {content}
      </ReactMarkdown>
    </div>
  );
}
