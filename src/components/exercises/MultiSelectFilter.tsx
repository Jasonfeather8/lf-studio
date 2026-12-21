import { useEffect, useRef, useState } from 'react';
import { Check, ChevronDown } from 'lucide-react';

interface MultiSelectFilterProps {
  label: string;
  options: string[];
  value: string[];
  onChange: (value: string[]) => void;
  testId?: string;
}

export default function MultiSelectFilter({ label, options, value, onChange, testId }: MultiSelectFilterProps) {
  const [isOpen, setIsOpen] = useState(false);
  const containerRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const handleOutsideMouseDown = (event: MouseEvent) => {
      if (containerRef.current && !containerRef.current.contains(event.target as Node)) {
        setIsOpen(false);
      }
    };

    document.addEventListener('mousedown', handleOutsideMouseDown);
    return () => document.removeEventListener('mousedown', handleOutsideMouseDown);
  }, []);

  const buttonLabel = value.length === 0
    ? label
    : value.length === 1
      ? value[0]
      : `${label} (${value.length})`;

  const toggleOption = (option: string) => {
    onChange(value.includes(option)
      ? value.filter((selected) => selected !== option)
      : [...value, option]);
  };

  return (
    <div ref={containerRef} className="relative min-w-0" data-testid={testId}>
      <button
        type="button"
        aria-expanded={isOpen}
        onClick={() => setIsOpen((open) => !open)}
        className="flex w-full min-w-0 items-center justify-between gap-2 bg-[#f4f7f6] dark:bg-neutral-850 border-none rounded-xl px-3 py-2.5 text-xs font-bold text-neutral-600 dark:text-neutral-300 focus:outline-none"
      >
        <span className="truncate">{buttonLabel}</span>
        <ChevronDown className="h-3.5 w-3.5 shrink-0" />
      </button>
      {isOpen && (
        <div className="absolute z-20 mt-1 w-full max-h-56 overflow-y-auto rounded-xl border border-neutral-200 dark:border-neutral-700 bg-white dark:bg-neutral-900 p-1.5 shadow-lg">
          {value.length > 0 && (
            <button
              type="button"
              onClick={() => onChange([])}
              className="w-full truncate rounded-lg px-2 py-1.5 text-left text-xs font-bold text-[#0a5c4e] hover:bg-neutral-50 dark:text-teal-400 dark:hover:bg-neutral-800"
            >
              Limpar
            </button>
          )}
          {options.length === 0 ? (
            <p className="px-2 py-2 text-xs font-medium text-neutral-400">Nenhuma opção disponível</p>
          ) : (
            options.map((option) => {
              const isSelected = value.includes(option);
              return (
                <button
                  key={option}
                  type="button"
                  role="option"
                  aria-selected={isSelected}
                  onClick={() => toggleOption(option)}
                  className="flex w-full min-w-0 items-center gap-2 rounded-lg px-2 py-1.5 text-left text-xs font-medium text-neutral-700 hover:bg-neutral-50 dark:text-neutral-200 dark:hover:bg-neutral-800"
                >
                  <span className={`flex h-4 w-4 shrink-0 items-center justify-center rounded border ${isSelected ? 'border-[#0a5c4e] bg-[#0a5c4e] text-white dark:border-teal-400 dark:bg-teal-400 dark:text-neutral-950' : 'border-neutral-300 dark:border-neutral-600'}`}>
                    {isSelected && <Check className="h-3 w-3" />}
                  </span>
                  <span className="truncate">{option}</span>
                </button>
              );
            })
          )}
        </div>
      )}
    </div>
  );
}
