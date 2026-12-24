import { describe, expect, it } from 'vitest';
import {
  forgetYear,
  isYearPath,
  rememberYear,
  rememberedYear,
  yearInPath,
  yearPath,
} from './rememberYear';

describe('rememberedYear', () => {
  it('is none until a year is picked', () => {
    expect(rememberedYear(['2025', '2024'])).toBe(null);
  });
  it('is the year last picked, on a page that has it', () => {
    rememberYear('2023');
    rememberYear('2024');
    expect(rememberedYear(['2025', '2024'])).toBe('2024');
    expect(rememberedYear(['2026', '2025'])).toBe(null);
  });
  it('is every year on any page', () => {
    rememberYear('Total');
    expect(rememberedYear(['2025'])).toBe('Total');
  });
  it('is none again once forgotten (the logo)', () => {
    rememberYear('2025');
    forgetYear();
    expect(rememberedYear(['2025'])).toBe(null);
  });
});

describe('the year in the address', () => {
  const years = ['2026', '2025', '2019'];
  it("follows the page's path, every year as all", () => {
    expect(yearInPath('/2019', '', years)).toBe('2019');
    expect(yearInPath('/all', '', years)).toBe('Total');
    expect(yearInPath('/travel/2019/', '/travel', years)).toBe('2019');
    expect(yearInPath('/summary/all', '/summary', years)).toBe('Total');
  });
  it('is none for a year the page lacks, or another address', () => {
    expect(yearInPath('/2001', '', years)).toBe(null);
    expect(yearInPath('/', '', years)).toBe(null);
    expect(yearInPath('/travel', '/travel', years)).toBe(null);
    expect(yearInPath('/travel/2019', '', years)).toBe(null);
    expect(yearInPath('/travel/2025-xian', '/travel', years)).toBe(null);
  });
  it("is left out for the page's first year", () => {
    expect(yearPath('', '2026', '2026')).toBe('/');
    expect(yearPath('', '2019', '2026')).toBe('/2019');
    expect(yearPath('', 'Total', '2026')).toBe('/all');
    expect(yearPath('/travel', '2026', '2026')).toBe('/travel');
    expect(yearPath('/travel', 'Total', '2026')).toBe('/travel/all');
    expect(yearPath('/summary', 'Total', 'Total')).toBe('/summary');
    expect(yearPath('/summary', '2019', 'Total')).toBe('/summary/2019');
  });
  it("goes only on the page's own path, not an activity's or a journey's", () => {
    expect(isYearPath('/', '')).toBe(true);
    expect(isYearPath('', '')).toBe(true);
    expect(isYearPath('/2019', '')).toBe(true);
    expect(isYearPath('/travel', '/travel')).toBe(true);
    expect(isYearPath('/travel/all', '/travel')).toBe(true);
    expect(isYearPath('/activities/123', '')).toBe(false);
    expect(isYearPath('/travel/2025-xian', '/travel')).toBe(false);
    expect(isYearPath('/travel/2025-xian/3', '/travel')).toBe(false);
    expect(isYearPath('/foo', '')).toBe(false);
  });
});
