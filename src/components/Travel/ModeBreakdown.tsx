import { memo } from 'react';
import { t } from '@/utils/const';
import { MODE_KEY, modeName, nf } from '@/utils/travel/format';
import type { Totals } from '@/utils/travel/stats';
import { MODES, type Mode } from '@/utils/travel/types';
import { BREAKDOWN_ROW } from '@/components/Panel/breakdownRow';
import styles from './travel.module.css';

/** a mode's colour, the token its lines on the map are drawn in */
export const modeColor = (mode: Mode) => `var(--color-mode-${MODE_KEY[mode]})`;

const ROW = BREAKDOWN_ROW;

/**
 * One row per way of getting about, as the map page has one per sport: how
 * many legs, and how far. The rows are the key to the lines' colours on the
 * map, and picking one narrows the map and the list to it.
 */
const ModeBreakdown = ({
  byMode,
  selected,
  onSelect,
}: {
  /** the year's legs and kilometres by mode, whatever mode is picked */
  byMode: Totals['byMode'];
  selected: Mode | null;
  onSelect: (mode: Mode) => void;
}) => {
  const rows = MODES.filter((m) => byMode[m].legs > 0).sort(
    (a, b) => byMode[b].legs - byMode[a].legs
  );
  if (!rows.length) return null;
  const most = byMode[rows[0]].legs;

  return (
    <section className="px-3 pb-4">
      <h2 className="eyebrow px-2 pb-1.5">{t('交通方式', 'Getting about')}</h2>
      <ul>
        {rows.map((m) => {
          const { legs, km } = byMode[m];
          const active = selected === m;
          return (
            <li key={m}>
              <button
                type="button"
                aria-pressed={active}
                onClick={() => onSelect(m)}
                className={`${ROW} ${
                  active ? 'bg-brand-soft' : 'hover:bg-ink/5'
                } ${selected && !active ? 'opacity-50 hover:opacity-100' : ''}`}
              >
                <span className="flex min-w-0 items-center gap-2">
                  <span
                    aria-hidden="true"
                    className={`h-2 w-2 shrink-0 rounded-full ${styles.swatch}`}
                    style={{ backgroundColor: modeColor(m) }}
                  />
                  <span className="truncate font-medium">{modeName(m)}</span>
                </span>
                <span
                  aria-hidden="true"
                  className="h-1.5 overflow-hidden rounded-full bg-ink/8"
                >
                  <span
                    className={`block h-full rounded-full ${styles.swatch}`}
                    style={{
                      width: `${Math.max(4, (legs / most) * 100)}%`,
                      backgroundColor: modeColor(m),
                    }}
                  />
                </span>
                <span className="tabular text-right text-muted">
                  {t(`${legs} 段`, `${legs}×`)}
                </span>
                <span className="tabular text-right">{nf.format(km)} km</span>
              </button>
            </li>
          );
        })}
      </ul>
    </section>
  );
};

export default memo(ModeBreakdown);
