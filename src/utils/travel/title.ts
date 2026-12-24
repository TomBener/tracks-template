import type { Dataset, Journey, Place } from './types.ts';

// A journey's title, apart from the page's language setting: the build
// writes it in both languages for the activity page's links to journeys.

/** a place's name without the note in brackets: what titles use */
export const shortName = (place: Place) => place.name.replace(/（.*）$/, '');

/**
 * A journey's title, 起点 → 目的地: in Chinese as written; in English its
 * two places by their English names. The title names places on its route,
 * or the city one lies in (杭州 → 成都, a stay at 都江堰), which has a place of
 * its own. A journey that ends where it began, or at another place of its
 * name (a stay in Quincy and the city are both 波士顿), is there and back: ⇄.
 */
export function titleIn(
  data: Pick<Dataset, 'places'>,
  journey: Pick<Journey, 'title' | 'route'>,
  chinese: boolean
): string {
  const ends = journey.title.split(' → ');
  const named = (end: string) => (p: string) =>
    shortName(data.places[p]) === end;
  const names = chinese
    ? ends
    : ends.map((end) => {
        const id =
          journey.route.find(named(end)) ??
          Object.keys(data.places).find(named(end));
        return id ? data.places[id].nameEn || data.places[id].name : end;
      });
  const [first, last] = [journey.route[0], journey.route.at(-1)!].map((id) =>
    shortName(data.places[id])
  );
  const back = journey.route.length > 2 && first === last;
  return names.join(back ? ' ⇄ ' : ' → ');
}
