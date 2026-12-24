import { litOf, type Lit } from '../boundaries.ts';
import type { Dataset } from './types.ts';

// Where the travel page lights the globe: every country a journey reached
// (by its code, as the world outlines have it in iso_a2) and, in China, the
// provinces and cities of the places on the routes, by their ids in the
// boundary tiles (each place's `region`, from src/static/boundaries/), and
// in the US the states of those places (each one's `state`).

/** The countries' codes, the US's states, and China's provinces, cities
 * and pieces of 兵团 land to light. */
export function litRegions(
  data: Dataset
): Lit & { countries: string[]; states: string[] } {
  const visited = new Set(data.journeys.flatMap((j) => j.route));
  const places = [...visited].map((id) => data.places[id]);
  return {
    countries: [...new Set(places.map((p) => p.country))],
    states: [
      ...new Set(places.flatMap((p) => (p.state ? [p.state] : []))),
    ].sort(),
    ...litOf(places.map((p) => p.region)),
  };
}
