import { describe, expect, it } from 'vitest';
import type { Streams } from '@/hooks/useStreams';
import type { Coordinate } from '@/utils/utils';
import {
  formatMetric,
  gapProgress,
  gradientStops,
  hideGaps,
  leaveOut,
  mapAxis,
  metricRange,
  metricValues,
  rampColor,
  routeMetrics,
} from './routeMetric';

// a 10 km recording, a sample every 100 m: speeding up, heart rate rising,
// a climb in the middle
const n = 101;
const streams: Streams = {
  time: Array.from({ length: n }, (_, i) => i * 20),
  distance: Array.from({ length: n }, (_, i) => i * 100),
  velocity_smooth: Array.from({ length: n }, (_, i) => 3 + i / 20),
  heartrate: Array.from({ length: n }, (_, i) => 100 + i / 2),
  altitude: Array.from({ length: n }, (_, i) =>
    i > 40 && i < 60 ? 10 + (i - 40) * 5 : 10
  ),
};

describe('routeMetrics', () => {
  it('offers what the watch recorded', () => {
    expect(routeMetrics('Ride', streams)).toEqual([
      'speed',
      'heartrate',
      'grade',
    ]);
  });

  it('leaves out speed for sports that read in neither pace nor speed', () => {
    expect(routeMetrics('Badminton', streams)).toEqual(['heartrate', 'grade']);
  });

  it('offers nothing without a distance along the way', () => {
    expect(routeMetrics('Ride', { ...streams, distance: undefined })).toEqual(
      []
    );
    expect(
      routeMetrics('Ride', { ...streams, distance: new Array(n).fill(0) })
    ).toEqual([]);
  });
});

describe('metricValues', () => {
  // speed 0 for the first half, 10 for the second
  const step = (samples: number): Streams => ({
    time: Array.from({ length: samples }, (_, i) => i),
    velocity_smooth: Array.from({ length: samples }, (_, i) =>
      i < samples / 2 ? 0 : 10
    ),
  });
  const blended = (samples: number) =>
    metricValues('speed', step(samples)).filter((v) => v! > 0 && v! < 10)
      .length / samples;

  it('smooths a denser file over as long a stretch', () => {
    expect(blended(1000)).toBe(blended(500));
  });

  it('keeps the windows of a file of 500 or fewer', () => {
    expect(blended(200) * 200).toBe(8);
  });
});

describe('metricRange', () => {
  it('sets the speed scale by the samples taken while moving', () => {
    // 40 samples standing still, 60 moving at 2 to 3 m/s
    const values = [
      ...Array.from({ length: 40 }, () => 0.1),
      ...Array.from({ length: 60 }, (_, i) => 2 + i / 59),
    ];
    const moving = values.map((v) => (v > 1 ? 1 : 0));
    const [lo, hi] = metricRange('speed', values, moving);
    expect(lo).toBeGreaterThan(1.9);
    expect(hi).toBeLessThanOrEqual(3);
    // heart rate keeps every sample
    expect(metricRange('heartrate', values, moving)[0]).toBeCloseTo(0.1);
  });

  it('spans the middle 90% of the values', () => {
    const values = Array.from({ length: 100 }, (_, i) => i);
    expect(metricRange('speed', values)).toEqual([5, 95]);
  });

  it('keeps a fixed range for grade', () => {
    expect(metricRange('grade', [0, 50])).toEqual([-8, 8]);
  });

  it('never returns an empty range', () => {
    const [lo, hi] = metricRange('heartrate', [120, 120, 120]);
    expect(hi).toBeGreaterThan(lo);
  });
});

describe('gradientStops', () => {
  const values = metricValues('speed', streams);
  const stops = gradientStops(streams, values, metricRange('speed', values), [
    '#000000',
    '#ffffff',
  ])!;
  const progress = stops.filter((_, i) => i % 2 === 0) as number[];

  it('runs from the start of the line to its end', () => {
    expect(progress[0]).toBe(0);
    expect(progress[progress.length - 1]).toBe(1);
  });

  it('rises at every stop, as mapbox requires', () => {
    progress.slice(1).forEach((p, i) => expect(p).toBeGreaterThan(progress[i]));
  });

  it('goes from the slow end of the ramp to the fast end', () => {
    expect(stops[1]).toBe('rgb(0,0,0)');
    expect(stops[stops.length - 1]).toBe('rgb(255,255,255)');
  });

  it('gives up without a distance to place the colours by', () => {
    const flat = { ...streams, distance: new Array(n).fill(5) };
    expect(
      gradientStops(flat, values, [0, 1], ['#000000', '#ffffff'])
    ).toBeNull();
  });

  it('marks the climb uphill on the grade scale', () => {
    const grade = metricValues('grade', streams);
    expect(
      Math.max(...(grade.filter((g) => g !== null) as number[]))
    ).toBeGreaterThan(3);
    expect(grade[5]).toBe(0);
  });
});

