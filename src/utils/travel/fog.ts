import { FOG_UNTIL } from '../fogOfWorld.ts';
import type { Dataset } from './types.ts';

/**
 * The legs drawn over the Fog of World footprint, by their index in
 * data.legs: those up to its last journey (FOG_UNTIL), between places in
 * the provinces it covers. The rest it can't meet: abroad, or in provinces
 * the app kept nothing of.
 */
export const legsOverFog = (data: Dataset, provinces: string[]): number[] => {
  const covered = new Set(provinces);
  const inside = (place: string) =>
    covered.has(data.places[place]?.province ?? '');
  return data.legs.flatMap((leg, i) =>
    leg.date <= FOG_UNTIL && inside(leg.from) && inside(leg.to) ? [i] : []
  );
};
