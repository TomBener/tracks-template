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
  const starts = data.legs.map((leg) => at(leg.from));
  const ends = data.legs.map((leg) => at(leg.to));
  for (const { legs } of data.journeys)
    legs.forEach((i, k) => {
      const [before, after] = [legs[k - 1], legs[k + 1]];
      const into = before === undefined ? undefined : routes[before];
      const onto = after === undefined ? undefined : routes[after];
      if (into && data.legs[before].to === data.legs[i].from)
        starts[i] = into[into.length - 1];
      if (onto && data.legs[after].from === data.legs[i].to) ends[i] = onto[0];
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
