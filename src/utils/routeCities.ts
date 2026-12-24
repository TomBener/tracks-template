import polyline from '@mapbox/polyline';
import type { locator } from './boundaries.ts';
import { distanceKm } from './travel/geo.ts';

// In China the 足迹 panel counts an activity in every prefecture-level city
// its route passes through, as the map lights them, with the part of its
// distance inside each: a route from 杭州 to 嘉兴 is cut where it crosses
// from one to the other. Picking a city shows those activities whole on the
// map, and counts the distance inside the city. Abroad there are no city
// boundaries, so an activity counts where it starts (src/utils/startCity.ts).

type Locate = ReturnType<typeof locator>;

/**
 * The cities in China a route passes through and the metres of the
 * activity's distance in each, by the length of the route in each, scaled
 * to the distance. A stretch out of every city (on the water, out of
 * China) goes to the city before it. Undefined for a route that stays in
 * one city, or never enters one.
 */
export function cityDistances(
  encoded: string,
  distance: number,
  locate: Locate
): Record<string, number> | undefined {
  let points: [number, number][];
  try {
    points = polyline.decode(encoded);
  } catch {
    return undefined;
  }
  const cities = points.map(([lat, lng]) => locate([lng, lat])?.cityName);
  // a stretch before the route enters a city goes to the first it enters
  let current = cities.find(Boolean);
  if (!current) return undefined;
  const length: Record<string, number> = {};
  let total = 0;
  for (let i = 1; i < points.length; i++) {
    current = cities[i - 1] ?? current;
    const km = distanceKm(points[i - 1], points[i]);
    length[current] = (length[current] ?? 0) + km;
    total += km;
  }
  const names = Object.keys(length);
  if (names.length < 2 || total === 0) return undefined;
  return Object.fromEntries(
    names.map((name) => [name, Math.round((length[name] / total) * distance)])
  );
}
