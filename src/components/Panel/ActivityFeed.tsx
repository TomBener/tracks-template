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
import { IS_CHINESE, SHOW_ELEVATION_GAIN, t } from '@/utils/const';
import { hasTravelAccess } from '@/utils/scope';
import { travelPath } from '@/utils/travel/address';
import { loadTravelLinks } from '@/utils/travel/data';
import {
  Activity,
  DIST_UNIT,
  ELEV_UNIT,
  M_TO_ELEV,
  colorFromType,
  convertMovingTime2Sec,
  isIndoorActivity,
  labelForType,
  placeLine,
  sortDateFunc,
  titleForActivity,
} from '@/utils/utils';
import {
  formatClock,
  formatDistance,
  formatElevation,
  formatHours,
  formatWhen,
  MONTHS_EN,
  paceOrSpeed,
} from '@/utils/stats';
import type { Streams } from '@/hooks/useStreams';
import { useFlightControls } from '@/components/ActivityMap/useRouteFlight';
import openOnMap from '@/components/Summary/openOnMap';
import ShareImage from './ShareImage';
import type { Reveal } from '@/pages/mapView';
import ActivityChart from './ActivityChart';
import RouteThumb from './RouteThumb';
import SearchField from './SearchField';
import SortBar, { type Sort } from './SortBar';
import {
  type Addresses,
  activitySearchText,
  loadAddresses,
  matchesWords,
  searchWords,
} from '@/utils/search';
import SameRoute from './SameRoute';

type SortKey = 'date' | 'distance' | 'climb' | 'time';

const seconds = (activity: Activity) =>
  convertMovingTime2Sec(activity.moving_time);

// largest (or newest) first; a second click on the same key reverses it
const SORTS: Record<SortKey, (_a: Activity, _b: Activity) => number> = {
  date: sortDateFunc,
  distance: (a, b) => b.distance - a.distance,
  climb: (a, b) => (b.elevation_gain ?? 0) - (a.elevation_gain ?? 0),
  time: (a, b) => seconds(b) - seconds(a),
};

const SORT_LABELS: Record<SortKey, string> = {
  date: t('日期', 'Date'),
  distance: t('距离', 'Distance'),
  climb: t('爬升', 'Climb'),
  time: t('时长', 'Time'),
};

const monthTitle = (ym: string) => {
  const [y, m] = ym.split('-').map(Number);
  return IS_CHINESE ? `${y} 年 ${m} 月` : `${MONTHS_EN[m - 1]} ${y}`;
};

// what the open activity shows beyond its numbers
interface IDetailProps {
  // the activity the 3D map can show, if any
  terrainActivityId: number | null;
  terrain: boolean;
  onToggleTerrain: () => void;
  // the open activity's recording: undefined while it loads, null if it
  // has none
  streams: Streams | null | undefined;
}

