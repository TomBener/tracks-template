import { describe, expect, it } from 'vitest';
import { activity } from '@/test/activity';
import { activitySearchText, matchesWords, searchWords } from './search';
import { journeySearchText } from './travel/search';
import type { Dataset } from './travel/types';

describe('searchWords', () => {
  it('splits the search into lower-case words', () => {
    expect(searchWords('  Night  WALK ')).toEqual(['night', 'walk']);
    expect(searchWords('   ')).toEqual([]);
  });
});

describe('matchesWords', () => {
  it('needs every word, in any order', () => {
    expect(matchesWords('night walk boston', ['boston', 'walk'])).toBe(true);
    expect(matchesWords('night walk boston', ['boston', 'ride'])).toBe(false);
    expect(matchesWords('anything', [])).toBe(true);
  });
});

describe('activitySearchText', () => {
  it('has the name, the day, the address and the cities passed through', () => {
    const text = activitySearchText(
      activity({
        name: 'Morning Ride',
        start_date_local: '2024-03-02 08:00:00',
        location_country: '成都市, 四川省, 中国',
        city_distances: { 成都市: 20000, 德阳市: 5000 },
      })
    );
    for (const word of ['morning ride', '2024-03-02', '四川省', '德阳市']) {
      expect(text).toContain(word);
    }
  });
});

describe('journeySearchText', () => {
  const data: Dataset = {
    places: {
      成都: {
        id: '成都',
        name: '成都',
        nameEn: 'Chengdu',
        country: 'CN',
        province: '四川省',
        lat: 30.66,
        lon: 104.06,
      } as Dataset['places'][string],
      伦敦: {
        id: '伦敦',
        name: '伦敦',
        nameEn: 'London',
        country: 'GB',
        lat: 51.51,
        lon: -0.13,
      } as Dataset['places'][string],
    },
    names: {
      中国国际航空: 'Air China',
      '成都天府 TFU': 'Chengdu Tianfu TFU',
    },
    legs: [
      {
        journey: 'j1',
        date: '2025-07-01',
        time: '',
        arriveDate: '2025-07-01',
        arriveTime: '',
        mode: '飞机',
        number: 'CA123',
        carrier: '中国国际航空',
        from: '成都',
        fromStation: '成都天府 TFU',
        to: '伦敦',
        toStation: '伦敦希思罗 LHR',
        km: 7900,
      },
    ],
    journeys: [],
  };
  const journey = {
    id: 'j1',
    title: '成都 → 伦敦',
    legs: [0],
    start: '2025-07-01',
    end: '2025-07-01',
    year: 2025,
    km: 7900,
    route: ['成都', '伦敦'],
    modes: ['飞机' as const],
  };

  it('has the places, the flight number, the airline and the stations', () => {
    const text = journeySearchText(data, journey);
    for (const word of [
      'london',
      'ca123',
      'air china',
      '天府',
      'chengdu tianfu',
      '四川省',
    ]) {
      expect(text).toContain(word);
    }
  });

  // 新南门 is shown as 成都, with 新南门出发 on the line under it
  it("has a point's own name, where the page shows it as its city", () => {
    const text = journeySearchText(
      {
        ...data,
        places: {
          ...data.places,
          新南门: { ...data.places.成都, id: '新南门' },
        },
        names: { ...data.names, 新南门: 'Xinnanmen' },
      },
      { ...journey, route: ['新南门', '伦敦'] }
    );
    for (const word of ['成都', 'chengdu', '新南门', 'xinnanmen']) {
      expect(text).toContain(word);
    }
  });
});
