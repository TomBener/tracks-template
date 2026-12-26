import { describe, expect, it } from 'vitest';
import { LEG_COLUMNS, PLACE_COLUMNS, buildDataset } from './dataset';
import {
  dateRange,
  fullDate,
  journeyTitle,
  legPlaces,
  legStations,
  monthDay,
  stationName,
  when,
} from './format';
import type { Dataset, Leg, Place } from './types';

const csv = (header: string[], rows: Record<string, string>[]) =>
  [
    header.join(','),
    ...rows.map((r) => header.map((k) => r[k] ?? '').join(',')),
  ].join('\n');

const places = csv(PLACE_COLUMNS, [
  {
    id: '杭州',
    name_en: 'Hangzhou',
    country: 'CN',
    lat: '30.24',
    lon: '120.21',
  },
  {
    id: '上海',
    name_en: 'Shanghai',
    country: 'CN',
    lat: '31.23',
    lon: '121.47',
  },
  {
    id: '嘉兴',
    name_en: 'Jiaxing',
    country: 'CN',
    lat: '30.75',
    lon: '120.76',
  },
]);
const leg = (journey: string, date: string, from: string, to: string) => ({
  journey,
  date,
  from,
  to,
  mode: '火车',
});

describe('journeyTitle', () => {
  const { data } = buildDataset({
    legs: csv(LEG_COLUMNS, [
      leg('2024-back', '2024-05-01', '杭州', '上海'),
      leg('2024-back', '2024-05-02', '上海', '杭州'),
      leg('2024-on', '2024-06-01', '杭州', '上海'),
      leg('2024-on', '2024-06-02', '上海', '嘉兴'),
    ]),
    places,
  });
  const title = (id: string) =>
    journeyTitle(
      data,
      data.journeys.find((j) => j.id === id)!
    );

  it('joins the ends of a journey there and back with ⇄', () => {
    expect(title('2024-back')).toBe('杭州 ⇄ 上海');
  });
  // where it ends, not 上海 on the way, a day longer
  it('and of one that ends elsewhere with →', () => {
    expect(title('2024-on')).toBe('杭州 → 嘉兴');
  });
});

// where a ride or walk meets the lines before and after it, a place of
// its own with its town's name: the station a ride starts from, a hotel
describe('places of one name', () => {
  const { data } = buildDataset({
    legs: csv(LEG_COLUMNS, [
      leg('2024-home', '2024-05-01', '杭州', '上海'),
      leg('2024-home', '2024-05-02', '上海', '杭州站'),
    ]),
    places: `${places}\n杭州站,杭州,Hangzhou,CN,30.29,120.18`,
  });
  const [journey] = data.journeys;
  const [there, back] = data.legs;

  it('are one name on a leg between them', () => {
    expect(legPlaces(data, there)).toBe('杭州 → 上海');
    expect(legPlaces(data, back)).toBe('上海 → 杭州');
    expect(legPlaces(data, { ...back, from: '杭州站', to: '杭州' })).toBe(
      '杭州'
    );
  });
  it('leave out the city a place lies in', () => {
    const at = (id: string, city: string, code: string): Place => ({
      id,
      name: id,
      nameEn: id,
      country: 'CN',
      lat: 0,
      lon: 0,
      city,
      cityEn: city,
      region: { province: '51', city: code },
    });
    const two = {
      places: {
        广汉: at('广汉', '德阳', '5106'),
        什邡: at('什邡', '德阳', '5106'),
        都江堰: at('都江堰', '成都', '5101'),
      },
    } as unknown as Dataset;
    const local = { ...back, from: '广汉', to: '什邡' };
    expect(legPlaces(two, local)).toBe('广汉 → 什邡');
    expect(legPlaces(two, { ...local, to: '都江堰' })).toBe('广汉 → 都江堰');
  });
  it('make a journey there and back', () => {
    expect(journey.route).toEqual(['杭州', '上海', '杭州站']);
    expect(journeyTitle(data, journey)).toBe('杭州 ⇄ 上海');
  });
});

describe('dates', () => {
  // all numbers, as on the map page: no 月 or 日 against the digits
  it('are written in numbers', () => {
    expect(monthDay('2024-04-03')).toBe('04-03');
    expect(fullDate('2024-04-03')).toBe('2024-04-03');
    expect(dateRange('2024-04-03', '2024-04-03')).toBe('04-03');
    expect(dateRange('2024-04-03', '2024-04-09')).toBe('04-03 – 04-09');
    expect(dateRange('2024-07-28', '2024-08-02')).toBe('07-28 – 08-02');
    expect(dateRange('2025-12-30', '2026-01-02')).toBe(
      '2025-12-30 – 2026-01-02'
    );
  });
  it('name the year once in a journey’s', () => {
    const journey = (start: string, end: string) =>
      ({ start, end, year: Number(start.slice(0, 4)) }) as Parameters<
        typeof when
      >[0];
    expect(when(journey('2024-04-03', '2024-04-09'))).toBe(
      '2024-04-03 – 04-09'
    );
    expect(when(journey('2024-04-03', '2024-04-03'))).toBe('2024-04-03');
    expect(when(journey('2025-12-30', '2026-01-02'))).toBe(
      '2025-12-30 – 2026-01-02'
    );
  });
});

describe('stationName', () => {
  const data = {} as Dataset;
  it('puts an airport’s code in brackets', () => {
    expect(stationName(data, '北京首都 PEK')).toBe('北京首都 (PEK)');
    expect(stationName(data, 'London Heathrow LHR')).toBe(
      'London Heathrow (LHR)'
    );
  });
  it('leaves a station as written', () => {
    expect(stationName(data, '杭州东站')).toBe('杭州东站');
    expect(stationName(data, 'Penn Station')).toBe('Penn Station');
    expect(stationName(data, '西湖')).toBe('西湖');
  });
});

describe('legStations', () => {
  const at = (id: string, name = id): Place => ({
    id,
    name,
    nameEn: name,
    country: 'CN',
    lat: 0,
    lon: 0,
  });
  const data = {
    places: {
      新南门: at('新南门', '成都'),
      茶店子: at('茶店子', '成都'),
      广汉: at('广汉'),
      什邡: at('什邡'),
      汤口: at('汤口', '汤口（黄山）'),
    },
  } as unknown as Dataset;
  const ride = (from: string, to: string, stations: Partial<Leg> = {}) =>
    ({ from, to, fromStation: '', toStation: '', ...stations }) as Leg;
  it('leaves out a station named as its place', () => {
    expect(
      legStations(data, ride('广汉', '什邡', { fromStation: '广汉' }))
    ).toBe('');
    expect(
      legStations(
        data,
        ride('茶店子', '广汉', { fromStation: '茶店子', toStation: '广汉' })
      )
    ).toBe('茶店子出发');
  });
  it('names a point shown by its city by its own name', () => {
    expect(
      legStations(data, ride('新南门', '茶店子', { toStation: '茶店子' }))
    ).toBe('新南门 → 茶店子');
    expect(legStations(data, ride('新南门', '什邡'))).toBe('新南门出发');
    expect(legStations(data, ride('新南门', '新南门'))).toBe('新南门');
    expect(legStations(data, ride('汤口', '什邡'))).toBe('');
  });
});
