import { describe, expect, it } from 'vitest';
import {
  isFogPath,
  isTravelPath,
  journeyInAddress,
  legInAddress,
  travelPath,
} from './address';

describe('journeyInAddress', () => {
  it('reads the journey from the path', () => {
    expect(journeyInAddress('/travel/2025-xian', '')).toBe('2025-xian');
    expect(journeyInAddress('/travel/2025-xian/', '')).toBe('2025-xian');
    expect(journeyInAddress('/travel', '')).toBeNull();
    expect(journeyInAddress('/travel/', '')).toBeNull();
    expect(journeyInAddress('/travel/2019', '')).toBeNull();
    expect(journeyInAddress('/travel/all', '')).toBeNull();
    expect(journeyInAddress('/travel/fog', '')).toBeNull();
    expect(journeyInAddress('/travel/summary', '')).toBeNull();
    expect(journeyInAddress('/travel/summary/2019', '')).toBeNull();
    // a leg's address is its journey's too
    expect(journeyInAddress('/travel/2025-xian/3', '')).toBe('2025-xian');
    expect(journeyInAddress('/travel/2025-xian/3/', '')).toBe('2025-xian');
  });

  it("still opens an older link's hash", () => {
    expect(journeyInAddress('/travel', '#2025-xian')).toBe('2025-xian');
    expect(journeyInAddress('/travel', '#')).toBeNull();
    // the path wins over a hash
    expect(journeyInAddress('/travel/2024-home', '#2025-xian')).toBe(
      '2024-home'
    );
  });

  it('takes the base path off first', () => {
    expect(journeyInAddress('/tracks/travel/2025-xian', '', '/tracks')).toBe(
      '2025-xian'
    );
    expect(journeyInAddress('/tracks/travel', '#2025-xian', '/tracks')).toBe(
      '2025-xian'
    );
  });

  it('names nothing for a broken or foreign address', () => {
    expect(journeyInAddress('/travel/%', '')).toBeNull();
    expect(journeyInAddress('/summary', '#2025-xian')).toBeNull();
    expect(journeyInAddress('/travel/a/b', '')).toBeNull();
    expect(journeyInAddress('/travel/a/0', '')).toBeNull();
    expect(journeyInAddress('/travel/a/1/2', '')).toBeNull();
  });
});

describe('legInAddress', () => {
  it('reads the leg, counted from 1, from the path', () => {
    expect(legInAddress('/travel/2025-xian/3')).toBe(3);
    expect(legInAddress('/travel/2025-xian/12/')).toBe(12);
    expect(legInAddress('/tracks/travel/2025-xian/3', '/tracks')).toBe(3);
  });

  it('names none for a journey alone or a number that is not one', () => {
    expect(legInAddress('/travel/2025-xian')).toBeNull();
    expect(legInAddress('/travel')).toBeNull();
    expect(legInAddress('/travel/2025-xian/0')).toBeNull();
    expect(legInAddress('/travel/2025-xian/03')).toBeNull();
    expect(legInAddress('/travel/2025-xian/x')).toBeNull();
  });
});

describe('isTravelPath', () => {
  it('is the page with a journey or without, and nothing else', () => {
    expect(isTravelPath('/travel')).toBe(true);
    expect(isTravelPath('/travel/')).toBe(true);
    expect(isTravelPath('/travel/2025-xian')).toBe(true);
    expect(isTravelPath('/travel/2025-xian/3')).toBe(true);
    expect(isTravelPath('/tracks/travel/2025-xian', '/tracks')).toBe(true);
    expect(isTravelPath('/summary')).toBe(false);
    expect(isTravelPath('/')).toBe(false);
    expect(isTravelPath('/travels')).toBe(false);
    expect(isTravelPath('/travel/a/b')).toBe(false);
    expect(isTravelPath('/travel/a/0')).toBe(false);
  });
  it("is a year's address too, but never the summary's", () => {
    expect(isTravelPath('/travel/2019')).toBe(true);
    expect(isTravelPath('/travel/all')).toBe(true);
    expect(isTravelPath('/travel/summary')).toBe(false);
    expect(isTravelPath('/travel/summary/')).toBe(false);
    expect(isTravelPath('/travel/summary/2019')).toBe(false);
  });
  it("is the footprint's tab's address too", () => {
    expect(isTravelPath('/travel/fog')).toBe(true);
  });
});

describe('isFogPath', () => {
  it("is the footprint's tab's address alone", () => {
    expect(isFogPath('/travel/fog')).toBe(true);
    expect(isFogPath('/travel/fog/')).toBe(true);
    expect(isFogPath('/tracks/travel/fog', '/tracks')).toBe(true);
    expect(isFogPath('/travel')).toBe(false);
    expect(isFogPath('/travel/fog/2')).toBe(false);
    expect(isFogPath('/travel/2019')).toBe(false);
  });
});

describe('travelPath', () => {
  it('round-trips with journeyInAddress', () => {
    expect(travelPath(null)).toBe('/travel');
    for (const id of ['2025-xian', 'a b', '旅程']) {
      expect(journeyInAddress(travelPath(id), '')).toBe(id);
      expect(journeyInAddress(travelPath(id, 2), '')).toBe(id);
      expect(legInAddress(travelPath(id, 2))).toBe(2);
    }
    expect(travelPath('2025-xian', 3)).toBe('/travel/2025-xian/3');
  });
});