describe('rampColor', () => {
  it('mixes between neighbouring colours', () => {
    expect(rampColor(['#000000', '#ffffff'], 0.5)).toBe('rgb(128,128,128)');
    expect(rampColor(['#000000', '#ffffff'], 2)).toBe('rgb(255,255,255)');
  });
});

describe('formatMetric', () => {
  it('writes each metric in its own unit', () => {
    expect(formatMetric('heartrate', 134.4, 'Ride')).toBe('134 bpm');
    expect(formatMetric('grade', 6.2, 'Ride')).toBe('+6%');
    expect(formatMetric('grade', -3.6, 'Ride')).toBe('−4%');
    expect(formatMetric('speed', 5, 'Ride')).toBe('18.0 km/h');
    expect(formatMetric('speed', 1000 / 600, 'Hike')).toBe('10\'00"/km');
  });
});

describe('gapProgress', () => {
  // along the equator: 1 km, a 2 km gap, 1 km
  const route: Coordinate[] = [
    [0, 0],
    [0.009, 0],
    [0.027, 0],
    [0.036, 0],
  ];

  it('places a gap at its share of the route', () => {
    const [[from, to]] = gapProgress(route, [1]);
    expect(from).toBeCloseTo(0.25, 3);
    expect(to).toBeCloseTo(0.75, 3);
  });

  it('has none without gaps, and skips indices past the end', () => {
    expect(gapProgress(route)).toEqual([]);
    expect(gapProgress(route, [3, 7])).toEqual([]);
  });
});

describe('hideGaps', () => {
  const stops = [0, '#000', 0.5, '#111', 1, '#222'];

  it('leaves the stops alone without gaps', () => {
    expect(hideGaps(stops, [])).toBe(stops);
  });

  it('makes the gap see-through and keeps the stops rising', () => {
    const out = hideGaps(stops, [[0.25, 0.75]]);
    const at = out.filter((_, i) => i % 2 === 0) as number[];
    expect(at.every((p, i) => i === 0 || p > at[i - 1])).toBe(true);
    // the stop inside the gap goes
    expect(at).not.toContain(0.5);
    expect(out.slice(2, 10)).toEqual([
      0.25,
      '#000',
      0.25 + 1e-4,
      'rgba(0, 0, 0, 0)',
      0.75 - 1e-4,
      'rgba(0, 0, 0, 0)',
      0.75,
      '#111',
    ]);
    expect(out.slice(-2)).toEqual([1, '#222']);
  });
});

describe('leaveOut', () => {
  // a sample every 100 m, then a 2 km jump across a gap, then on
  const x = [0, 100, 200, 2200, 2300];

  it('moves the samples after a stretch back by its length', () => {
    const { shown, breaks } = leaveOut(x, [[200, 2200]]);
    expect(shown).toEqual([0, 100, 200, 200, 300]);
    expect([...breaks]).toEqual([3]);
  });

  it('changes nothing without stretches', () => {
    expect(leaveOut(x, []).shown).toEqual(x);
  });
});

describe('mapAxis', () => {
  const x = [0, 100, 200, 2200, 2300];
  const shown = [0, 100, 200, 200, 300];

  it('maps a point on the chart to the recording and back', () => {
    expect(mapAxis(shown, x, 250)).toBe(2250);
    expect(mapAxis(x, shown, 2250)).toBe(250);
    expect(mapAxis(shown, x, 50)).toBe(50);
  });

  it('puts the gap itself at its start on the chart', () => {
    expect(mapAxis(x, shown, 1200)).toBe(200);
    // and the chart's point there before the gap on the recording
    expect(mapAxis(shown, x, 200)).toBe(200);
  });
});
