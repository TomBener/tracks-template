import { describe, expect, it } from 'vitest';
import { FOG_UNTIL } from '../fogOfWorld';
import { legsOverFog } from './fog';
import type { Dataset } from './types';

describe('legsOverFog', () => {
  const place = (id: string, province: string) => ({ id, province });
  const leg = (date: string, from: string, to: string) => ({ date, from, to });
  const data = {
    places: {
      成都: place('成都', '四川省'),
      重庆: place('重庆', '重庆市'),
      北京: place('北京', '北京市'),
    },
    legs: [
      leg(FOG_UNTIL, '成都', '重庆'),
      leg(FOG_UNTIL, '重庆', '北京'),
      leg('9999-12-31', '重庆', '成都'),
    ],
  } as unknown as Dataset;

  it('keeps the legs up to FOG_UNTIL between places in the provinces it covers', () => {
    expect(legsOverFog(data, ['四川省', '重庆市'])).toEqual([0]);
    expect(legsOverFog(data, ['四川省', '重庆市', '北京市'])).toEqual([0, 1]);
  });
});
