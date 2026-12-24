import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import world from '@surbowl/world-geo-json-zh/world.zh.json';
import countries from '@/static/boundaries/countries.json';
import {
  locator,
  stateLocator,
  type States,
  type Units,
} from '@/utils/boundaries';
import { buildDataset } from './dataset';
import { litRegions } from './regions';

describe('the places in src/static/travel', () => {
  const read = (name: string) =>
    readFileSync(
      new URL(`../../static/travel/${name}.csv`, import.meta.url),
      'utf8'
    );
  const units = JSON.parse(
    readFileSync(
      new URL('../../static/boundaries/units.json', import.meta.url),
      'utf8'
    )
  ) as Units;
  const states = JSON.parse(
    readFileSync(
      new URL('../../static/boundaries/states.json', import.meta.url),
      'utf8'
    )
  ) as States;
  const { data } = buildDataset({
    legs: read('legs'),
    places: read('places'),
    units: JSON.stringify(units),
    states: JSON.stringify(states),
  });

  // a new place on the coast or an island can fall outside the outlines
  // (src/static/boundaries/units.json), and its province would stay dark
  it('each lie in one of China’s provinces, or just off one', () => {
    const inside = locator(units);
    const near = locator(units, { near: true });
    // the provinces whose cities' shapes take the point in, one by one
    const shapes = units.shapes.map(([city, , , polygons]) => ({
      province: units.cities[city][1],
      locate: locator({ ...units, shapes: [[city, null, null, polygons]] }),
    }));
    for (const p of Object.values(data.places)) {
      if (p.country !== 'CN') continue;
      const at: [number, number] = [p.lon, p.lat];
      const provinces = new Set(
        shapes.filter((s) => s.locate(at)).map((s) => s.province)
      );
      expect(provinces.size, p.id).toBeLessThan(2);
      if (provinces.size)
        expect(inside(at)?.province, p.id).toBe([...provinces][0]);
      expect(near(at), p.id).toBeDefined();
    }
  });

  // the same in the US with its states (src/static/boundaries/states.json)
  it('each lie, in the US, in one of its states, or just off one', () => {
    const near = stateLocator(states, { near: true });
    for (const p of Object.values(data.places)) {
      if (p.country !== 'US') continue;
      expect(near([p.lon, p.lat]), p.id).toBeDefined();
      expect(p.state, p.id).toBeDefined();
    }
  });

  it("each have a country the world's outlines know", () => {
    const codes = new Set(world.features.map((f) => f.properties.iso_a2));
    for (const p of Object.values(data.places))
      expect(codes.has(p.country), `${p.id} ${p.country}`).toBe(true);
  });

  // the boundary tiles light the countries the journeys reached, out of
  // China (scripts/boundaries/countries.mjs): a new one needs them built
  // again
  it('each have, out of China, their country in the boundary tiles', () => {
    const reached = new Set(data.journeys.flatMap((j) => j.route));
    for (const id of reached) {
      const { country } = data.places[id];
      if (country === 'CN') continue;
      expect(
        country in countries,
        `${id} ${country}: run the boundaries workflow`
      ).toBe(true);
    }
  });

  it('light every country reached', () => {
    const lit = litRegions(data);
    const reached = new Set(
      data.journeys.flatMap((j) => j.route).map((id) => data.places[id].country)
    );
    expect(lit.countries.sort()).toEqual([...reached].sort());
  });
});
