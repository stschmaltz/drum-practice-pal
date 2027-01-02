import type { ReactNode } from 'react';
import { buttonClass, inputClass, quietButtonClass, smallHeadingClass } from '@/components/styles';

/** The search over a list of choices, with the way out of it. */
export function ChoiceSearch({
  label,
  query,
  onChange,
  onCancel,
}: {
  label: string;
  query: string;
  onChange: (query: string) => void;
  onCancel: () => void;
}) {
  return (
    <div className="flex items-center gap-2">
      <input
        type="search"
        className={`${inputClass} min-w-0 flex-1`}
        aria-label={label}
        placeholder={label}
        value={query}
        onChange={(event) => onChange(event.currentTarget.value)}
      />
      <button type="button" className={`${quietButtonClass} px-2!`} onClick={onCancel}>
        Cancel
      </button>
    </div>
  );
}

/** Scrolls inside itself, so that what is round it stays in reach. */
export function ChoiceList({ children }: { children: ReactNode }) {
  return (
    <div
      className="max-h-72 space-y-1 overflow-y-auto overscroll-contain p-0.5 short:max-h-48"
      onKeyDown={(event) => {
        // These scroll the list. The page's tempo keys would take them.
        if (['ArrowUp', 'ArrowDown', 'PageUp', 'PageDown'].includes(event.key))
          event.stopPropagation();
      }}
    >
      {children}
    </div>
  );
}

export function Choices({ title, children }: { title: string; children: ReactNode }) {
  return (
    <div role="group" aria-label={title} className="space-y-1">
      <p className={`${smallHeadingClass} pt-1`}>{title}</p>
      {children}
    </div>
  );
}

export function Choice({
  name,
  about,
  onPick,
}: {
  name: string;
  about?: string;
  onPick: () => void;
}) {
  return (
    <button
      type="button"
      className={`${buttonClass} w-full min-w-0 flex-col items-start! gap-0! px-3! py-1.5! text-left`}
      onClick={onPick}
    >
      <span className="max-w-full wrap-anywhere">{name}</span>
      {about && <span className="text-sm font-normal text-ink-soft">{about}</span>}
    </button>
  );
}
