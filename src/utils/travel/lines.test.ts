import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { buildDataset } from './dataset';
import { legLines, thumbPaths } from './lines';

describe('the legs in src/static/travel', () => {
  const read = (name: string) =>
    readFileSync(
      new URL(`../../static/travel/${name}.csv`, import.meta.url),
      'utf8'
    );
  const { data } = buildDataset({
    legs: read('legs'),
    places: read('places'),
  });
  const lines = legLines(data);

  it('run from where each leaves to where it arrives', () => {
    for (const [i, leg] of data.legs.entries()) {
      const line = lines[i];
      const [from, to] = [data.places[leg.from], data.places[leg.to]];
      expect(line[0]).toEqual([from.lat, from.lon]);
      expect(line.at(-1)![0]).toBeCloseTo(to.lat, 9);
      // the same longitude, or a whole turn of the globe off it
      expect(((line.at(-1)![1] - to.lon) % 360) + 0).toBeCloseTo(0, 9);
    }
  });

  // the map fills a wedge where a line goes past 85.05°: a new flight
  // bowing over the pole would need underPole's easing to reach it
  it('stay below the edge of the flat map', () => {
    for (const line of lines)
      for (const [lat] of line) expect(Math.abs(lat)).toBeLessThanOrEqual(84.9);
  });

  it('draw each journey small, one path per leg', () => {
    for (const j of data.journeys) {
      const paths = thumbPaths(j.legs.map((i) => lines[i]));
      expect(paths).toHaveLength(j.legs.length);
      for (const d of paths)
        expect(d).toMatch(/^M[\d.]+,[\d.]+(L[\d.]+,[\d.]+)+$/);
    }
  });
});

describe('the legs in src/static/travel, with the rides and walks', () => {
  const read = (name: string) =>
    readFileSync(new URL(`../../static/${name}`, import.meta.url), 'utf8');
  const { data } = buildDataset({
    legs: read('travel/legs.csv'),
    places: read('travel/places.csv'),
    activities: read('activities.json'),
  });
  const lines = legLines(data);

  // a leg before or after a ride or walk meets its route where the route
  // starts or ends, a little off its place (a bus back from a walk leaves
  // where the walk ended); two routes in a row stay as recorded
  it('meet the routes of the rides and walks next to them', () => {
    for (const j of data.journeys)
      for (let k = 1; k < j.legs.length; k++) {
        const [a, b] = [j.legs[k - 1], j.legs[k]];
        if (!data.legs[a].track === !data.legs[b].track) continue;
        const [end, start] = [lines[a].at(-1)!, lines[b][0]];
        const where = `${j.id} ${data.legs[b].date} ${data.legs[b].from}`;
        expect(start[0], where).toBeCloseTo(end[0], 9);
        expect(start[1], where).toBeCloseTo(end[1], 9);
      }
  });
});
