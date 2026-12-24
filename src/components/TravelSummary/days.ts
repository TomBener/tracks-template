import { t } from '@/utils/const';
import { nf } from '@/utils/travel/format';
import type { JourneyDay } from '@/utils/travel/summary';

// How the travel summary draws a day of a journey (JourneyCalendar, one
// year; YearStrips, every year): faint while a journey stays somewhere,
// darker the further its legs went that day.

/** a day's opacity in the accent colour; null for a day of no journey */
export const dayOpacity = (d: JourneyDay | undefined): number | null =>
  !d ? null : d.legs === 0 ? 0.28 : d.km < 100 ? 0.5 : d.km < 1000 ? 0.75 : 1;

export const ACCENT = 'var(--color-accent)';

/** the opacities in the key, faint to dark */
export const KEY = [0.28, 0.5, 0.75, 1];

/** what a day was: "2019-07-20 · 成都 → 新疆 · 2 段 · 1,234 km" */
export function dayText(
  date: string,
  d: JourneyDay | undefined,
  title: (id: string) => string
): string {
  if (!d) return date;
  const parts = [date, d.journeys.map(title).join('、')];
  if (d.legs > 0)
    parts.push(
      t(`${d.legs} 段`, `${d.legs} ${d.legs === 1 ? 'leg' : 'legs'}`),
      `${nf.format(Math.round(d.km))} km`
    );
  return parts.join(' · ');
}
