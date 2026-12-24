import { useEffect, useRef } from 'react';
import { t } from '@/utils/const';
import { isTouchDevice } from '@/utils/utils';

/**
 * A search over the list under it, the activities' or the journeys'
 * (src/utils/search.ts). / anywhere on the page but in another field puts
 * the cursor in it; Escape clears it, and leaves it when it is clear.
 */
const SearchField = ({
  value,
  onChange,
  onFocus,
  placeholder,
}: {
  value: string;
  onChange: (_value: string) => void;
  onFocus?: () => void;
  placeholder: string;
}) => {
  const input = useRef<HTMLInputElement>(null);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== '/' || e.metaKey || e.ctrlKey || e.altKey) return;
      const target = e.target as HTMLElement | null;
      if (target?.closest('input, textarea, select, [contenteditable="true"]'))
        return;
      e.preventDefault();
      input.current?.focus();
      input.current?.select();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);
  return (
    <div className="relative px-5 pb-2">
      <svg
        viewBox="0 0 16 16"
        aria-hidden="true"
        className="pointer-events-none absolute top-1/2 left-7.5 size-3.5 -translate-y-[calc(50%+0.25rem)] fill-none stroke-current [stroke-width:1.6] text-muted [stroke-linecap:round]"
      >
        <circle cx="7" cy="7" r="4.75" />
        <path d="M10.5 10.5 14 14" />
      </svg>
      <input
        ref={input}
        type="search"
        value={value}
        onChange={(e) => onChange(e.target.value)}
        onFocus={onFocus}
        onKeyDown={(e) => {
          if (e.key !== 'Escape') return;
          e.preventDefault();
          if (value) onChange('');
          else e.currentTarget.blur();
        }}
        placeholder={placeholder}
        aria-label={t('搜索', 'Search')}
        enterKeyHint="search"
        autoComplete="off"
        spellCheck={false}
        // 16px on a touch screen, which zooms the page into a field set
        // smaller
        className="peer w-full rounded-lg border border-line bg-card-2 py-1 pr-8 pl-7.5 text-sm text-ink placeholder:text-muted focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-brand pointer-coarse:text-base [&::-webkit-search-cancel-button]:hidden"
      />
      {value ? (
        <button
          type="button"
          onClick={() => {
            onChange('');
            input.current?.focus();
          }}
          aria-label={t('清除搜索', 'Clear the search')}
          className="absolute top-1/2 right-6.5 grid size-6 -translate-y-[calc(50%+0.25rem)] place-items-center rounded-md text-muted hover:text-ink"
        >
          <svg
            viewBox="0 0 12 12"
            aria-hidden="true"
            className="size-2.5 fill-none stroke-current [stroke-width:1.6] [stroke-linecap:round]"
          >
            <path d="M2.5 2.5l7 7M9.5 2.5l-7 7" />
          </svg>
        </button>
      ) : (
        !isTouchDevice() && (
          <kbd
            aria-hidden="true"
            className="pointer-events-none absolute top-1/2 right-7 -translate-y-[calc(50%+0.25rem)] rounded border border-line px-1 font-sans text-[0.625rem] leading-4 text-muted peer-focus:hidden"
          >
            /
          </kbd>
        )
      )}
    </div>
  );
};

export default SearchField;
