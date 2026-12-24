import { IS_CHINESE } from '@/utils/const';
import { MONTHS_EN } from '@/utils/stats';

/**
 * The months' names over a calendar, each at its share of the row (`at`,
 * 0–1). The row is a container: narrower than 21.5rem (a small phone's, or
 * one beside a column of years), 10 月, 11 月 and 12 月 would come within
 * 3 px of each other, so the Chinese names drop their 月 there.
 */
const MonthNames = ({ at }: { at: number[] }) => (
  <div
    className="@container relative h-4 text-[0.625rem] text-muted"
    aria-hidden="true"
  >
    {at.map((left, m) => (
      <span
        key={m}
        className="absolute top-0"
        style={{ left: `${left * 100}%` }}
      >
        {IS_CHINESE ? (
          <>
            {m + 1}
            <span className="hidden @min-[21.5rem]:inline"> 月</span>
          </>
        ) : (
          MONTHS_EN[m]
        )}
      </span>
    ))}
  </div>
);

export default MonthNames;
