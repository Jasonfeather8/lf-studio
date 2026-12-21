import { useId, useState } from 'react';
import { Plus, Tag, X } from 'lucide-react';
import { mergeWithCustom } from '../../constants/exerciseTags';

interface TagInputProps {
  label: string;
  value: string[];
  onChange: (tags: string[]) => void;
  suggestions: string[];
  placeholder?: string;
  testId?: string;
}

export default function TagInput({ label, value, onChange, suggestions, placeholder, testId }: TagInputProps) {
  const id = useId();
  const [selectedSuggestion, setSelectedSuggestion] = useState('');
  const [customTag, setCustomTag] = useState('');
  const options = mergeWithCustom(suggestions, value);

  const addTag = (tag: string) => {
    const trimmedTag = tag.trim();
    if (!trimmedTag || value.some((current) => current.trim().toLowerCase() === trimmedTag.toLowerCase())) return;
    onChange(mergeWithCustom([], [...value, trimmedTag]));
  };

  const addCustomTag = () => {
    addTag(customTag);
    setCustomTag('');
  };

  return (
    <div data-testid={testId} className="space-y-3 rounded-2xl bg-[#f4f7f6] p-4 dark:bg-neutral-950">
      <div className="flex items-center gap-2">
        <Tag className="h-4 w-4 text-[#0a5c4e] dark:text-teal-400" aria-hidden="true" />
        <label htmlFor={id} className="text-xs font-bold text-neutral-700 dark:text-neutral-200">{label}</label>
      </div>

      <div className="flex flex-wrap gap-2">
        {value.map((tag, index) => (
          <span
            key={`${tag}-${index}`}
            data-testid={testId ? `${testId}-chip` : undefined}
            className="inline-flex items-center gap-1.5 rounded-xl border border-[#0a5c4e]/15 bg-white px-3 py-1.5 text-xs font-bold text-[#0a5c4e] dark:border-teal-800 dark:bg-neutral-900 dark:text-teal-300"
          >
            {tag}
            <button
              type="button"
              onClick={() => onChange(value.filter((_, tagIndex) => tagIndex !== index))}
              aria-label={`Remover ${tag}`}
              className="rounded-full p-0.5 hover:bg-[#0a5c4e]/10 dark:hover:bg-teal-900/50"
            >
              <X className="h-3.5 w-3.5" aria-hidden="true" />
            </button>
          </span>
        ))}
      </div>

      <select
        id={id}
        value={selectedSuggestion}
        onChange={(event) => {
          addTag(event.target.value);
          setSelectedSuggestion('');
        }}
        className="w-full rounded-xl border border-neutral-200 bg-white px-3 py-2.5 text-xs font-semibold text-neutral-700 outline-none focus:ring-1 focus:ring-[#0a5c4e] dark:border-neutral-800 dark:bg-neutral-900 dark:text-neutral-200 dark:focus:ring-teal-500"
      >
        <option value="">{placeholder || `Selecionar ${label.toLowerCase()}`}</option>
        {options.map((option) => <option key={option} value={option}>{option}</option>)}
      </select>

      <div className="flex gap-2">
        <input
          type="text"
          value={customTag}
          onChange={(event) => setCustomTag(event.target.value)}
          onKeyDown={(event) => {
            if (event.key === 'Enter') {
              event.preventDefault();
              addCustomTag();
            }
          }}
          aria-label={`Nova tag personalizada de ${label.toLowerCase()}`}
          placeholder="Adicionar tag personalizada..."
          className="min-w-0 flex-1 rounded-xl border border-neutral-200 bg-white px-3 py-2.5 text-xs font-semibold text-neutral-700 outline-none placeholder:text-neutral-400 focus:ring-1 focus:ring-[#0a5c4e] dark:border-neutral-800 dark:bg-neutral-900 dark:text-neutral-200 dark:focus:ring-teal-500"
        />
        <button
          type="button"
          onClick={addCustomTag}
          className="inline-flex shrink-0 items-center gap-1.5 rounded-xl bg-[#0a5c4e] px-3 py-2.5 text-xs font-bold text-white hover:bg-[#084a3f] dark:bg-teal-700 dark:hover:bg-teal-600"
        >
          <Plus className="h-3.5 w-3.5" aria-hidden="true" />
          Adicionar
        </button>
      </div>
    </div>
  );
}
