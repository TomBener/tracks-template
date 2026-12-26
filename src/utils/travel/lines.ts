import polyline from '@mapbox/polyline';
import { arc, turns, underPole, type LatLon } from './geo';
import type { Dataset } from './types';

// How far a leg's arc bows out, as a share of its length: less for a long
// flight, which keeps closer to its great circle, and further out for each
// trip before it between the same two places, in the same direction.
const BULGE = 0.12;
const BULGE_LONG = 0.07;
const BULGE_STEP = 0.022;
const BULGE_MAX = 0.26;
const bulgeOf = (km: number, before: number) => {
  const long = Math.min(1, Math.max(0, (km - 2000) / 6000));
  return Math.min(
    BULGE_MAX,
    BULGE - (BULGE - BULGE_LONG) * long + BULGE_STEP * before
  );
};

/**
 * For each leg drawn from place to place, the ride or walk next to it in
 * its journey whose route its line meets: `from` where that route ends,
 * `to` where it starts. None for an end drawn to its place's coordinates,
 * and none for a ride or walk drawn along its own route.
 */
export function routesMet(data: Dataset): { from?: number; to?: number }[] {
  const met = data.legs.map((): { from?: number; to?: number } => ({}));
  for (const { legs } of data.journeys)
    legs.forEach((i, k) => {
      const leg = data.legs[i];
      if (leg.track) return;
      const [before, after] = [legs[k - 1], legs[k + 1]];
      if (
        before !== undefined &&
        data.legs[before].track &&
        data.legs[before].to === leg.from
      )
        met[i].from = before;
      if (
        after !== undefined &&
        data.legs[after].track &&
        data.legs[after].from === leg.to
      )
        met[i].to = after;
    });
  return met;
}

/**
 * Each leg's line, from where it leaves. A ride or walk with its activity
 * goes along that activity's route, and the legs before and after it in
 * its journey meet that route where it starts and ends, which may be a few
 * hundred metres from its place (a walk round a loop may end 300 m from
 * where it began). Any other leg is an arc that bows to
 * the left of the way travelled (arc), every leg alike, as none follows
 * the actual route. There and back curve to either side, and the trips
 * taken more than once fan out, so none hides another. Past the 180° meridian the
 * longitudes go on (190°, not -170°), so a line over it stays in one
 * piece. The map draws each step of a line straight on the flat map: a
 * point every 20 km or so.
 */
export function legLines(data: Dataset): LatLon[][] {
  const at = (id: string): LatLon => [data.places[id].lat, data.places[id].lon];
  const routes = data.legs.map((leg) =>
    leg.track ? (polyline.decode(leg.track) as LatLon[]) : undefined
  );
  const met = routesMet(data);
  const starts = data.legs.map((leg, i) => {
    const into = met[i].from === undefined ? undefined : routes[met[i].from];
    return into ? into[into.length - 1] : at(leg.from);
  });
  const ends = data.legs.map((leg, i) => {
    const onto = met[i].to === undefined ? undefined : routes[met[i].to];
    return onto ? onto[0] : at(leg.to);
  });
  const trips = new Map<string, number>();
  return data.legs.map((leg, i) => {
    const route = routes[i];
    if (route) return route;
    const key = `${leg.from}\n${leg.to}`;
    const before = trips.get(key) ?? 0;
    trips.set(key, before + 1);
    return underPole(
      arc(
        starts[i],
        ends[i],
        bulgeOf(leg.km, before),
        Math.max(32, Math.ceil(leg.km / 20))
      )
    );
  });
}

/**
 * The dots for the legs shown, of two kinds, so that every line has one on
 * each end. A ride or walk drawn along its route has its own on the
 * route's first and last points (`ends`): where it really began and
 * stopped. The other legs, drawn from place to place, share their places'
 * (`spots`), at the place's coordinates; or, where the line meets the
 * route of a ride or walk, on that route's end: marked by the ride's or
 * walk's own dot when that is shown too, by a spot of the place there when
 * it is not (only one mode's legs are shown). So a place that every line
 * meets on a route has no spot at its coordinates: it would sit beside
 * the routes (a walk round a village ends 400 m from where it began) and
 * be read as where they start.
 */
export function legDots(
  data: Dataset,
  lines: LatLon[][],
  shown: Iterable<number>
): {
  ends: { leg: number; place: string; at: LatLon }[];
  spots: { place: string; at: LatLon }[];
} {
  const met = routesMet(data);
  const on = new Set(shown);
  const ends: { leg: number; place: string; at: LatLon }[] = [];
  const spots = new Map<string, { place: string; at: LatLon }>();
  for (const i of on) {
    const leg = data.legs[i];
    if (leg.track) {
      const route = lines[i];
      ends.push(
        { leg: i, place: leg.from, at: route[0] },
        { leg: i, place: leg.to, at: route[route.length - 1] }
      );
      continue;
    }
    const sides: [string, number | undefined, 'end' | 'start'][] = [
      [leg.from, met[i].from, 'end'],
      [leg.to, met[i].to, 'start'],
    ];
    for (const [place, route, side] of sides) {
      if (route === undefined) {
        const { lat, lon } = data.places[place];
        spots.set(place, { place, at: [lat, lon] });
      } else if (!on.has(route)) {
        const at =
          side === 'start'
            ? lines[route][0]
            : lines[route][lines[route].length - 1];
        spots.set(`${place}\n${at[0]},${at[1]}`, { place, at });
      }
    }
  }
  return { ends, spots: [...spots.values()] };
}

export const THUMB_SIZE = 100;
const PAD = 12;

/**
 * A journey's legs drawn small, as the map page's rows draw a route: in a
 * THUMB_SIZE box, equirectangular with the longitudes shrunk by the
 * latitude, one path per leg. Each leg goes on from where the one before
 * ended, a turn of the globe added where it crosses the 180° meridian.
 */
export function thumbPaths(lines: LatLon[][]): string[] {
  const legs: LatLon[][] = [];
  let lastLon: number | null = null;
  for (const line of lines) {
    const shift: number = lastLon === null ? 0 : turns(line[0][1], lastLon);
    legs.push(line.map(([lat, lon]) => [lat, lon + shift]));
    lastLon = line[line.length - 1][1] + shift;
  }
  const all = legs.flat();
  if (all.length < 2) return legs.map(() => '');
  const k = Math.cos((all[0][0] * Math.PI) / 180);
  const xs = all.map(([, lon]) => lon * k);
  const ys = all.map(([lat]) => -lat);
  const minX = Math.min(...xs);
  const minY = Math.min(...ys);
  const w = Math.max(...xs) - minX;
  const h = Math.max(...ys) - minY;
  const span = Math.max(w, h);
  // a journey to one place and back: a dot's worth of line, centred
  const scale = span > 0 ? (THUMB_SIZE - 2 * PAD) / span : 0;
  const dx = (THUMB_SIZE - w * scale) / 2;
  const dy = (THUMB_SIZE - h * scale) / 2;
  const xy = ([lat, lon]: LatLon) =>
    `${(dx + (lon * k - minX) * scale).toFixed(1)},${(
      dy +
      (-lat - minY) * scale
    ).toFixed(1)}`;
  return legs.map((leg) => {
    // a flight's many points: every few is enough this small
    const step = Math.max(1, Math.floor(leg.length / 24));
    const kept = leg.filter((_, i) => i % step === 0 || i === leg.length - 1);
    return kept.map((p, i) => `${i ? 'L' : 'M'}${xy(p)}`).join('');
  });
}
