import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { buildDataset } from './dataset';
import { litRegions } from './regions';
import { inYear, legsOf, totals, yearsOf } from './stats';
import {
  airlines,
  journeyDays,
  periodRows,
  reached,
  records,
  routes,
  stations,
} from './summary';

const read = (name: string) =>
  readFileSync(new URL(`../../static/${name}`, import.meta.url), 'utf8');
const { data, errors } = buildDataset({
  legs: read('travel/legs.csv'),
  places: read('travel/places.csv'),
  units: read('boundaries/units.json'),
});
const years = yearsOf(data);
const scopes = [null, ...years];
const sum = (xs: number[]) => xs.reduce((s, x) => s + x, 0);

describe('the travel summary', () => {
  it('reads the data without a problem', () => {
    expect(errors).toEqual([]);
  });

  it('adds up to the travel panel’s kilometres, every year and each one', () => {
    for (const year of scopes) {
      const rows = periodRows(data, year);
      expect(sum(rows.map((r) => r.total))).toBeCloseTo(
        totals(data, year).km,
        6
      );
      if (years.length)
        expect(rows).toHaveLength(
          year === null ? years[0] - years[years.length - 1] + 1 : 12
        );
    }
  });

  it('has a day for every day of every journey, and its legs', () => {
    const all = journeyDays(data, null);
    expect(sum([...all.values()].map((d) => d.legs))).toBe(
      totals(data, null).legs
    );
    for (const j of data.journeys) {
      expect(all.get(j.start)?.journeys).toContain(j.id);
      expect(all.get(j.end)?.journeys).toContain(j.id);
    }
    // a year has its own days only, and the legs on them
    for (const year of years) {
      const days = journeyDays(data, year);
      const own = legsOf(data, inYear(data, year)).filter((l) =>
        l.date.startsWith(`${year}-`)
      );
      expect(sum([...days.values()].map((d) => d.legs))).toBe(own.length);
      for (const day of days.keys()) expect(day.slice(0, 4)).toBe(String(year));
    }
  });

  it('counts the places as the panel does, each once a journey', () => {
    for (const year of scopes) {
      const r = reached(data, year);
      const t = totals(data, year);
      expect(r.places).toHaveLength(t.places);
      expect(r.countries.map((c) => c.code).sort()).toEqual(
        [...t.countries].sort()
      );
    }
    // a place: the journeys that reached it, the one it set out from too
    const all = reached(data, null);
    for (const p of all.places)
      expect(p.journeys).toBe(
        data.journeys.filter((j) =>
          j.route.some((id) => data.places[id].name === p.name)
        ).length
      );
    // the provinces and states as the map lights them
    const lit = litRegions(data);
    expect(all.provinces).toBe(lit.provinces.length + lit.states.length);
    // every place in China has its city and province
    for (const p of Object.values(data.places))
      if (p.country === 'CN') {
        expect(p.prefecture, p.id).toBeTruthy();
        expect(p.province, p.id).toBeTruthy();
      }
  });

  it('dates each place and country by the first journey to reach it', () => {
    const all = reached(data, null);
    const year = years[0];
    for (const p of reached(data, year).places) {
      const before = all.places.find((q) => q.name === p.name)!;
      expect(p.first).toBe(before.first);
      expect(p.first <= `${year}-12-31`).toBe(true);
    }
  });

  it('finds the records among the year’s journeys', () => {
    for (const year of scopes) {
      const legs = legsOf(data, inYear(data, year));
      for (const r of records(data, year)) {
        if (r.leg === undefined) continue;
        const mode = { flight: '飞机', train: '火车', road: '汽车' }[
          r.kind as 'flight' | 'train' | 'road'
        ];
        expect(data.legs[r.leg].mode).toBe(mode);
        expect(r.value).toBe(
          Math.max(...legs.filter((l) => l.mode === mode).map((l) => l.km))
        );
      }
    }
  });

  it('counts routes either way round, and the stations and airlines', () => {
    const all = routes(data, null);
    const legs = legsOf(data, data.journeys).filter(
      (l) => data.places[l.from].name !== data.places[l.to].name
    );
    expect(sum(all.map((r) => r.count))).toBe(legs.length);
    for (const r of all) expect(r.between[0] <= r.between[1]).toBe(true);
    for (const list of [stations(data, null), airlines(data, null)]) {
      expect(list.every((s) => s.name !== '' && s.count > 0)).toBe(true);
      for (let i = 1; i < list.length; i++)
        expect(list[i - 1].count >= list[i].count).toBe(true);
    }
  });
});

describe('journeyDays', () => {
  it('counts a day two journeys share once', () => {
    const tiny = buildDataset({
      legs: [
        'date,from,to,mode,time,arrive_date,arrive_time,number,carrier,from_station,to_station,journey,title',
        '2020-01-01,A,B,火车,,,,,,,,2020-a,',
        '2020-01-03,B,A,火车,,,,,,,,2020-a,',
        '2020-01-03,A,C,汽车,,,,,,,,2020-b,',
      ].join('\n'),
      places: [
        'id,label,name_en,country,lat,lon',
        'A,,,CN,30,104',
        'B,,,CN,31,104',
        'C,,,CN,30,105',
      ].join('\n'),
    }).data;
    const days = journeyDays(tiny, null);
    expect([...days.keys()].sort()).toEqual([
      '2020-01-01',
      '2020-01-02',
      '2020-01-03',
    ]);
    expect(days.get('2020-01-03')).toMatchObject({ legs: 2 });
    expect(days.get('2020-01-03')!.journeys.sort()).toEqual([
      '2020-a',
      '2020-b',
    ]);
    expect(days.get('2020-01-02')).toMatchObject({ legs: 0, km: 0 });
  });
});
