import { readFileSync } from 'node:fs';
import polyline from '@mapbox/polyline';
import { describe, expect, it } from 'vitest';
import exceptions from '@/static/exceptions.json';
import {
  LEG_COLUMNS,
  PLACE_COLUMNS,
  buildDataset,
  cityName,
  isDate,
  isTime,
  journeyLinks,
} from './dataset';
import { readTable } from './csv';
import { distanceKm } from './geo';

const csv = (header: string[], rows: Record<string, string>[]) =>
  [
    header.join(','),
    ...rows.map((r) => header.map((k) => r[k] ?? '').join(',')),
  ].join('\n');

const PLACES = csv(PLACE_COLUMNS, [
  {
    id: '成都',
    name_en: 'Chengdu',
    country: 'CN',
    lat: '30.57542',
    lon: '104.0638',
  },
  {
    id: '杭州',
    name_en: 'Hangzhou',
    country: 'CN',
    lat: '30.24392',
    lon: '120.20536',
  },
  {
    id: '上海',
    name_en: 'Shanghai',
    country: 'CN',
    lat: '31.23250',
    lon: '121.46900',
  },
  {
    id: 'Paris',
    name_en: 'Paris',
    country: 'FR',
    lat: '48.85661',
    lon: '2.35222',
  },
]);
// a row: a leg of 2024-trip
const leg = (over: Record<string, string> = {}) => ({
  journey: '2024-trip',
  date: '2024-05-01',
  time: '08:00',
  mode: '火车',
  from: '杭州',
  to: '上海',
  ...over,
});
const build = (rows: Record<string, string>[], places = PLACES) =>
  buildDataset({ legs: csv(LEG_COLUMNS, rows), places });

describe('isDate / isTime', () => {
  it('accepts real dates and the time forms the data uses', () => {
    expect(isDate('2024-02-29')).toBe(true);
    expect(isDate('2023-02-29')).toBe(false);
    expect(isDate('2024-5-1')).toBe(false);
    for (const t of ['14:35', '约 07:10', '约 14:00 后', '14:35（计划）'])
      expect(isTime(t)).toBe(true);
    for (const t of ['24:00', '7:10', '约7:10', 'noon'])
      expect(isTime(t)).toBe(false);
  });
});

