import { cityName } from '@/utils/cityName';
import { t } from '@/utils/const';
import { rememberedYear, yearHere } from '@/utils/rememberYear';
import { formatDistance } from '@/utils/stats';
import {
  Activity,
  DIST_UNIT,
  activityIdFromAddress,
  labelForType,
} from '@/utils/utils';

// what the map and the panel show: one year or all of them ('Total'),
// optionally narrowed to one sport and / or one city
export interface Filter {
  year: string;
  type: string | null;
  city: string | null;
}

/**
 * What the map page shows of its filter's activities, besides the filter
 * itself:
 *
 * - all: every route of the filter, drawn onto the map a slice at a time
 * - day: a day picked on the calendar. The map shows its activities and the
 *   list marks their rows. activityId is the one open: the day's only activity,
 *   or one of the day's that Back / Forward opened.
 * - spot: the routes through a spot clicked on the map, alone on the map and
 *   in the list. activityId is one opened from them; closing it goes back to the
 *   spot.
 * - activity: one activity, open in the list and alone on the map
 *
 * An open activity is also in the address (/activities/<id>), so a link, Back
 * and Forward open it too. It may be outside the filter: the page then
 * switches to its year ('yearOfOpen') and shows it there.
 *
 * nextView only works out the next view. The page does the rest (the
 * address, the routes drawn, the map's camera) in the handler that asked for
 * the move.
 */
export type MapView =
  | { kind: 'all' }
  | { kind: 'day'; day: string; activityId: number | null }
  | { kind: 'spot'; ids: number[]; activityId: number | null }
  | { kind: 'activity'; activityId: number };

/**
 * How the list brings the row of an activity opened by a move into view, on
 * a phone (where the page scrolls under the pinned map) and beside the map:
 * 'smooth' for one opened on the map or by Back / Forward, which may be
 * months away; 'instant' for one in the address as the page opens (a link,
 * a record or a long route on the summary page), with no long slide through the
 * rows before it. A row tapped in the list stays where it was tapped.
 */
export type Reveal = 'smooth' | 'instant';

export type MapAction =
  // a row tapped in the list; a second tap on the open one closes it
  | { type: 'tapRow'; activityId: number }
  // a route clicked on the map (or one route done several times there)
  | { type: 'openRoute'; activityId: number; reveal?: Reveal }
  // a day on the calendar, with its activities; a second pick closes it
  | { type: 'pickDay'; day: string; activityIds: number[] }
  // several routes under a click on the map
  | { type: 'pickSpot'; activityIds: number[] }
  // the address as the page opens, or after Back / Forward: its activity,
  // and the day it was on, or none
  | {
      type: 'address';
      activityId: number | null;
      day: string | null;
      reveal?: Reveal;
    }
  // the map's close button
  | { type: 'close' }
  // a new filter applied: a year, a sport or a city
  | { type: 'newFilter' }
  // the filter switched to the open activity's year
  | { type: 'yearOfOpen' };

export const ALL: MapView = { kind: 'all' };

/** The activity open in the list and alone on the map, if any. */
export const openActivityId = (view: MapView): number | null =>
  view.kind === 'all' ? null : view.activityId;

// one activity opened: among the routes through a spot it keeps the spot,
// for closing it to go back to
const open = (view: MapView, activityId: number): MapView =>
  view.kind === 'spot' && view.ids.includes(activityId)
    ? { ...view, activityId }
    : { kind: 'activity', activityId };

// back to the spot from one of its activities, otherwise to all
const close = (view: MapView): MapView =>
  view.kind === 'spot' && view.activityId !== null
    ? { ...view, activityId: null }
    : ALL;

