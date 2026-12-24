import { memo } from 'react';

export interface RankedItem {
  key: string;
  label: string;
  count: number;
  /** said before the count, e.g. the route's kilometres */
  detail?: string;
}

/** A list, the most first, each with how many and a bar for it. */
const Ranked = ({
  items,
  unit,
}: {
  items: RankedItem[];
  /** the count in words: "22 次" */
  unit: (_count: number) => string;
}) => {
  const most = Math.max(1, ...items.map((i) => i.count));
  return (
    <ol className="space-y-3">
      {items.map((i) => (
        <li key={i.key} className="text-sm">
          <div className="flex items-baseline justify-between gap-3">
            <span className="min-w-0 truncate font-medium">{i.label}</span>
            <span className="tabular shrink-0 text-xs text-muted">
              {i.detail && `${i.detail} · `}
              {unit(i.count)}
            </span>
          </div>
          <div className="mt-1.5 h-1.5 overflow-hidden rounded-full bg-card-2">
            <div
              className="h-full rounded-full"
              style={{
                width: `${(i.count / most) * 100}%`,
                backgroundColor: 'var(--color-accent)',
              }}
            />
          </div>
        </li>
      ))}
    </ol>
  );
};

export default memo(Ranked);