describe('buildDataset', () => {
  it('builds journeys from their rows, in travel order', () => {
    const { data, errors } = build([
      leg({ date: '2024-05-03', from: '上海', to: '杭州' }),
      leg(),
      leg({
        journey: '2025-later',
        date: '2025-01-02',
        from: '成都',
        to: '杭州',
        mode: '飞机',
        arrive_date: '2025-01-03',
      }),
    ]);
    expect(errors).toEqual([]);
    expect(data.journeys.map((j) => j.id)).toEqual(['2025-later', '2024-trip']);
    const trip = data.journeys[1];
    expect(trip.route).toEqual(['杭州', '上海', '杭州']);
    expect(trip.start).toBe('2024-05-01');
    expect(trip.end).toBe('2024-05-03');
    expect(trip.title).toBe('杭州 → 上海');
    expect(trip.modes).toEqual(['火车']);
    expect(data.journeys[0].end).toBe('2025-01-03');
    expect(data.legs[trip.legs[0]].km).toBeGreaterThan(150);
    // only the places on a route reach the page
    expect(Object.keys(data.places).sort()).toEqual(['上海', '成都', '杭州']);
  });

  it('titles a journey by where it stayed longest, or as its title says', () => {
    const title = (rows: Record<string, string>[]) =>
      build(rows).data.journeys[0].title;
    const away = (back: string) => [
      leg(),
      leg({ date: '2024-05-02', from: '上海', to: '成都' }),
      leg({ date: back, from: '成都', to: '杭州' }),
    ];
    // 上海 a day, 成都 three
    expect(title(away('2024-05-05'))).toBe('杭州 → 成都');
    // a day each: the one further from 杭州
    expect(title(away('2024-05-03'))).toBe('杭州 → 成都');
    expect(title([leg()])).toBe('杭州 → 上海');
    // on any of its rows
    expect(
      title([...away('2024-05-05').slice(0, 2), leg({ title: '杭州 → 上海' })])
    ).toBe('杭州 → 上海');
  });

  it('names the city a place lies in when its name does not', () => {
    // a square round each place: 成都 in 成都市, 杭州 in 大理州
    const square = (lon: number, lat: number) => [
      polyline.encode(
        [
          [lat - 1, lon - 1],
          [lat - 1, lon + 1],
          [lat + 1, lon + 1],
          [lat + 1, lon - 1],
          [lat - 1, lon - 1],
        ],
        5
      ),
    ];
    const units = JSON.stringify({
      date: '2026-01-01',
      provinces: { 1: ['四川省', 'CN-SC'], 2: ['云南省', 'CN-YN'] },
      cities: { 10: ['成都市', '1'], 20: ['大理白族自治州', '2'] },
      shapes: [
        ['10', null, null, [square(104.0638, 30.57542)]],
        ['20', null, null, [square(120.20536, 30.24392)]],
      ],
    });
    const { data } = buildDataset({
      legs: csv(LEG_COLUMNS, [leg({ from: '成都', to: '杭州' })]),
      places: PLACES,
      units,
    });
    expect(data.places['成都'].city).toBeUndefined();
    expect(data.places['杭州'].city).toBe('大理州');
    expect(cityName('伊犁哈萨克自治州')).toBe('伊犁州');
    expect(cityName('巴音郭楞蒙古自治州')).toBe('巴音郭楞州');
    expect(cityName('黔东南苗族侗族自治州')).toBe('黔东南州');
    expect(cityName('重庆市')).toBe('重庆');
  });

  it('names a place abroad in English, whatever its label', () => {
    const { data, errors } = build(
      [leg({ to: 'Paris' })],
      PLACES.replace('Paris,,Paris', 'Paris,巴黎,Paris')
    );
    expect(errors).toEqual([]);
    expect(data.places['Paris'].name).toBe('Paris');
    expect(data.places['杭州'].name).toBe('杭州');
  });

  it('wants the id of a place abroad in English', () => {
    const { errors } = build([], PLACES.replace('Paris,,', '巴黎,,'));
    expect(errors).toEqual([
      'places.csv 第 5 行：国外地点的 id「巴黎」要用英文，如 Boston',
    ]);
  });

  it('wants a station abroad in English', () => {
    const { errors } = build([
      leg({ to: 'Paris', from_station: '杭州东站', to_station: '巴黎北站' }),
    ]);
    expect(errors).toContain(
      'legs.csv 第 2 行：to_station「巴黎北站」在国外，要用英文，如 Boston Logan BOS'
    );
    expect(errors.join()).not.toContain('杭州东站');
  });

  it('gives a place in the US its state, and no other place one', () => {
    // a state round Boston, and one round Paris, which isn't in the US
    const square = (lon: number, lat: number) => [
      polyline.encode(
        [
          [lat - 1, lon - 1],
          [lat - 1, lon + 1],
          [lat + 1, lon + 1],
          [lat + 1, lon - 1],
          [lat - 1, lon - 1],
        ],
        5
      ),
    ];
    const places = csv(PLACE_COLUMNS, [
      {
        id: 'Boston',
        name_en: 'Boston',
        country: 'US',
        lat: '42.35883',
        lon: '-71.05783',
      },
      {
        id: 'Paris',
        name_en: 'Paris',
        country: 'FR',
        lat: '48.85661',
        lon: '2.35222',
      },
    ]);
    const states = JSON.stringify({
      overture: '2026-01-01.0',
      names: { 'US-MA': '马萨诸塞州', 'US-XX': '某州' },
      shapes: [
        ['US-MA', [square(-71.05783, 42.35883)]],
        ['US-XX', [square(2.35222, 48.85661)]],
      ],
    });
    const { data, errors } = buildDataset({
      legs: csv(LEG_COLUMNS, [leg({ from: 'Boston', to: 'Paris' })]),
      places,
      states,
    });
    expect(errors).toEqual([]);
    expect(data.places['Boston'].state).toBe('US-MA');
    expect(data.places['Paris'].state).toBeUndefined();
  });

  it("finds a ride's activity by its day and the places it passes", () => {
    const ride = (id: number, day: string, path: [number, number][]) => ({
      activity_id: id,
      type: 'Ride',
      start_date_local: `${day} 08:00:00`,
      summary_polyline: polyline.encode(path),
    });
    const activities = JSON.stringify([
      // the right day, from 杭州 to 上海
      ride(1, '2024-05-01', [
        [30.25, 120.2],
        [31.23, 121.47],
      ]),
      // the right day, but a loop in 杭州
      ride(2, '2024-05-01', [
        [30.25, 120.2],
        [30.3, 120.1],
        [30.25, 120.2],
      ]),
      {
        ...ride(3, '2024-05-01', [
          [30.25, 120.2],
          [31.23, 121.47],
        ]),
        type: 'Run',
      },
      // a walk the same way: for a 步行 leg, not a 骑行 one
      {
        ...ride(4, '2024-05-01', [
          [30.25, 120.2],
          [31.23, 121.47],
        ]),
        type: 'Walk',
      },
      // there and back in a day: one ride for both legs
      ride(5, '2024-05-03', [
        [30.25, 120.2],
        [31.23, 121.47],
        [30.25, 120.2],
      ]),
    ]);
    const { data } = buildDataset({
      legs: csv(LEG_COLUMNS, [
        leg({ mode: '骑行' }),
        leg({ mode: '骑行', from: '上海', to: '杭州' }),
        leg({ date: '2024-05-02', from: '上海', to: '杭州', mode: '骑行' }),
        leg({ journey: '2024-other', mode: '火车' }),
        leg({ journey: '2024-walk', mode: '步行' }),
        leg({ journey: '2024-loop', date: '2024-05-03', mode: '骑行' }),
        leg({
          journey: '2024-loop',
          date: '2024-05-03',
          from: '上海',
          to: '杭州',
          mode: '骑行',
        }),
      ]),
      places: PLACES,
      activities,
    });
    const of = (mode: string, date?: string) =>
      data.legs
        .filter((l) => l.mode === mode && (date ? l.date === date : true))
        .map((l) => l.activity);
    expect(of('骑行', '2024-05-01')).toEqual([1, undefined]);
    expect(of('骑行', '2024-05-02')).toEqual([undefined]);
    expect(of('骑行', '2024-05-03')).toEqual([5, 5]);
    expect(of('火车')).toEqual([undefined]);
    expect(of('步行')).toEqual([4]);
    // the activity page links each to its leg in its journey, once, in both
    // languages: a ride there and back to the first of its two legs
    const links = journeyLinks(data);
    expect(Object.keys(links).sort()).toEqual(['1', '4', '5']);
    expect(links[1][0].leg).toBe(1);
    expect(links[5]).toEqual([
      {
        id: '2024-loop',
        leg: 1,
        zh: '杭州 ⇄ 上海',
        en: 'Hangzhou ⇄ Shanghai',
        start: '2024-05-03',
        end: '2024-05-03',
      },
    ]);
  });

  // an e-bike off the metro is a vehicle's leg, but its ride may have been
  // recorded: then it is drawn along it, as a ride is; a bike ride that day
  // is not its record
  it("draws an e-bike's leg along that day's e-bike ride, when there is one", () => {
    const ride = (id: number, type: string, day: string) => ({
      activity_id: id,
      type,
      start_date_local: `${day} 12:00:00`,
      distance: 1700,
      summary_polyline: polyline.encode([
        [30.25, 120.2],
        [31.23, 121.47],
      ]),
    });
    const { data, errors } = buildDataset({
      legs: csv(LEG_COLUMNS, [
        leg({ mode: '电动车' }),
        leg({ journey: '2024-bike', date: '2024-05-02', mode: '电动车' }),
        leg({ journey: '2024-none', date: '2024-05-03', mode: '电动车' }),
      ]),
      places: PLACES,
      activities: JSON.stringify([
        ride(1, 'EBikeRide', '2024-05-01'),
        ride(2, 'Ride', '2024-05-02'),
      ]),
    });
    expect(errors).toEqual([]);
    const byDay = Object.fromEntries(data.legs.map((l) => [l.date, l]));
    expect(byDay['2024-05-01'].activity).toBe(1);
    expect(byDay['2024-05-01'].track).toBeDefined();
    expect(byDay['2024-05-01'].km).toBe(2);
    expect(byDay['2024-05-02'].activity).toBeUndefined();
    expect(byDay['2024-05-03'].track).toBeUndefined();
  });

  // an e-bike's leg joins a station to where one stays; a round on one and
  // back is a ride, written 骑行 and asked what a ride is asked
  it("does not take an e-bike's leg round and back to where it set out", () => {
    const { errors } = build([leg({ mode: '电动车', to: '杭州' })]);
    expect(errors).toEqual(['legs.csv 第 2 行：出发地和目的地是同一个地方']);
  });

  it("takes a leg's time to tell that day's rides apart", () => {
    const loop = (id: number, time: string) => ({
      activity_id: id,
      type: 'Ride',
      start_date_local: `2024-05-06 ${time}:00`,
      distance: 10000,
      summary_polyline: polyline.encode([
        [30.25, 120.2],
        [30.3, 120.1],
        [30.25, 120.2],
      ]),
    });
    const { data } = buildDataset({
      legs: csv(LEG_COLUMNS, [
        leg({
          journey: '2024-coach',
          date: '2024-05-06',
          from: '杭州',
          to: '杭州',
          mode: '骑行',
          time: '06:26',
        }),
        leg({ journey: '2024-coach', date: '2024-05-06' }),
        leg({
          journey: '2024-coach',
          date: '2024-05-06',
          from: '上海',
          to: '杭州',
        }),
        leg({
          journey: '2024-coach',
          date: '2024-05-06',
          from: '杭州',
          to: '杭州',
          mode: '骑行',
          time: '17:38',
        }),
      ]),
      places: PLACES,
      activities: JSON.stringify([loop(7, '06:26'), loop(8, '17:38')]),
    });
    expect(
      data.legs.filter((l) => l.mode === '骑行').map((l) => l.activity)
    ).toEqual([7, 8]);
  });

  it('draws a ride round and back to where it left along its route', () => {
    const path: [number, number][] = [
      [30.25, 120.2],
      [30.3, 120.1],
      [30.25, 120.2],
    ];
    const activities = JSON.stringify([
      {
        activity_id: 6,
        type: 'Ride',
        start_date_local: '2024-05-04 08:00:00',
        distance: 21100,
        summary_polyline: polyline.encode(path),
      },
    ]);
    const { data, errors } = buildDataset({
      legs: csv(LEG_COLUMNS, [
        leg({ journey: '2024-round', date: '2024-05-04' }),
        leg({
          journey: '2024-round',
          date: '2024-05-04',
          from: '上海',
          to: '上海',
          mode: '骑行',
        }),
        leg({
          journey: '2024-round',
          date: '2024-05-04',
          from: '上海',
          to: '杭州',
        }),
        // none that day: a round ride needs one
        leg({ date: '2024-05-05', from: '杭州', to: '杭州', mode: '骑行' }),
      ]),
      places: PLACES,
      activities,
    });
    // the ride above passes 杭州, not 上海: none for its leg either
    expect(errors).toEqual([
      'legs.csv 第 3 行：骑行绕一圈回到出发地，要有当天经过那里的运动记录',
      'legs.csv 第 5 行：骑行绕一圈回到出发地，要有当天经过那里的运动记录',
    ]);
    const { data: round } = buildDataset({
      legs: csv(LEG_COLUMNS, [
        leg({
          journey: '2024-round',
          date: '2024-05-04',
          from: '上海',
          to: '杭州',
        }),
        leg({
          journey: '2024-round',
          date: '2024-05-04',
          from: '杭州',
          to: '杭州',
          mode: '骑行',
        }),
        leg({
          journey: '2024-round',
          date: '2024-05-04',
          from: '杭州',
          to: '上海',
        }),
      ]),
      places: PLACES,
      activities,
    });
    const ride = round.legs[1];
    expect(ride.activity).toBe(6);
    expect(ride.km).toBe(21);
    expect(polyline.decode(ride.track!)).toEqual(path);
    expect(round.journeys[0].route).toEqual(['上海', '杭州', '上海']);
    expect(data.legs).toHaveLength(2);
  });

  it('cuts a ride there and back, recorded as one, between its two legs', () => {
    // to 上海's coach in the morning, the coach out and back, home at night
    const path: [number, number][] = [
      [30.25, 120.2],
      [30.6, 120.6],
      [31.23, 121.47],
      [30.6, 120.6],
      [30.25, 120.2],
    ];
    const activities = JSON.stringify([
      {
        activity_id: 7,
        type: 'Ride',
        start_date_local: '2024-05-06 08:00:00',
        distance: 300000,
        summary_polyline: polyline.encode(path),
      },
    ]);
    const day = { journey: '2024-coach', date: '2024-05-06' };
    const { data, errors } = buildDataset({
      legs: csv(LEG_COLUMNS, [
        leg({ ...day, mode: '骑行' }),
        leg({ ...day, time: '', from: '上海', to: '成都', mode: '汽车' }),
        leg({ ...day, time: '', from: '成都', to: '上海', mode: '汽车' }),
        leg({ ...day, time: '', from: '上海', to: '杭州', mode: '骑行' }),
      ]),
      places: PLACES,
      activities,
    });
    expect(errors).toEqual([]);
    const [there, , , back] = data.legs;
    expect([there.activity, back.activity]).toEqual([7, 7]);
    expect(polyline.decode(there.track!)).toEqual(path.slice(0, 3));
    expect(polyline.decode(back.track!)).toEqual(path.slice(2));
    expect([there.km, back.km]).toEqual([150, 150]);
  });

  it('takes an operator only for a flight, and no number for a bus, a metro or a motorbike', () => {
    const { errors } = build([
      leg({ number: 'G1234', carrier: '中国铁路' }),
      leg({
        date: '2024-05-02',
        from: '上海',
        to: '杭州',
        mode: '汽车',
        number: 'US0260',
      }),
      leg({
        date: '2024-05-03',
        from: '杭州',
        to: '成都',
        mode: '飞机',
        number: 'CA123',
        carrier: '中国国际航空',
      }),
      leg({
        date: '2024-05-04',
        from: '成都',
        to: '上海',
        mode: '地铁',
        number: '1 号线',
      }),
      leg({
        date: '2024-05-05',
        from: '上海',
        to: '杭州',
        mode: '摩托车',
        number: 'M1',
      }),
    ]);
    expect(errors).toEqual([
      'legs.csv 第 2 行：carrier「中国铁路」只写航班的航空公司，火车的运营方不写',
      'legs.csv 第 3 行：number「US0260」不写汽车的班次',
      'legs.csv 第 5 行：number「1 号线」不写地铁的线路',
      'legs.csv 第 6 行：number「M1」不写摩托车的班次',
    ]);
  });

  it('reports every problem with its file and line', () => {
    const { errors } = build([
      leg({ date: '2024-13-01' }),
      leg({ time: '8:00' }),
      leg({ mode: '马车' }),
      leg({ to: '北京' }),
      leg({ to: '杭州' }),
    ]);
    expect(errors).toEqual([
      'legs.csv 第 2 行：date「2024-13-01」应是 YYYY-MM-DD 格式的日期',
      'legs.csv 第 3 行：time「8:00」应写成 14:35 或「约 14:35」',
      'legs.csv 第 4 行：mode「马车」应是 飞机、火车、地铁、汽车、摩托车、电动车、轮渡、骑行、步行 之一',
      'legs.csv 第 5 行：目的地 to「北京」不在 places.csv 里',
      'legs.csv 第 6 行：出发地和目的地是同一个地方',
    ]);
  });

  it('keeps the travel pages’ own address words out of the ids', () => {
    const { data, errors } = build([
      leg({ journey: 'summary' }),
      leg({ journey: 'all' }),
      leg({ journey: '2019' }),
      leg({ journey: 'fog' }),
    ]);
    expect(errors).toEqual(
      ['summary', 'all', '2019', 'fog'].map(
        (id, i) =>
          `legs.csv 第 ${i + 2} 行：journey「${id}」是网址里另有用处的词，换一个，如 2025-xian`
      )
    );
    expect(data.journeys).toEqual([]);
  });

  it('checks the journeys', () => {
    const { data, errors } = build([
      leg({ journey: '' }),
      leg({ title: '杭州 → 上海' }),
      leg({ journey: 'Bad Id' }),
      leg({ title: '又一次' }),
      leg({ journey: 'Bad Id' }),
    ]);
    expect(errors).toEqual([
      'legs.csv 第 2 行：journey 是空的',
      'legs.csv 第 4 行：journey「Bad Id」只能用小写字母、数字和连字符，如 2025-xian',
      'legs.csv 第 5 行：旅程「2024-trip」有两个 title：「杭州 → 上海」和「又一次」，只留一个',
    ]);
    expect(data.journeys.map((j) => [j.id, j.legs.length])).toEqual([
      ['2024-trip', 1],
    ]);
  });

  it('reads the rows in any order', () => {
    const { data, errors } = build([
      leg({ date: '2024-05-03', from: '上海', to: '杭州' }),
      leg({ journey: '2025-later', from: '成都', to: '杭州' }),
      leg(),
    ]);
    expect(errors).toEqual([]);
    expect(data.journeys.map((j) => [j.id, j.title, j.route])).toEqual([
      ['2024-trip', '杭州 → 上海', ['杭州', '上海', '杭州']],
      ['2025-later', '成都 → 杭州', ['成都', '杭州']],
    ]);
  });

  it('reports an unclosed quote instead of reading the rest of the file as one field', () => {
    const { errors } = buildDataset({
      legs: `${LEG_COLUMNS.join(',')}\n2024-05-01,"杭州,,\n`,
      places: PLACES,
    });
    expect(errors).toContain('legs.csv：第 2 行开始的引号没有闭合');
  });

  it('leaves out the rows with a problem, and the rows that need them', () => {
    const places = PLACES.replace(
      '上海,,Shanghai,CN,31.23250',
      '上海,,Shanghai,CN,91'
    );
    const { data, errors } = build(
      [
        // a place with a bad latitude: its legs go, with no error of their
        // own, and the journey with no leg left
        leg(),
        // a journey with a bad id: its rows go too
        leg({ journey: 'Bad Id', from: '成都', to: '杭州' }),
        leg({ journey: 'Bad Id', from: '成都', to: '杭州' }),
        // a leg with a bad date
        leg({
          journey: '2024-more',
          date: '2024-13-01',
          from: '成都',
          to: '杭州',
        }),
        leg({
          journey: '2024-more',
          date: '2024-05-02',
          from: '成都',
          to: '杭州',
        }),
      ],
      places
    );
    expect(errors).toEqual([
      'places.csv 第 4 行：纬度「91」不对',
      'legs.csv 第 3 行：journey「Bad Id」只能用小写字母、数字和连字符，如 2025-xian',
      'legs.csv 第 5 行：date「2024-13-01」应是 YYYY-MM-DD 格式的日期',
    ]);
    expect(data.legs.map((l) => l.date)).toEqual(['2024-05-02']);
    expect(data.journeys.map((j) => j.id)).toEqual(['2024-more']);
    expect(Object.keys(data.places).sort()).toEqual(['成都', '杭州']);
  });
});