/** The view after an action. A move that changes nothing returns `view`. */
export const nextView = (view: MapView, action: MapAction): MapView => {
  switch (action.type) {
    case 'tapRow':
      return openActivityId(view) === action.activityId
        ? close(view)
        : open(view, action.activityId);
    case 'openRoute':
      return openActivityId(view) === action.activityId
        ? view
        : open(view, action.activityId);
    case 'pickDay':
      if (view.kind === 'day' && view.day === action.day) return close(view);
      if (!action.activityIds.length) return view;
      return {
        kind: 'day',
        day: action.day,
        activityId:
          action.activityIds.length === 1 ? action.activityIds[0] : null,
      };
    case 'pickSpot':
      return { kind: 'spot', ids: action.activityIds, activityId: null };
    case 'address':
      // Back from an activity opened among a spot's routes goes back to them
      if (action.activityId === null) {
        if (view.kind === 'spot') {
          return view.activityId === null
            ? view
            : { ...view, activityId: null };
        }
        return ALL;
      }
      if (action.activityId === openActivityId(view)) return view;
      if (view.kind === 'day' && view.day === action.day) {
        return { ...view, activityId: action.activityId };
      }
      return open(view, action.activityId);
    case 'close':
      return close(view);
    case 'newFilter':
      return ALL;
    case 'yearOfOpen': {
      // a day or a spot belongs to the year left behind
      const activityId = openActivityId(view);
      return activityId === null ? ALL : { kind: 'activity', activityId };
    }
  }
};

/** A move's request to bring its activity's row into view, not yet taken. */
export interface RevealRequest {
  activityId: number;
  reveal: Reveal;
}

/**
 * The request after a move: the move's own, if it asked; kept across a move
 * that keeps the same activity open (to its year, while the year's routes
 * load); dropped by any other move, so it can't scroll to a row opened
 * later.
 */
export const nextReveal = (
  request: RevealRequest | null,
  next: MapView,
  action: MapAction
): RevealRequest | null => {
  const activityId = openActivityId(next);
  if (activityId === null) return null;
  const asked = 'reveal' in action ? action.reveal : undefined;
  if (asked) return { activityId, reveal: asked };
  return request?.activityId === activityId ? request : null;
};

// map caption for a filter
export const captionFor = ({ year, type, city }: Filter): string => {
  const parts = [
    year === 'Total' ? null : year,
    city && cityName(city),
    type ? labelForType(type, 2) : null,
  ].filter(Boolean);
  if (!parts.length) return t('全部轨迹', 'All routes');
  return t(`${parts.join(' · ')} 轨迹`, `${parts.join(' · ')} routes`);
};

// map caption for one activity
const captionForActivity = (activity: Activity) => {
  const name = activity.name || t('活动', 'Activity');
  const day = activity.start_date_local.slice(0, 10);
  return activity.distance > 0
    ? `${name} ${day} ${formatDistance(activity.distance)} ${DIST_UNIT}`
    : `${name} ${day}`;
};

const dayCaption = (day: string) => t(`${day} 轨迹`, `Routes on ${day}`);

const spotCaption = (count: number) =>
  t(`经过此处的 ${count} 条轨迹`, `${count} routes through here`);

/** The map's caption when a year's routes didn't load. */
export const loadFailedCaption = (year: string) =>
  year === 'Total'
    ? t('轨迹没有加载出来，请再点一次', 'Routes didn’t load, please try again')
    : t(
        `${year} 年的轨迹没有加载出来，请再点一次`,
        `${year} routes didn't load, please try again`
      );

/** The map's caption: the open activity, the day, the spot or the filter. */
export const captionForView = (
  view: MapView,
  filter: Filter,
  activityById: (_activityId: number) => Activity | undefined
): string => {
  const activityId = openActivityId(view);
  const activity = activityId === null ? undefined : activityById(activityId);
  if (activity) return captionForActivity(activity);
  if (view.kind === 'day') return dayCaption(view.day);
  if (view.kind === 'spot') return spotCaption(view.ids.length);
  return captionFor(filter);
};

/**
 * The year the map page opens on, when not its newest: the year in the
 * address (/2019, /all), or the year of the activity it opens
 * (/activities/<id>), or else the year picked on 统计 or 旅程. main.tsx waits
 * for its routes before the page is drawn, so the page shows that year from
 * the start, its numbers and its map together.
 */
export const openingYear = (
  years: readonly string[],
  activities: readonly Activity[]
): string | null => {
  const asked = yearHere('', years);
  if (asked !== null) return asked;
  const activityId = activityIdFromAddress(
    window.location.pathname,
    window.location.hash
  );
  if (activityId === null) return rememberedYear(years);
  const activity = activities.find((a) => a.activity_id === activityId);
  return activity ? activity.start_date_local.slice(0, 4) : null;
};
