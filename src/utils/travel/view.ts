import { type Camera, type Insets, fitCamera } from './camera';
import type { Dataset } from './types';

/**
 * The places the map opens on: every place on any journey in the country
 * where the newest journey ended (the first in the list). At home that is
 * the whole country, with the lines all over it, rather than one corner of
 * it or the whole world; on a stay abroad, the country of the stay.
 */
export function openingPlaces(data: Dataset): string[] {
  const end = data.journeys[0]?.route.at(-1);
  if (!end) return [];
  const country = data.places[end].country;
  const ids = new Set([end]);
  for (const j of data.journeys)
    for (const id of j.route)
      if (data.places[id].country === country) ids.add(id);
  return [...ids];
}

// no closer than this on the places the map opens on
const OPENING_ZOOM = 7;

/**
 * The camera the travel map opens on, in a map this big with these insets:
 * on the places above, or every place if there are none.
 */
export function openingCamera(
  data: Dataset,
  width: number,
  height: number,
  insets: Insets
): Camera {
  const ids = openingPlaces(data);
  const points = (ids.length ? ids : Object.keys(data.places)).map(
    (id): [number, number] => [data.places[id].lat, data.places[id].lon]
  );
  // no journeys yet: the whole globe, China in the middle
  if (!points.length) return fitCamera([[35, 105]], 2, width, height, insets);
  return fitCamera(points, OPENING_ZOOM, width, height, insets);
}