describe('src/static/travel/*.csv', () => {
  const read = (name: string) =>
    readFileSync(
      new URL(`../../static/travel/${name}.csv`, import.meta.url),
      'utf8'
    );
  const { data, errors } = buildDataset({
    legs: read('legs'),
    places: read('places'),
    units: readFileSync(
      new URL('../../static/boundaries/units.json', import.meta.url),
      'utf8'
    ),
    names: read('names'),
  });

  it('has no errors', () => {
    expect(errors).toEqual([]);
  });
  // ?lang=en: every place, station and airline the page shows, and each
  // city search finds a place by, has an English name (places.csv's
  // name_en, names.csv)
  // a label abroad would go unused: the page shows name_en
  it('leaves the label empty for each place abroad', () => {
    const labelled = readTable(read('places'))
      .records.filter((r) => r.get('country') !== 'CN' && r.get('label'))
      .map((r) => `第 ${r.line} 行 ${r.get('id')}：${r.get('label')}`);
    expect(labelled, '国外地点不写 label，页面显示 name_en').toEqual([]);
  });

  it('names everything in English for ?lang=en', () => {
    const cjk = /[\u3400-\u9fff]/;
    const missing = new Set<string>();
    for (const p of Object.values(data.places)) {
      if (!p.nameEn || cjk.test(p.nameEn)) missing.add(p.id);
      if (p.city && !p.cityEn) missing.add(p.city);
      // a point shown by its city, named by its own under its legs (ownName)
      if (!p.name.startsWith(p.id) && cjk.test(p.id) && !data.names?.[p.id])
        missing.add(p.id);
    }
    for (const leg of data.legs)
      for (const text of [leg.fromStation, leg.toStation, leg.carrier])
        if (cjk.test(text) && !data.names?.[text]) missing.add(text);
    expect([...missing]).toEqual([]);
  });
  // one spelling for a place: a station or airport named after it is
  // written with its English name, in pinyin (成都东站, Chengdu East
  // Station; 南京禄口 NKG, Nanjing Lukou NKG)
  it('spells a station after its place, as the place is spelt', () => {
    const named = Object.values(data.places)
      .filter((p) => p.country === 'CN')
      .map((p) => [p.name.replace(/（.*）$/, ''), p.nameEn] as const);
    const odd: string[] = [];
    for (const [zh, en] of Object.entries(data.names ?? {})) {
      const place = named
        .filter(([name]) => zh.startsWith(name))
        .sort((a, b) => b[0].length - a[0].length)[0];
      if (place && !en.startsWith(place[1])) odd.push(`${zh} ${en}`);
    }
    expect(odd).toEqual([]);
  });
  it('gives every journey legs, and every leg a journey and two places', () => {
    const inJourneys = data.journeys.flatMap((j) => j.legs);
    expect(new Set(inJourneys).size).toBe(data.legs.length);
    for (const leg of data.legs) {
      expect(data.places[leg.from]).toBeDefined();
      expect(data.places[leg.to]).toBeDefined();
    }
  });
  // places only, one start and one destination; the start is where the
  // first leg leaves, and the destination a place on the way, where the
  // journey went, not the city it lies in (杭州 → 都江堰, not 杭州 → 成都)
  it('titles each journey 起点 → 目的地', () => {
    const short = (id: string) => data.places[id].name.replace(/（.*）$/, '');
    for (const j of data.journeys) {
      const ends = j.title.split(' → ');
      expect(ends, j.id).toHaveLength(2);
      expect(ends[0], j.id).toBe(short(j.route[0]));
      expect(j.route.map(short), j.id).toContain(ends[1]);
    }
  });
  // a station is its name alone: 南京南站, Back Bay, not what is beside it in
  // brackets
  it('writes the stations without notes in brackets', () => {
    for (const leg of data.legs)
      for (const station of [leg.fromStation, leg.toStation])
        expect(station, leg.date).not.toMatch(/[（(]/);
  });
  // a leg leaves from where the one before it arrived: a missing leg
  // (the bus to the station) breaks the line on the map
  it('joins up the legs of each journey', () => {
    for (const j of data.journeys)
      for (let k = 1; k < j.legs.length; k++) {
        const [a, b] = [data.legs[j.legs[k - 1]], data.legs[j.legs[k]]];
        expect(b.from, `${j.id} ${b.date}`).toBe(a.to);
      }
  });
  // a journey never runs into another: a far trip made during a stay
  // (西安, from a stay in 成都) ends the journey before it, and the way
  // back is a journey of its own
  it('keeps the journeys apart', () => {
    for (const a of data.journeys)
      for (const b of data.journeys)
        if (a !== b)
          expect(
            a.start < b.end && b.start < a.end,
            `${a.id} 和 ${b.id} 重叠`
          ).toBe(false);
  });
  // a ride or walk only joins up a journey's other legs: one on its own
  // is on the map page already
  it('has no journey of rides and walks alone', () => {
    for (const j of data.journeys)
      expect(
        j.legs.every((i) => ['骑行', '步行'].includes(data.legs[i].mode)),
        j.id
      ).toBe(false);
  });
  // with the routes of the rides and walks, from the map page's records
  const routed = buildDataset({
    legs: read('legs'),
    places: read('places'),
    activities: readFileSync(
      new URL('../../static/activities.json', import.meta.url),
      'utf8'
    ),
  });
  // a ride or walk meets the lines before and after it: its places sit
  // where its route starts and ends (the station, the airport, home), not
  // in the middle of town
  it("puts a ride's or walk's places where its route starts and ends", () => {
    const { data, errors } = routed;
    expect(errors).toEqual([]);
    const off = (at: [number, number], id: string) =>
      distanceKm(at, [data.places[id].lat, data.places[id].lon]);
    // (a ride without a record is a straight line)
    for (const leg of data.legs) {
      if (!leg.track) continue;
      const route = polyline.decode(leg.track);
      expect(off(route[0], leg.from), `${leg.date} ${leg.from}`).toBeLessThan(
        0.5
      );
      expect(off(route.at(-1)!, leg.to), `${leg.date} ${leg.to}`).toBeLessThan(
        0.5
      );
    }
  });
  // Every ride and walk is drawn along its record. The few with none, from
  // before there was a device to keep one, are listed by day and places
  // under "unrecorded" in src/static/exceptions.json ("2014-10-01 成都 →
  // 都江堰"). Any other without one was not synced yet, or has its places
  // off its route: it would be drawn as a straight line, and pass the
  // checks around this one unmeasured.
  it('finds the record of every ride and walk, but for the listed ones', () => {
    const without = routed.data.legs
      .filter(
        (leg) =>
          (leg.mode === '骑行' || leg.mode === '步行') &&
          leg.activity === undefined
      )
      .map((leg) => `${leg.date} ${leg.from} → ${leg.to}`);
    expect(without).toEqual(exceptions.unrecorded);
  });
  // a short ride or walk is left out (a stroll from the station to the
  // restaurant): every one is 3 km or more, as its record measures it. One
  // from a train, bus or ferry to another is there to join them, and stays
  // however short (off the train, a walk to the coach station). One round
  // and back to where it set out (the train up a mountain, a walk on top,
  // the train down) is kept too, taking the route on a little further, but
  // at 3 km as the rest: the trains join without it. One from where the ride
  // or walk before it ended to a vehicle joins those two as well (a walk to
  // the hotel one day, a short one from it to the metro the next). An
  // e-bike's leg is a vehicle's, not a ride's: never measured,
  // though drawn along its record when it has one. This only catches one
  // put in by mistake: the shorter ones chosen to be kept (a bus to a
  // viewpoint, a short round there, the bus on) are listed under "short"
  // in src/static/exceptions.json, written as the unrecorded ones are.
  it('leaves out the rides and walks under 3 km, but not one that joins a vehicle to what came before, nor the listed ones', () => {
    const { data } = routed;
    const metres = new Map(
      (
        JSON.parse(
          readFileSync(
            new URL('../../static/activities.json', import.meta.url),
            'utf8'
          )
        ) as { activity_id: number; distance: number }[]
      ).map((a) => [a.activity_id, a.distance])
    );
    // a record cut in two for two legs: each leg's own share
    const uses = new Map<number, number>();
    for (const leg of data.legs)
      if (leg.activity !== undefined)
        uses.set(leg.activity, (uses.get(leg.activity) ?? 0) + 1);
    const own = (i: number) => ['骑行', '步行'].includes(data.legs[i].mode);
    const vehicle = (i: number | undefined) => i !== undefined && !own(i);
    // a ride or walk drawn along its record: the next leg starts at its end
    const tracked = (i: number | undefined) =>
      i !== undefined && own(i) && data.legs[i].activity !== undefined;
    const short: string[] = [];
    for (const j of data.journeys)
      j.legs.forEach((i, k) => {
        const leg = data.legs[i];
        if (leg.activity === undefined || !own(i)) return;
        const [before, after] = [j.legs[k - 1], j.legs[k + 1]];
        if (
          leg.from !== leg.to &&
          (vehicle(before) || tracked(before)) &&
          vehicle(after)
        )
          return;
        const km =
          uses.get(leg.activity) === 1
            ? metres.get(leg.activity)! / 1000
            : leg.km;
        if (km < 3) short.push(`${leg.date} ${leg.from} → ${leg.to}`);
      });
    expect(short).toEqual(exceptions.short);
  });
  // a city is one point, where every train, flight and bus from another
  // city goes; another point in it, named after it (新南门 for 成都), is only
  // where a hop within the place starts or ends on that journey: a ride or
  // walk (its route's end, to meet the lines there, or, with no record, the
  // place it went from or to), or a ferry or bus between two points of the
  // one place (a town's station across the lake). A stay far from the centre
  // is no reason for one: the train there still goes to the city's point.
  // This only catches one put in by mistake: the points chosen to stand
  // apart with no hop (a shop in a small town on the way out, a hall in the
  // same town on the way back) are listed by id under "apart" in
  // src/static/exceptions.json.
  it('gives a city one point, and others only where a hop within it starts or ends on that journey, but for the listed ones', () => {
    const { data } = routed;
    const name = (id: string) => data.places[id].name;
    const points = new Map<string, number>();
    for (const place of Object.values(data.places))
      points.set(place.name, (points.get(place.name) ?? 0) + 1);
    // the city's own point is the one it is named by (成都, or 汤口 for
    // 汤口（黄山）); any other of that name was added to it
    const added = (id: string) =>
      points.get(name(id))! > 1 &&
      id !== name(id) &&
      id !== name(id).replace(/（.*）$/, '');
    const apart = new Set<string>();
    for (const j of data.journeys) {
      const legs = j.legs.map((i) => data.legs[i]);
      const ends = new Set(
        legs
          .filter(
            (leg) =>
              leg.mode === '骑行' ||
              leg.mode === '步行' ||
              name(leg.from) === name(leg.to)
          )
          .flatMap((leg) => [leg.from, leg.to])
      );
      for (const leg of legs)
        for (const id of [leg.from, leg.to])
          if (added(id) && !ends.has(id)) apart.add(id);
    }
    expect([...apart].sort()).toEqual(exceptions.apart);
  });
  // what is a journey is a matter of what the trip was for, not of the map
  // (a ride to a town of the same city may be one): this only catches one
  // put in by mistake, a trip that never got 20 km from where it set out.
  // The nearer ones chosen to be kept are listed by id under "near" in
  // src/static/exceptions.json.
  it('takes each journey 20 km from where it starts, but for the listed ones', () => {
    const near = data.journeys
      .filter((j) => {
        const start = data.places[data.legs[j.legs[0]].from];
        const farthest = Math.max(
          ...j.legs.map((i) => {
            const to = data.places[data.legs[i].to];
            return distanceKm([start.lat, start.lon], [to.lat, to.lon]);
          })
        );
        return farthest < 20;
      })
      .map((j) => j.id);
    expect(near).toEqual(exceptions.near);
  });
  it('keeps each journey within a sensible span', () => {
    for (const j of data.journeys) {
      expect(j.end >= j.start).toBe(true);
      expect((Date.parse(j.end) - Date.parse(j.start)) / 86400000).toBeLessThan(
        60
      );
    }
  });
});