const Detail = ({
  activity,
  terrainActivityId,
  terrain,
  onToggleTerrain,
  streams,
}: { activity: Activity } & IDetailProps) => {
  const pace = paceOrSpeed(activity);
  // the flight along the route on the map, played from the chart
  const flight = useFlightControls();
  // the journey a ride or walk was a leg of, on the travel page, opened on
  // that leg (only loaded when the visitor has travel access). The links
  // are asked for as the site starts (main.tsx), so they are mostly in by
  // now and show from the first frame; else they come when they arrive.
  const [journeyLinks, setJourneyLinks] = useState(loadTravelLinks.now);
  useEffect(() => {
    if (journeyLinks || !hasTravelAccess()) return;
    let active = true;
    loadTravelLinks()
      .then((links) => {
        if (active) setJourneyLinks(links);
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, [journeyLinks]);
  const journeys = journeyLinks?.[activity.activity_id] ?? [];
  const { search } = useLocation();
  // from the first sample to the last, when it is a minute or more over the
  // moving time
  const time = streams?.time;
  const elapsed =
    time &&
    time.length > 1 &&
    time[time.length - 1] - time[0] >= seconds(activity) + 60
      ? time[time.length - 1] - time[0]
      : null;
  const stats = [
    activity.distance > 0 && {
      label: t('距离', 'Distance'),
      value: formatDistance(activity.distance),
      unit: DIST_UNIT,
    },
    {
      label: t('时长', 'Moving time'),
      value: formatClock(seconds(activity)),
      unit: '',
    },
    pace,
    SHOW_ELEVATION_GAIN &&
      !isIndoorActivity(activity) && {
        label: t('爬升', 'Climb'),
        value: formatElevation(activity.elevation_gain ?? 0),
        unit: ELEV_UNIT,
      },
    activity.average_heartrate && {
      label: t('平均心率', 'Avg heart rate'),
      value: activity.average_heartrate.toFixed(0),
      unit: 'bpm',
    },
    // stops included, once the recording has loaded; last, so the others
    // don't move when it comes
    elapsed !== null && {
      label: t('总用时', 'Elapsed time'),
      value: formatClock(elapsed),
      unit: '',
    },
  ].filter((s) => !!s);

  const place = placeLine(activity);

  return (
    <div className="pr-4 pb-4 pl-[4.25rem]">
      {place && (
        <p
          className={`${journeys.length ? 'mb-1' : 'mb-3'} text-xs text-muted`}
        >
          {place}
        </p>
      )}
      {journeys.map((j) => (
        <p key={j.id} className="mb-3 text-xs">
          <Link
            to={{ pathname: travelPath(j.id, j.leg), search }}
            onClick={openOnMap}
            className="text-brand hover:underline"
          >
            {t(`在旅程页查看「${j.zh}」`, `Open ${j.en} in Travel`)}
          </Link>
        </p>
      ))}
      <dl className="grid grid-cols-3 gap-x-3 gap-y-3">
        {stats.map(({ label, value, unit }) => (
          <div key={label} className="min-w-0">
            <dt className="truncate text-xs text-muted">{label}</dt>
            <dd className="mt-0.5 truncate text-lg font-semibold">
              {value}
              {unit && (
                <span className="ml-0.5 text-xs font-medium text-muted">
                  {unit}
                </span>
              )}
            </dd>
          </div>
        ))}
      </dl>
      {streams === undefined ? (
        // the chart's height, held while its data loads, so the row unfolds
        // to its full size at once, not again when the chart arrives
        <div
          className="skeleton mt-4 h-[120px] rounded-lg"
          aria-hidden="true"
        />
      ) : (
        streams && (
          <ActivityChart
            activity={activity}
            streams={streams}
            flight={terrainActivityId === activity.activity_id ? flight : null}
          />
        )
      )}
      <div className="mt-4 flex flex-wrap gap-2">
        {terrainActivityId === activity.activity_id && (
          // the label names what a click does, so no aria-pressed: "Flat
          // map, pressed" would read as the map being flat
          <button
            type="button"
            onClick={onToggleTerrain}
            className={`rounded-lg px-3 py-1.5 text-sm font-semibold transition-colors ${
              terrain
                ? 'bg-brand text-page hover:bg-brand-strong'
                : 'border border-line hover:border-brand hover:text-brand'
            }`}
          >
            {terrain ? t('回到平面', 'Flat map') : t('3D 地形', '3D terrain')}
          </button>
        )}
        <ShareImage activity={activity} stats={stats} place={place} />
      </div>
      <SameRoute activity={activity} />
    </div>
  );
};

// rows off screen skip layout, standing in at the height of a closed row
// (two lines of fixed line height and the padding: 60.5 px), so a scroll
// to a far row lands where it is. The open row is always laid out, so the
// scroll sees its real height.
const SKIP_OFF_SCREEN =
  '[contain-intrinsic-size:auto_60.5px] [content-visibility:auto]';

interface IRowProps {
  activity: Activity;
  selected: boolean;
  highlighted: boolean;
  withYear: boolean;
  onSelect: (_activityId: number) => void;
  themeKey: number;
  // given to the open row only, so turning 3D on or off doesn't re-render
  // the others
  detail?: IDetailProps;
  // the row just closed with no other opened: its numbers fold away, and
  // onFolded is called once they have
  fold: boolean;
  onFolded: () => void;
  // how the move that opened this row asked for it to be brought into
  // view, taken once (see Reveal in src/pages/mapView.ts)
  takeReveal: (_activityId: number) => Reveal | null;
}

// as long as the .fold animation in src/styles/index.css
const FOLD_MS = 200;

// Scroll the panel so an opened row and its numbers show whole, under the
// sticky headers (the row's scroll margin), moving as little as it can; a
// row taller than the panel goes to its top. The numbers are laid out at
// full height already, inside a grid row that is still unfolding; the
// room left under them also takes up a chart that arrives a pixel or two
// taller than the space held for it.
const scrollUnfoldedIntoView = (
  row: HTMLElement,
  panel: HTMLElement,
  behavior: ScrollBehavior
) => {
  const numbers = row.querySelector('.unfold > *');
  const height =
    (row.firstElementChild as HTMLElement).offsetHeight +
    (numbers?.scrollHeight ?? 0) +
    16;
  const { top } = row.getBoundingClientRect();
  const view = panel.getBoundingClientRect();
  const from =
    view.top + (parseFloat(getComputedStyle(row).scrollMarginTop) || 0);
  let shift = 0;
  if (top < from) shift = top - from;
  else if (top + height > view.bottom) {
    shift = Math.min(top + height - view.bottom, top - from);
  }
  if (shift) panel.scrollBy({ top: shift, behavior });
};

const Row = memo(function Row({
  activity,
  selected,
  highlighted,
  withYear,
  onSelect,
  detail,
  fold,
  onFolded,
  takeReveal,
}: IRowProps) {
  const ref = useRef<HTMLLIElement>(null);
  // where the row was on screen when it was tapped
  const tappedAt = useRef<number | null>(null);
  // the numbers last shown, kept while they fold away
  const [lastDetail, setLastDetail] = useState(detail);
  if (detail && detail !== lastDetail) setLastDetail(detail);
  const shown = detail ?? (fold ? lastDetail : undefined);
  // a timer, not animationend: an animation off screen may never run
  useEffect(() => {
    if (!fold) return;
    const timer = window.setTimeout(onFolded, FOLD_MS);
    return () => window.clearTimeout(timer);
  }, [fold, onFolded]);
  // A tapped row stays where it was, even when an open row above it
  // closes, and is brought into view if it is cut off at an edge: its own
  // line, not its numbers, which have only begun to unfold, so a row in
  // view stays still while they unfold below it rather than sliding up as
  // they do. Inside the side panel, an activity opened any other way (on
  // the map, the calendar, a link) is scrolled to with its numbers, as
  // they will be once unfolded. On a phone, where the page scrolls under
  // the pinned map, one opened from the map, the same-route list, the
  // summary page, a link or by Back / Forward is scrolled to, and one
  // opened from the calendar leaves the page where it is. One opened from
  // the summary page or a link goes there at once, on a phone and beside
  // the map alike. A row near the end of the list can't come all the way
  // up while its numbers unfold, as the page (or the panel) ends too soon:
  // it is scrolled again once they have.
  useLayoutEffect(() => {
    const top = tappedAt.current;
    tappedAt.current = null;
    const el = ref.current;
    if (!selected || !el) return;
    const reveal = takeReveal(activity.activity_id);
    const aside = el.closest('aside');
    const panel =
      aside && getComputedStyle(aside).overflowY === 'auto' ? aside : null;
    if (top !== null) {
      const shift = el.getBoundingClientRect().top - top;
      if (shift) {
        (panel ?? window).scrollBy({ top: shift, behavior: 'instant' });
      }
    }
    if (top !== null) {
      el.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
      return;
    }
    const bringUp = panel
      ? (behavior: ScrollBehavior) =>
          scrollUnfoldedIntoView(el, panel, behavior)
      : reveal
        ? (behavior: ScrollBehavior) =>
            el.scrollIntoView({ block: 'start', behavior })
        : null;
    if (!bringUp) return;
    bringUp(reveal ?? 'smooth');
    // the animations, not a timer: they start late when the page is busy,
    // as it is while the map loads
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
    // a row keeps its activity, and takeReveal never changes: this runs
    // when the row opens
  }, [selected, activity.activity_id, takeReveal]);

  const climb = (activity.elevation_gain ?? 0) * M_TO_ELEV;
  const secondary = [
    SHOW_ELEVATION_GAIN &&
      !isIndoorActivity(activity) &&
      climb >= 1 &&
      `↑ ${formatElevation(activity.elevation_gain ?? 0)} ${ELEV_UNIT}`,
    formatHours(seconds(activity)),
  ].filter(Boolean);

  return (
    <li
      ref={ref}
      className={`scroll-mt-[calc(var(--tabs-h,53px)+var(--month-h,0px))] border-l-2 transition-colors max-lg:scroll-mt-[calc(var(--map-h)+var(--month-h,0px))] ${
        selected
          ? 'border-brand bg-card'
          : highlighted
            ? `border-brand/60 bg-brand-soft ${SKIP_OFF_SCREEN}`
            : `border-transparent ${SKIP_OFF_SCREEN}`
      }`}
    >
      <button
        type="button"
        aria-expanded={selected}
        onClick={() => {
          tappedAt.current = ref.current?.getBoundingClientRect().top ?? null;
          onSelect(activity.activity_id);
        }}
        className="flex w-full items-center gap-3 py-2.5 pr-4 pl-[0.875rem] text-left transition-colors hover:bg-card-2/60"
      >
        <RouteThumb activity={activity} />
        <span className="min-w-0 flex-1">
          <span className="block truncate text-[0.9375rem] font-medium">
            {titleForActivity(activity)}
          </span>
          <span className="mt-0.5 flex items-center gap-1.5 text-xs text-muted">
            <span
              aria-hidden="true"
              className="h-1.5 w-1.5 shrink-0 rounded-full"
              style={{ backgroundColor: colorFromType(activity.type) }}
            />
            <span className="truncate">
              {labelForType(activity.type)} · {formatWhen(activity, withYear)}
            </span>
          </span>
        </span>
        <span className="tabular shrink-0 text-right">
          <span className="block text-[0.9375rem] font-semibold">
            {activity.distance > 0 ? (
              <>
                {formatDistance(activity.distance)}
                <span className="ml-0.5 text-xs font-medium text-muted">
                  {DIST_UNIT}
                </span>
              </>
            ) : (
              formatHours(seconds(activity))
            )}
          </span>
          {activity.distance > 0 && (
            <span className="mt-0.5 block text-xs text-muted">
              {secondary.join(' · ')}
            </span>
          )}
        </span>
      </button>
      {shown && (
        <div className={detail ? 'unfold' : 'fold'}>
          <div>
            <Detail activity={activity} {...shown} />
          </div>
        </div>
      )}
    </li>
  );
});

interface IActivityFeedProps extends IDetailProps {
  activities: Activity[];
  selectedActivityId: number | null;
  // a day picked on the calendar: its activities are marked
  selectedDay: string | null;
  // the activities are the ones through a spot clicked on the map
  throughSpot: boolean;
  onSelect: (_activityId: number) => void;
  themeKey: number;
  takeReveal: (_activityId: number) => Reveal | null;
}

/**
 * Every activity in the selection, newest first and grouped by month, or
 * ranked by distance, climb or time. Picking one shows it on the map and
 * opens its numbers in place.
 */
const ActivityFeed = ({
  activities: latestActivities,
  selectedActivityId,
  selectedDay,
  throughSpot,
  onSelect,
  themeKey,
  takeReveal,
  ...detailProps
}: IActivityFeedProps) => {
  // a new year or filter can bring hundreds of rows: the map and the
  // numbers above update first, and the list follows without holding up
  // the next click
  const activities = useDeferredValue(latestActivities);

  // one handler for every row, whatever the page passes, so a click
  // re-renders only the rows it opens or closes
  const onSelectRef = useRef(onSelect);
  onSelectRef.current = onSelect;
  const selectRow = useCallback(
    (activityId: number) => onSelectRef.current(activityId),
    []
  );

  // An activity closed with none opened in its place folds its numbers
  // away. When another opens instead they go at once, so the row tapped
  // stays where it was rather than drifting up as a row above it folds.
  const [previous, setPrevious] = useState(selectedActivityId);
  const [folding, setFolding] = useState<number | null>(null);
  if (previous !== selectedActivityId) {
    setPrevious(selectedActivityId);
    setFolding(selectedActivityId === null ? previous : null);
  }
  const folded = useCallback(() => setFolding(null), []);

  const [sort, setSort] = useState<Sort<SortKey>>({
    key: 'date',
    reversed: false,
  });

  // the sort buttons answer at once, the list re-orders just after
  const listSort = useDeferredValue(sort);

  // the list's own search, within the year and the filters picked: the
  // field answers at once, the list just after. The activity open stays,
  // with its numbers and the flight's buttons.
  const [query, setQuery] = useState('');
  const words = searchWords(useDeferredValue(query));
  const searching = words.length > 0;
  // the whole addresses, asked for when the field is first used
  const [addresses, setAddresses] = useState<Addresses>();
  const wantAddresses = useCallback(() => {
    void loadAddresses().then(setAddresses);
  }, []);
  useEffect(() => {
    if (searching) wantAddresses();
  }, [searching, wantAddresses]);
  const texts = useMemo(
    () =>
      searching
        ? new Map(
            activities.map((a) => [
              a.activity_id,
              activitySearchText(a, addresses),
            ])
          )
        : null,
    [activities, searching, addresses]
  );
  const wordsKey = words.join(' ');
  const found = useMemo(
    () =>
      texts
        ? activities.filter(
            (a) =>
              a.activity_id === selectedActivityId ||
              matchesWords(texts.get(a.activity_id) ?? '', words)
          )
        : activities,
    // the words, by their key
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [activities, texts, wordsKey, selectedActivityId]
  );

  // sort a copy: `activities` is shared with the map and the rest of the page
  const groups = useMemo(() => {
    const f = SORTS[listSort.key];
    const sorted = found.toSorted(listSort.reversed ? (a, b) => f(b, a) : f);
    if (listSort.key !== 'date') return [{ key: '', activities: sorted }];
    const byMonth: { key: string; activities: Activity[] }[] = [];
    sorted.forEach((activity) => {
      const key = activity.start_date_local.slice(0, 7);
      const last = byMonth[byMonth.length - 1];
      if (last?.key === key) last.activities.push(activity);
      else byMonth.push({ key, activities: [activity] });
    });
    return byMonth;
  }, [found, listSort]);

  return (
    // the page scrolls here to show the activities through a spot, just
    // under the pinned map or the year tabs
    <section
      id="activity-feed"
      className="scroll-mt-[var(--tabs-h,53px)] pb-16 max-lg:scroll-mt-[var(--map-h)]"
    >
      <div className="flex items-center justify-between gap-3 px-5 pt-2 pb-2">
        <h2 className="eyebrow">
          {throughSpot
            ? t(
                `经过此处 · ${activities.length}`,
                `Through here · ${activities.length}`
              )
            : searching
              ? t(
                  `活动 · ${found.length} / ${activities.length}`,
                  `Activities · ${found.length} of ${activities.length}`
                )
              : t(
                  `活动 · ${activities.length}`,
                  `Activities · ${activities.length}`
                )}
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
        onFocus={wantAddresses}
        placeholder={t('名称、地点、日期、自行车', 'Name, place, date, bike')}
      />
      {searching && found.length === 0 && (
        <p className="px-5 py-3 text-sm text-muted">
          {t('没有找到', 'Nothing found')}
        </p>
      )}
      {groups.map(({ key, activities: group }) => (
        // the height of the month header that sticks above its rows (1rem
        // of text, 0.75rem of padding and two borders): a row scrolled into
        // view stops just under it
        <section
          key={key || 'all'}
          className={key ? '[--month-h:calc(1.75rem+2px)]' : undefined}
        >
          {key && (
            <h3 className="panel-bar sticky top-[var(--map-h)] z-[5] flex items-baseline justify-between border-y border-line px-5 py-1.5 text-xs lg:top-[var(--tabs-h,53px)]">
              <span className="font-semibold">{monthTitle(key)}</span>
              <span className="tabular text-muted">
                {t(`${group.length} 次`, `${group.length}×`)} ·{' '}
                {formatDistance(group.reduce((s, r) => s + r.distance, 0))}{' '}
                {DIST_UNIT}
              </span>
            </h3>
          )}
          <ul>
            {group.map((activity) => (
              <Row
                key={activity.activity_id}
                activity={activity}
                selected={activity.activity_id === selectedActivityId}
                highlighted={
                  selectedDay !== null &&
                  activity.start_date_local.startsWith(selectedDay)
                }
                withYear={listSort.key !== 'date'}
                onSelect={selectRow}
                themeKey={themeKey}
                detail={
                  activity.activity_id === selectedActivityId
                    ? detailProps
                    : undefined
                }
                fold={activity.activity_id === folding}
                onFolded={folded}
                takeReveal={takeReveal}
              />
            ))}
          </ul>
        </section>
      ))}
    </section>
  );
};

export default memo(ActivityFeed);
