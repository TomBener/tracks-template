import { memo, useEffect, useRef, useState } from 'react';
import { t } from '@/utils/const';
import useToolbar from '@/hooks/useToolbar';

interface IYearTabsProps {
  years: string[];
  year: string;
  // the year's routes are loading: a bar sweeps under the tabs
  loading?: boolean;
  // on a page of its own width (the summary page), the first tab starts
  // at the page's left margin, not inside the panel's padding
  flush?: boolean;
  // a tab after the oldest year, which isn't a year (the travel page's Fog
  // of World footprint): onChange gets its id
  extra?: { id: string; label: string };
  onChange: (_year: string) => void;
}

// Every year together, then each year newest first, and an extra tab if
// there is one, in one row that scrolls sideways (a mouse wheel scrolls it
// too), so the oldest are the ones that scroll out. Beside the map it sticks to the top of the panel, and tells
// the panel its height (--tabs-h) so the month headers below stick under
// it; on a phone it scrolls away, leaving the list more of the room under
// the pinned map.
const YearTabs = ({
  years,
  year,
  loading = false,
  flush = false,
  extra,
  onChange,
}: IYearTabsProps) => {
  const root = useRef<HTMLDivElement>(null);
  const strip = useRef<HTMLDivElement>(null);
  const toolbar = useToolbar(strip, { selection: true });
  useEffect(() => {
    const el = root.current;
    const panel = el?.parentElement;
    if (!el || !panel) return;
    const observer = new ResizeObserver(() =>
      panel.style.setProperty('--tabs-h', `${el.offsetHeight}px`)
    );
    observer.observe(el);
    return () => observer.disconnect();
  }, []);

  // which ends of the row have years scrolled out of view, to fade them
  const [more, setMore] = useState({ left: false, right: false });
  useEffect(() => {
    const el = strip.current;
    if (!el) return;
    const measure = () => {
      const left = el.scrollLeft > 1;
      const right = el.scrollLeft + el.clientWidth < el.scrollWidth - 1;
      setMore((m) =>
        m.left === left && m.right === right ? m : { left, right }
      );
    };
    // a wheel turned up or down scrolls the row sideways, until it can go
    // no further that way, and then the page
    const wheel = (e: WheelEvent) => {
      if (Math.abs(e.deltaY) <= Math.abs(e.deltaX)) return;
      const max = el.scrollWidth - el.clientWidth;
      if (max <= 0) return;
      if (
        (e.deltaY < 0 && el.scrollLeft <= 0) ||
        (e.deltaY > 0 && el.scrollLeft >= max - 1)
      ) {
        return;
      }
      e.preventDefault();
      el.scrollLeft += e.deltaY;
    };
    measure();
    el.addEventListener('scroll', measure, { passive: true });
    el.addEventListener('wheel', wheel, { passive: false });
    const observer = new ResizeObserver(measure);
    observer.observe(el);
    return () => {
      el.removeEventListener('scroll', measure);
      el.removeEventListener('wheel', wheel);
      observer.disconnect();
    };
  }, []);

  // keep the picked year in view, e.g. the oldest at the far end of the row
  useEffect(() => {
    const button = strip.current?.querySelector<HTMLElement>(
      '[aria-pressed="true"]'
    );
    if (!button || !strip.current) return;
    const { offsetLeft, offsetWidth } = button;
    const { scrollLeft, clientWidth } = strip.current;
    if (
      offsetLeft < scrollLeft ||
      offsetLeft + offsetWidth > scrollLeft + clientWidth
    ) {
      strip.current.scrollTo({ left: offsetLeft - 16, behavior: 'smooth' });
    }
  }, [year]);

  const fade = `linear-gradient(to right, ${more.left ? 'transparent, #000 2rem' : '#000'}, ${more.right ? '#000 calc(100% - 2rem), transparent' : '#000'})`;

  return (
    <div
      ref={root}
      className="panel-bar relative border-b border-line lg:sticky lg:top-0 lg:z-10"
    >
      <div
        ref={strip}
        className={`relative flex [scrollbar-width:none] gap-1 overflow-x-auto px-4 py-2.5 [&::-webkit-scrollbar]:hidden ${
          flush ? 'lg:px-1' : ''
        }`}
        style={{ maskImage: fade, WebkitMaskImage: fade }}
        role="toolbar"
        aria-label={t('年份', 'Year')}
        aria-busy={loading}
        {...toolbar}
      >
        {['Total', ...years, ...(extra ? [extra.id] : [])].map((y) => (
          <button
            key={y}
            type="button"
            aria-pressed={y === year}
            onClick={() => onChange(y)}
            className={`tabular shrink-0 rounded-lg px-3 py-1.5 text-sm font-semibold transition-colors ${
              y === year
                ? 'bg-brand text-page'
                : 'text-muted hover:bg-card-2 hover:text-ink'
            }`}
          >
            {y === 'Total'
              ? t('全部', 'All')
              : y === extra?.id
                ? extra.label
                : y}
          </button>
        ))}
      </div>
      {loading && <div aria-hidden="true" className="loading-bar" />}
    </div>
  );
};

export default memo(YearTabs);
