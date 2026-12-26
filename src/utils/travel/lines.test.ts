import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { buildDataset } from './dataset';
import { legDots, legLines, thumbPaths } from './lines';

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
        // a flight over the 180° meridian ends a turn of the globe on
        expect(((start[1] - end[1]) % 360) + 0, where).toBeCloseTo(0, 9);
      }
  });

  // the map's dots: a ring on each end of a ride's or walk's route, a spot
  // on a place where the other lines end. Whatever is shown (every leg, or
  // one mode's, picked in the legend), no line is left with a bare end.
  it('give every line shown a dot on each end', () => {
    const all = data.legs.map((_, i) => i);
    const views = [
      all,
      ...[...new Set(data.legs.map((leg) => leg.mode))].map((mode) =>
        all.filter((i) => data.legs[i].mode === mode)
      ),
    ];
    for (const view of views) {
      const { ends, spots } = legDots(data, lines, view);
      const dots = [...ends, ...spots].map((d) => d.at);
      const marked = ([lat, lon]: number[]) =>
        dots.some(
          (d) =>
            Math.abs(d[0] - lat) < 1e-9 &&
            Math.abs(((d[1] - lon) % 360) + 0) < 1e-9
        );
      for (const i of view) {
        const where = `${data.legs[i].journey} ${data.legs[i].date} ${data.legs[i].from}`;
        expect(marked(lines[i][0]), where).toBe(true);
        expect(marked(lines[i].at(-1)!), where).toBe(true);
      }
    }
  });

  it('leave out the spot of a place that only routes and their ends meet', () => {
    const { ends, spots } = legDots(
      data,
      lines,
      data.legs.map((_, i) => i)
    );
    const spotted = new Set(spots.map((s) => s.place));
    // a place a line drawn from place to place leaves or reaches with no
    // ride's or walk's route there to meet has a spot; a place each such
    // line meets on a route has none
    const bare = new Set<string>();
    for (const j of data.journeys)
      j.legs.forEach((i, k) => {
        const leg = data.legs[i];
        if (leg.track) return;
        const [before, after] = [j.legs[k - 1], j.legs[k + 1]];
        const into = before === undefined ? undefined : data.legs[before];
        const onto = after === undefined ? undefined : data.legs[after];
        if (!into?.track || into.to !== leg.from) bare.add(leg.from);
        if (!onto?.track || onto.from !== leg.to) bare.add(leg.to);
      });
    expect(spotted).toEqual(bare);
    // one spot a place, at its coordinates
    expect(spots).toHaveLength(spotted.size);
    for (const { place, at } of spots)
      expect(at, place).toEqual([
        data.places[place].lat,
        data.places[place].lon,
      ]);
    expect(ends).toHaveLength(2 * data.legs.filter((leg) => leg.track).length);
  });

  // only the trains shown: where one meets the route of a ride or walk,
  // which is not, the place's spot marks that route's end
  it('spot a place on the end of a route that is not shown', () => {
    const trains = data.legs.flatMap((leg, i) =>
      leg.mode === '火车' ? [i] : []
    );
    const { ends, spots } = legDots(data, lines, trains);
    expect(ends).toHaveLength(
      2 * trains.filter((i) => data.legs[i].track).length
    );
    const spot = (place: string, at: number[]) =>
      spots.some(
        (s) => s.place === place && s.at[0] === at[0] && s.at[1] === at[1]
      );
    const hidden = (i: number | undefined): i is number =>
      i !== undefined && !!data.legs[i].track && data.legs[i].mode !== '火车';
    for (const j of data.journeys)
      j.legs.forEach((i, k) => {
        const leg = data.legs[i];
        if (leg.mode !== '火车' || leg.track) return;
        const [before, after] = [j.legs[k - 1], j.legs[k + 1]];
        const where = `${j.id} ${leg.date} ${leg.from}`;
        if (hidden(before) && data.legs[before].to === leg.from)
          expect(spot(leg.from, lines[before].at(-1)!), where).toBe(true);
        if (hidden(after) && data.legs[after].from === leg.to)
          expect(spot(leg.to, lines[after][0]), where).toBe(true);
      });
  });
});
