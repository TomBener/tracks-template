import { IS_CHINESE } from '@/utils/const';

// shared pieces of the summary charts

export interface Series {
  key: string;
  label: string;
  color: string;
}

// a swatch and a name per series, above the plot
export const Legend = ({ series }: { series: Series[] }) => (
  <ul className="flex flex-wrap gap-x-4 gap-y-1 text-xs text-muted">
    {series.map((s) => (
      <li key={s.key} className="flex items-center gap-1.5">
        <span
          aria-hidden="true"
          className="h-2.5 w-2.5 rounded-[3px]"
          style={{ backgroundColor: s.color }}
        />
        {s.label}
      </li>
    ))}
  </ul>
);

export const tooltipStyle = {
  contentStyle: {
    backgroundColor: 'var(--color-surface)',
    border: '1px solid var(--color-border)',
    borderRadius: 10,
    boxShadow: '0 8px 24px rgb(0 0 0 / 0.18)',
    fontSize: 12,
  },
  labelStyle: { color: 'var(--color-text)', fontWeight: 600 },
  itemStyle: { color: 'var(--color-text)', padding: 0 },
};

// about five ticks from 0, on a 1 / 2 / 5 x 10^n step, so the axis reads in
// round numbers
export const niceTicks = (max: number, count = 5) => {
  const raw = Math.max(max, 1) / count;
  const magnitude = 10 ** Math.floor(Math.log10(raw));
  const step = [1, 2, 5, 10].map((m) => m * magnitude).find((s) => s >= raw)!;
  return Array.from({ length: Math.ceil(max / step) + 1 }, (_, i) => i * step);
};

// an axis's numbers, short: 20k, 1.5k; in Chinese, which counts in tens of
// thousands and writes no k, 2 万, 1.5 万, 5000
export const compact = (v: number) =>
  IS_CHINESE
    ? v >= 10000
      ? `${Number((v / 10000).toFixed(1))} 万`
      : `${v}`
    : v >= 1000
      ? `${Number((v / 1000).toFixed(1))}k`
      : `${v}`;

/**
 * The x axis's labels, made short where a chart is too narrow for them all
 * at full length (a phone's): 2025 as ’25, 10 月 as 10. Else recharts leaves
 * some out, the tallest bar's maybe. `width` is the chart's
 * (ResponsiveContainer's onResize); the y axis takes about 36 px of it.
 */
export const shortTicks =
  (width: number, count: number) =>
  (label: string): string =>
    width > 0 && (width - 36) / count < 32
      ? label.replace(/^\d{2}(\d{2})$/, '’$1').replace(/ ?月$/, '')
      : label;
