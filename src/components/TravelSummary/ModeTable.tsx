import { memo } from 'react';
import { modeColor } from '@/components/Travel/ModeBreakdown';
import { t } from '@/utils/const';
import { modeName, nf } from '@/utils/travel/format';
import type { Totals } from '@/utils/travel/stats';
import { MODES } from '@/utils/travel/types';

// the shares named under the bar
const NAMED = 3;

/**
 * Each way of getting about: how many legs and how far, under one bar of
 * how the distance splits between them.
 */
const ModeTable = ({ byMode }: { byMode: Totals['byMode'] }) => {
  const modes = MODES.filter((m) => byMode[m].legs > 0).sort(
    (a, b) => byMode[b].km - byMode[a].km
  );
  const total = modes.reduce((sum, m) => sum + byMode[m].km, 0);
  const share = (km: number) =>
    total > 0 ? Math.round((km / total) * 100) : 0;
  const shares = modes
    .slice(0, NAMED)
    .map((m) => `${modeName(m)} ${share(byMode[m].km)}%`);
  return (
    <>
      {modes.length > 1 && (
        <div className="mb-5">
          <div
            role="img"
            aria-label={`${t('里程占比', 'Share of distance')}: ${shares.join(', ')}`}
            className="flex h-2.5 gap-[2px] overflow-hidden rounded-full"
          >
            {modes.map((m) => (
              <span
                key={m}
                className="min-w-[3px] basis-0"
                style={{
                  flexGrow: byMode[m].km,
                  backgroundColor: modeColor(m),
                }}
              />
            ))}
          </div>
          <p className="tabular mt-2.5 flex flex-wrap gap-x-4 gap-y-1 text-xs text-muted">
            <span>{t('里程占比', 'Share of distance')}</span>
            {shares.map((text) => (
              <span key={text}>{text}</span>
            ))}
          </p>
        </div>
      )}
      <div className="-mx-1 overflow-x-auto">
        <table className="tabular w-full text-sm">
          <thead>
            <tr className="text-left text-xs text-muted">
              <th className="px-1 pb-2 font-medium">{t('方式', 'Mode')}</th>
              <th className="px-1 pb-2 text-right font-medium">
                {t('段数', 'Legs')}
              </th>
              <th className="px-1 pb-2 text-right font-medium">
                {t('里程', 'Distance')}
              </th>
            </tr>
          </thead>
          <tbody>
            {modes.map((m) => (
              <tr key={m} className="border-t border-line">
                <td className="px-1 py-2">
                  <span className="flex items-center gap-2 font-medium">
                    <span
                      aria-hidden="true"
                      className="h-2 w-2 shrink-0 rounded-full"
                      style={{ backgroundColor: modeColor(m) }}
                    />
                    {modeName(m)}
                  </span>
                </td>
                <td className="px-1 py-2 text-right">
                  {nf.format(byMode[m].legs)}
                </td>
                <td className="px-1 py-2 text-right">
                  {nf.format(Math.round(byMode[m].km))} km
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </>
  );
};

export default memo(ModeTable);
