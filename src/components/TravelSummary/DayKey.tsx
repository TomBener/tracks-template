import { t } from '@/utils/const';
import { ACCENT, KEY } from './days';

/** The key to the days' shades: a day on a journey, then the legs' length. */
const DayKey = () => (
  <span
    className="flex shrink-0 items-center gap-1 text-xs text-muted"
    aria-hidden="true"
  >
    <span
      className="h-2.5 w-2.5 rounded-[3px]"
      style={{ backgroundColor: ACCENT, opacity: KEY[0] }}
    />
    {t('在旅程中', 'On a journey')}
    <span className="ml-2.5 flex gap-0.5">
      {KEY.slice(1).map((o) => (
        <span
          key={o}
          className="h-2.5 w-2.5 rounded-[3px]"
          style={{ backgroundColor: ACCENT, opacity: o }}
        />
      ))}
    </span>
    {t('当天有行程，越远越深', 'Travelling that day, darker for further')}
  </span>
);

export default DayKey;
