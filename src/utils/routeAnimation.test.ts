import { afterEach, describe, expect, it, vi } from 'vitest';
import { RouteAnimator } from './routeAnimation';
import type { Coordinate } from './utils';

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('RouteAnimator', () => {
  it('draws a little further on every frame, then the whole route', () => {
    const frames: FrameRequestCallback[] = [];
    vi.stubGlobal('requestAnimationFrame', (callback: FrameRequestCallback) =>
      frames.push(callback)
    );
    vi.stubGlobal('cancelAnimationFrame', () => {});
    // about 2 km east along the equator, its points far apart
    const route: Coordinate[] = [
      [0, 0],
      [0.001, 0],
      [0.018, 0],
    ];
    const ends: number[] = [];
    let done = false;
    new RouteAnimator(
      route,
      (shown) => ends.push(shown[shown.length - 1][0]),
      () => {
        done = true;
      }
    ).start();
    // frames 60 a second from now
    const now = performance.now();
    let ran = 0;
    for (let frame = 0; frames.length > 0 && frame < 1000; frame++) {
      frames.shift()!(now + (frame * 1000) / 60);
      ran++;
    }
    expect(done).toBe(true);
    // one update for the start, then one for every frame
    expect(ends).toHaveLength(ran + 1);
    // after the first frame each one moves on, the long stretch included
    const moves = ends.slice(2).map((x, i) => x - ends[i + 1]);
    expect(moves.every((move) => move > 0)).toBe(true);
    expect(ends[ends.length - 1]).toBe(0.018);
  });
});
