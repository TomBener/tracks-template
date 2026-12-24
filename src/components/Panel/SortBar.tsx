import { useRef } from 'react';
import useToolbar from '@/hooks/useToolbar';
import { t } from '@/utils/const';

export interface Sort<K extends string> {
  key: K;
  /** smallest (or oldest) first */
  reversed: boolean;
}

/**
 * The sort buttons over a list, the activities' and the journeys' alike:
 * largest or newest first, and a second click on the same key reverses it.
 * One toolbar, arrow keys between its buttons.
 */
export default function SortBar<K extends string>({
  keys,
  labels,
  sort,
  onSort,
}: {
  keys: K[];
  labels: Record<K, string>;
  sort: Sort<K>;
  onSort: (_sort: Sort<K>) => void;
}) {
  const bar = useRef<HTMLDivElement>(null);
  const toolbar = useToolbar(bar, { selection: true });
  return (
    <div
      ref={bar}
      className="flex gap-0.5 rounded-lg bg-card-2 p-0.5"
      role="toolbar"
      aria-label={t('排序', 'Sort by')}
      {...toolbar}
    >
      {keys.map((key) => (
        <button
          key={key}
          type="button"
          aria-pressed={sort.key === key}
          onClick={() =>
            onSort({ key, reversed: sort.key === key && !sort.reversed })
          }
          className={`rounded-md px-2 py-0.5 text-xs font-medium transition-colors ${
            sort.key === key
              ? 'bg-card text-ink shadow-sm'
              : 'text-muted hover:text-ink'
          }`}
        >
          {labels[key]}
          {sort.key === key && (
            <span aria-hidden="true" className="ml-0.5">
              {sort.reversed ? '↑' : '↓'}
            </span>
          )}
        </button>
      ))}
    </div>
  );
}
