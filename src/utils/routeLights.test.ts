import { describe, expect, it } from 'vitest';
import { routeLights } from './routeLights';

describe('routeLights', () => {
  it('counts a route once in each cell it went through', () => {
    const lights = routeLights([
      [
        [104.01, 30.61],
        [104.02, 30.62],
        [104.03, 30.63],
      ],
    ]);
    expect(lights).toHaveLength(1);
    expect(lights[0][2]).toBe(1);
  });

  it('puts the light where the routes in the cell are on average', () => {
    const [light, ...rest] = routeLights([
      [[104.02, 30.62]],
      [[104.04, 30.64]],
    ]);
    expect(rest).toHaveLength(0);
    expect(light.slice(0, 3)).toEqual([104.03, 30.63, 2]);
  });

  it('gives a cell the same key whatever routes went through it', () => {
    const [a] = routeLights([[[121.41, 31.21]]]);
    const [b] = routeLights([[[121.49, 31.29]]]);
    const [c] = routeLights([[[121.51, 31.21]]]);
    expect(a[3]).toBe(b[3]);
    expect(c[3]).not.toBe(a[3]);
  });

  it('tells apart cells on either side of the equator and the meridian', () => {
    const keys = routeLights([
      [[0.05, 0.05]],
      [[-0.05, 0.05]],
      [[0.05, -0.05]],
      [[-0.05, -0.05]],
    ]).map((light) => light[3]);
    expect(new Set(keys).size).toBe(4);
  });
});
