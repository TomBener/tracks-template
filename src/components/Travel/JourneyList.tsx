import {
  memo,
  useCallback,
  useDeferredValue,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import { Link, useLocation } from 'react-router';
import openOnMap from '@/components/Summary/openOnMap';
import { t } from '@/utils/const';
import { activityPath } from '@/utils/utils';
import {
  clock,
  dateRange,
  days,
  journeyTitle,
  legName,
  legPlaces,
  monthDay,
  nameIn,
  nf,
  stationName,
  when,
} from '@/utils/travel/format';
import { THUMB_SIZE, thumbPaths } from '@/utils/travel/lines';
import type { LatLon } from '@/utils/travel/geo';
import type { Dataset, Journey, Leg } from '@/utils/travel/types';
import SearchField from '@/components/Panel/SearchField';
import SortBar, { type Sort } from '@/components/Panel/SortBar';
import { matchesWords, searchWords } from '@/utils/search';
import { journeySearchText } from '@/utils/travel/search';
import { modeColor } from './ModeBreakdown';
import styles from './travel.module.css';

type SortKey = 'date' | 'distance' | 'days';

const length = (j: Journey) => days(j.start, j.end);

// largest (or newest) first, as the activities on the map page; a second
// click on the same key reverses it. Ties go newest first.
const SORTS: Record<SortKey, (_a: Journey, _b: Journey) => number> = {
  date: (a, b) => b.start.localeCompare(a.start),
  distance: (a, b) => b.km - a.km || b.start.localeCompare(a.start),
  days: (a, b) => length(b) - length(a) || b.start.localeCompare(a.start),
};

const SORT_LABELS: Record<SortKey, string> = {
  date: t('日期', 'Date'),
  distance: t('距离', 'Distance'),
  days: t('天数', 'Days'),
};

/** how the list brings an opened journey into view: at once (a link) or
 * smoothly (picked on the map); none for one tapped in the list */
export type Reveal = 'instant' | 'smooth';

// A leg is laid out in three parts, each where the eye looks for it: when
// on the left (the day, the time it left, when it arrived), where and how
// in the middle (the places; the vehicle: mode, number, airline; the
// stations), and how far on the right. What the records don't have is
// left out.

/** "火车 G1234", "飞机 CA123 · 中国国际航空", "汽车": only a flight names its
 * operator (legs.csv has no other), and the kind of car or bus isn't
 * written */
function legVehicle(data: Dataset, leg: Leg): string {
  const name = legName(leg);
  return leg.carrier ? `${name} · ${nameIn(data, leg.carrier)}` : name;
}

// a space between Chinese and a Latin letter, a digit or a bracket round an
// airport's code: 到 North Station, 成都双流 (CTU) 出发
const latin = /[A-Za-z0-9()]/;
const join = (a: string, b: string) =>
  latin.test(a.at(-1) ?? '') || latin.test(b[0] ?? '') ? `${a} ${b}` : a + b;

/** "北京首都 (PEK) → 上海虹桥 (SHA)", or the one station known; in
 * English, "Beijing Capital (PEK) → Shanghai Hongqiao (SHA)" */
function legStations(data: Dataset, leg: Leg): string {
  const from = stationName(data, leg.fromStation);
  const to = stationName(data, leg.toStation);
  if (from && to) return `${from} → ${to}`;
  if (from) return t(join(from, '出发'), `from ${from}`);
  if (to) return t(join('到', to), `to ${to}`);
  return '';
}

/** the journey's legs drawn small, in their modes' colours */
const JourneyThumb = ({ data, journey, lines }: RowData) => {
  const paths = useMemo(
    () => thumbPaths(journey.legs.map((i) => lines[i])),
    [journey, lines]
  );
  return (
    <span
      aria-hidden="true"
      className="flex h-10 w-10 shrink-0 items-center justify-center rounded-[10px] bg-ink/6"
    >
      <svg
        viewBox={`0 0 ${THUMB_SIZE} ${THUMB_SIZE}`}
        className="h-full w-full"
      >
        {paths.map((d, k) => (
          <path
            key={k}
            d={d}
            fill="none"
            stroke={modeColor(data.legs[journey.legs[k]].mode)}
            strokeWidth={1.75}
            strokeLinecap="round"
            strokeLinejoin="round"
            vectorEffect="non-scaling-stroke"
            className={styles.swatch}
          />
        ))}
      </svg>
    </span>
  );
};

interface RowData {
  data: Dataset;
  journey: Journey;
  lines: LatLon[][];
}

// as long as the .fold animation in src/styles/index.css
const FOLD_MS = 200;

// Scroll the panel so an opened row and its legs show whole, under the
// sticky headers (the row's scroll margin), moving as little as it can; a
// row taller than the panel goes to its top. The legs are laid out at full
// height already, inside a grid row that is still unfolding.
const scrollUnfoldedIntoView = (
  row: HTMLElement,
  panel: HTMLElement,
  behavior: ScrollBehavior
) => {
  const legs = row.querySelector('.unfold > *');
  const height =
    (row.firstElementChild as HTMLElement).offsetHeight +
    (legs?.scrollHeight ?? 0) +
    16;
  const { top } = row.getBoundingClientRect();
  const view = panel.getBoundingClientRect();
  const from =
    view.top + (parseFloat(getComputedStyle(row).scrollMarginTop) || 0);
  let shift = 0;
  if (top < from) shift = top - from;
  else if (top + height > view.bottom)
    shift = Math.min(top + height - view.bottom, top - from);
  if (shift) panel.scrollBy({ top: shift, behavior });
};

const Row = memo(function Row({
  data,
  journey: j,
  lines,
  withYear,
  selected,
  focusedLeg,
  fold,
  onFolded,
  onSelect,
  onLeg,
  takeReveal,
  takeLegReveal,
}: RowData & {
  /** in a list by distance or days, out of its year */
  withYear: boolean;
  selected: boolean;
  focusedLeg: number | null;
  /** closed with no other opened: its legs fold away first */
  fold: boolean;
  onFolded: () => void;
  onSelect: (id: string) => void;
  onLeg: (index: number) => void;
  takeReveal: (id: string) => Reveal | null;
  takeLegReveal: (index: number) => boolean;
}) {
  const ref = useRef<HTMLLIElement>(null);
  const legsRef = useRef<HTMLDivElement>(null);
  const { search } = useLocation();
  // where the row was on screen when it was tapped
  const tappedAt = useRef<number | null>(null);
  const n = days(j.start, j.end);

  // a timer, not animationend: an animation off screen may never run
  useEffect(() => {
    if (!fold) return;
    const timer = window.setTimeout(onFolded, FOLD_MS);
    return () => window.clearTimeout(timer);
  }, [fold, onFolded]);

  // Closed, the legs stay in the page as hidden="until-found", which React
  // can't write: find in page still reaches a flight number or a station,
  // and opens the journey (the page listens for beforematch).
  useLayoutEffect(() => {
    const el = legsRef.current;
    if (!el) return;
    if (selected || fold) el.removeAttribute('hidden');
    else el.setAttribute('hidden', 'until-found');
  }, [selected, fold]);

  // As on the map page: a tapped row stays where it was, even when an open
  // row above it closes, and is brought into view if it is cut off; one
  // opened another way (on the map, by a link, by Back) is scrolled to with
  // its legs, beside the map in the panel, on a phone in the page under the
  // pinned map, and again once they have unfolded.
  useLayoutEffect(() => {
    const top = tappedAt.current;
    tappedAt.current = null;
    const el = ref.current;
    if (!selected || !el) return;
    const reveal = takeReveal(j.id);
    const aside = el.closest('aside');
    const panel =
      aside && getComputedStyle(aside).overflowY === 'auto' ? aside : null;
    if (top !== null) {
      const shift = el.getBoundingClientRect().top - top;
      if (shift)
        (panel ?? window).scrollBy({ top: shift, behavior: 'instant' });
      el.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
      return;
    }
    if (!reveal) return;
    const bringUp = panel
      ? (behavior: ScrollBehavior) =>
          scrollUnfoldedIntoView(el, panel, behavior)
      : (behavior: ScrollBehavior) =>
          el.scrollIntoView({ block: 'start', behavior });
    bringUp(reveal);
    let closed = false;
    const unfolding = el.querySelector('.unfold')?.getAnimations({
      subtree: true,
    });
    Promise.all((unfolding ?? []).map((a) => a.finished)).then(
      () => !closed && bringUp('smooth'),
      // the row closed before they ended
      () => {}
    );
    return () => {
      closed = true;
    };
    // a row keeps its journey, and takeReveal never changes: this runs when
    // the row opens
  }, [selected, j.id, takeReveal]);

  // a leg picked by the address (a link, Back) is brought into view too,
  // after its row, and again once the legs have unfolded: in a long
  // journey it may be well below the row's top
  useLayoutEffect(() => {
    const el = ref.current;
    if (!selected || focusedLeg === null || !el || !takeLegReveal(focusedLeg))
      return;
    const item = el.querySelector(`[data-leg="${focusedLeg}"]`);
    if (!item) return;
    const bringUp = (behavior: ScrollBehavior) =>
      item.scrollIntoView({ block: 'nearest', behavior });
    bringUp('instant');
    let closed = false;
    const unfolding = el.querySelector('.unfold')?.getAnimations({
      subtree: true,
    });
    Promise.all((unfolding ?? []).map((a) => a.finished)).then(
      () => !closed && bringUp('smooth'),
      () => {}
    );
    return () => {
      closed = true;
    };
  }, [selected, focusedLeg, takeLegReveal]);

  const modes = [...new Set(j.legs.map((i) => data.legs[i].mode))];

  return (
    <li
      ref={ref}
      data-journey={j.id}
      className={`scroll-mt-[calc(var(--tabs-h,53px)+var(--group-h,0px))] border-l-2 transition-colors max-lg:scroll-mt-[calc(var(--map-h)+var(--group-h,0px))] ${
        selected ? 'border-brand bg-card' : 'border-transparent'
      }`}
    >
      <button
        type="button"
        aria-expanded={selected}
        onClick={() => {
          tappedAt.current = ref.current?.getBoundingClientRect().top ?? null;
          onSelect(j.id);
        }}
        className="flex w-full items-center gap-3 py-2.5 pr-4 pl-[0.875rem] text-left transition-colors hover:bg-card-2/60"
      >
        <JourneyThumb data={data} journey={j} lines={lines} />
        <span className="min-w-0 flex-1">
          <span className="block truncate text-[0.9375rem] font-medium">
            {journeyTitle(data, j)}
          </span>
          <span className="mt-0.5 flex items-center gap-1.5 text-xs text-muted">
            <span aria-hidden="true" className="flex shrink-0 gap-0.5">
              {modes.map((m) => (
                <span
                  key={m}
                  className={`h-1.5 w-1.5 rounded-full ${styles.swatch}`}
                  style={{ backgroundColor: modeColor(m) }}
                />
              ))}
            </span>
            <span className="truncate">
              {withYear ? when(j) : dateRange(j.start, j.end)} ·{' '}
              {n === 1 ? t('当天', 'day trip') : t(`${n} 天`, `${n} days`)}
            </span>
          </span>
        </span>
        <span className="tabular shrink-0 text-right">
          <span className="block text-[0.9375rem] font-semibold">
            {nf.format(j.km)}
            <span className="ml-0.5 text-xs font-medium text-muted">km</span>
          </span>
          <span className="mt-0.5 block text-xs text-muted">
            {t(
              `${j.legs.length} 段`,
              `${j.legs.length} ${j.legs.length === 1 ? 'leg' : 'legs'}`
            )}
          </span>
        </span>
      </button>
      <div
        ref={legsRef}
        className={selected ? 'unfold' : fold ? 'fold' : undefined}
      >
        <div>
          <div className="pr-4 pb-4 pl-[3.625rem]">
            {/* role="list": Safari drops list semantics without markers */}
            <ol role="list">
              {j.legs.map((i) => {
                const leg = data.legs[i];
                const on = focusedLeg === i;
                return (
                  <li
                    key={i}
                    data-leg={i}
                    className="scroll-mt-[calc(var(--tabs-h,53px)+var(--group-h,0px))] max-lg:scroll-mt-[calc(var(--map-h)+var(--group-h,0px))]"
                  >
                    <button
                      type="button"
                      aria-pressed={on}
                      onClick={() => onLeg(i)}
                      className={`grid w-full grid-cols-[4.25rem_1fr_auto] gap-x-2 rounded-lg px-2 py-1.5 text-left transition-colors ${
                        on ? 'bg-brand-soft' : 'hover:bg-ink/5'
                      }`}
                    >
                      <span className="tabular text-xs leading-5 text-muted">
                        <span className="block font-medium text-ink">
                          {monthDay(leg.date)}
                        </span>
                        {leg.time && (
                          <span className="block">{clock(leg.time)}</span>
                        )}
                        {/* the arrival: its day when it is another */}
                        {leg.arriveDate && leg.arriveDate !== leg.date && (
                          <span className="block">
                            → {monthDay(leg.arriveDate)}
                          </span>
                        )}
                        {leg.arriveTime && (
                          <span className="block">
                            {leg.arriveDate && leg.arriveDate !== leg.date
                              ? clock(leg.arriveTime)
                              : `→ ${clock(leg.arriveTime)}`}
                          </span>
                        )}
                      </span>
                      <span className="min-w-0">
                        <span className="flex items-center gap-1.5 text-sm leading-5 font-medium">
                          <span
                            aria-hidden="true"
                            className={`h-2 w-2 shrink-0 rounded-full ${styles.swatch}`}
                            style={{ backgroundColor: modeColor(leg.mode) }}
                          />
                          {legPlaces(data, leg, true)}
                        </span>
                        <span className="mt-0.5 block text-xs leading-5 text-ink/80">
                          {legVehicle(data, leg)}
                        </span>
                        {legStations(data, leg) && (
                          <span className="block text-xs leading-5 text-muted">
                            {legStations(data, leg)}
                          </span>
                        )}
                      </span>
                      <span className="tabular text-right text-xs leading-5 text-muted">
                        {nf.format(leg.km)}
                        <span className="ml-0.5">km</span>
                      </span>
                    </button>
                    {/* a ride or walk the activity pages have */}
                    {leg.activity !== undefined && (
                      <Link
                        to={{ pathname: activityPath(leg.activity), search }}
                        onClick={openOnMap}
                        className="ml-[5.25rem] inline-block py-0.5 text-xs text-brand hover:underline"
                      >
                        {leg.mode === '步行'
                          ? t(
                              '在运动页查看这次步行',
                              'Open this walk in Activities'
                            )
                          : t(
                              '在运动页查看这次骑行',
                              'Open this ride in Activities'
                            )}
                        {/* which one, for a screen reader: a day can have
                            two such links to different rides */}
                        <span className="sr-only">
                          {t('：', ': ')}
                          {monthDay(leg.date)}
                          {leg.time && ` ${clock(leg.time)}`}{' '}
                          {legPlaces(data, leg, true)}
                        </span>
                      </Link>
                    )}
                  </li>
                );
              })}
            </ol>
          </div>
        </div>
      </div>
    </li>
  );
});

/**
 * The journeys shown, newest first; on 全部 grouped by year under headers
 * that stick, as the map page groups its activities by month. Picking one
 * shows it on the map and unfolds its legs in place; a leg shows itself.
 */
const JourneyList = ({
  data,
  lines,
  journeys,
  grouped,
  selected,
  focusedLeg,
  onSelect,
  onLeg,
  takeReveal,
  takeLegReveal,
}: {
  data: Dataset;
  lines: LatLon[][];
  journeys: Journey[];
  /** by year, under a header for each */
  grouped: boolean;
  selected: string | null;
  focusedLeg: number | null;
  onSelect: (id: string) => void;
  onLeg: (index: number) => void;
  takeReveal: (id: string) => Reveal | null;
  /** whether a leg picked by the address is still to be brought into view */
  takeLegReveal: (index: number) => boolean;
}) => {
  // a journey closed with none opened in its place folds its legs away;
  // when another opens instead they go at once, so the row tapped stays
  // where it was
  const [previous, setPrevious] = useState(selected);
  const [folding, setFolding] = useState<string | null>(null);
  if (previous !== selected) {
    setPrevious(selected);
    setFolding(selected === null ? previous : null);
  }
  const folded = useCallback(() => setFolding(null), []);

  const [sort, setSort] = useState<Sort<SortKey>>({
    key: 'date',
    reversed: false,
  });
  // the sort buttons answer at once, the list re-orders just after
  const listSort = useDeferredValue(sort);
  const byDate = listSort.key === 'date';

  // the list's own search (src/utils/search.ts), within the year and the
  // filters picked: the field answers at once, the list just after. The
  // journey open stays, with its legs.
  const [query, setQuery] = useState('');
  const words = searchWords(useDeferredValue(query));
  const searching = words.length > 0;
  const texts = useMemo(
    () =>
      searching
        ? new Map(journeys.map((j) => [j.id, journeySearchText(data, j)]))
        : null,
    [data, journeys, searching]
  );
  const wordsKey = words.join(' ');
  const found = useMemo(
    () =>
      texts
        ? journeys.filter(
            (j) =>
              j.id === selected || matchesWords(texts.get(j.id) ?? '', words)
          )
        : journeys,
    // the words, by their key
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [journeys, texts, wordsKey, selected]
  );

  // by date on 全部, under the years; otherwise one list
  const groups = useMemo(() => {
    const f = SORTS[listSort.key];
    const sorted = found.toSorted(listSort.reversed ? (a, b) => f(b, a) : f);
    if (!grouped || listSort.key !== 'date')
      return [{ year: null, journeys: sorted }];
    const byYear: { year: number | null; journeys: Journey[] }[] = [];
    for (const j of sorted) {
      const last = byYear[byYear.length - 1];
      if (last?.year === j.year) last.journeys.push(j);
      else byYear.push({ year: j.year, journeys: [j] });
    }
    return byYear;
  }, [found, grouped, listSort]);

  return (
    <section id="journey-list" className="pb-6">
      <div className="flex items-center justify-between gap-3 px-5 pt-2 pb-2">
        <h2 className="eyebrow">
          {searching
            ? t(
                `旅程 · ${found.length} / ${journeys.length}`,
                `Journeys · ${found.length} of ${journeys.length}`
              )
            : t(`旅程 · ${journeys.length}`, `Journeys · ${journeys.length}`)}
        </h2>
        <SortBar
          keys={Object.keys(SORTS) as SortKey[]}
          labels={SORT_LABELS}
          sort={sort}
          onSort={setSort}
        />
      </div>
      <SearchField
        value={query}
        onChange={setQuery}
        placeholder={t(
          '地点、车站、航班或车次',
          'Place, station, flight or train'
        )}
      />
      {searching && found.length === 0 && (
        <p className="px-5 py-3 text-sm text-muted">
          {t('没有找到', 'Nothing found')}
        </p>
      )}
      {groups.map(({ year, journeys: group }) => (
        // the height of the year header that sticks above its rows: a row
        // scrolled into view stops just under it
        <section
          key={year ?? 'all'}
          className={
            year !== null ? '[--group-h:calc(1.75rem+2px)]' : undefined
          }
        >
          {year !== null && (
            <h3 className="panel-bar sticky top-[var(--map-h)] z-[5] flex items-baseline justify-between border-y border-line px-5 py-1.5 text-xs lg:top-[var(--tabs-h,53px)]">
              <span className="font-semibold">
                {t(`${year} 年`, String(year))}
              </span>
              <span className="tabular text-muted">
                {t(`${group.length} 次`, `${group.length}×`)} ·{' '}
                {nf.format(group.reduce((s, j) => s + j.km, 0))} km
              </span>
            </h3>
          )}
          <ul>
            {group.map((j) => (
              <Row
                key={j.id}
                data={data}
                journey={j}
                lines={lines}
                withYear={grouped && !byDate}
                selected={j.id === selected}
                focusedLeg={j.id === selected ? focusedLeg : null}
                fold={j.id === folding}
                onFolded={folded}
                onSelect={onSelect}
                onLeg={onLeg}
                takeReveal={takeReveal}
                takeLegReveal={takeLegReveal}
              />
            ))}
          </ul>
        </section>
      ))}
    </section>
  );
};

export default memo(JourneyList);
