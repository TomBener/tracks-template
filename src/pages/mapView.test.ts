import { describe, expect, it } from 'vitest';
import { activity } from '@/test/activity';
import {
  ALL,
  MapView,
  captionForView,
  nextReveal,
  nextView,
  openActivityId,
} from './mapView';

const day: MapView = { kind: 'day', day: '2026-05-01', activityId: null };
const spot: MapView = { kind: 'spot', ids: [1, 2, 3], activityId: null };
const spotOpen: MapView = { kind: 'spot', ids: [1, 2, 3], activityId: 2 };
const one: MapView = { kind: 'activity', activityId: 7 };

describe('a row in the list', () => {
  it('opens its activity, and closes it on a second tap', () => {
    const opened = nextView(ALL, { type: 'tapRow', activityId: 7 });
    expect(opened).toEqual(one);
    expect(nextView(opened, { type: 'tapRow', activityId: 7 })).toBe(ALL);
  });

  it('opened among the routes through a spot, keeps the spot', () => {
    expect(nextView(spot, { type: 'tapRow', activityId: 2 })).toEqual(spotOpen);
    // a second tap goes back to the spot, with the same routes
    const back = nextView(spotOpen, { type: 'tapRow', activityId: 2 });
    expect(back).toEqual(spot);
    expect(back.kind === 'spot' && back.ids).toBe(
      spotOpen.kind === 'spot' && spotOpen.ids
    );
  });

  it('leaves a day picked on the calendar', () => {
    expect(nextView(day, { type: 'tapRow', activityId: 7 })).toEqual(one);
  });
});

describe('a day on the calendar', () => {
  it('with one activity opens it', () => {
    expect(
      nextView(ALL, { type: 'pickDay', day: '2026-05-01', activityIds: [7] })
    ).toEqual({ kind: 'day', day: '2026-05-01', activityId: 7 });
  });

  it('with several shows them all, none open', () => {
    expect(
      nextView(one, { type: 'pickDay', day: '2026-05-01', activityIds: [7, 8] })
    ).toEqual(day);
  });

  it('picked again closes it', () => {
    const picked = { ...day, activityId: 7 };
    expect(
      nextView(picked, { type: 'pickDay', day: '2026-05-01', activityIds: [7] })
    ).toBe(ALL);
  });

  it('without activities changes nothing', () => {
    expect(
      nextView(one, { type: 'pickDay', day: '2026-05-02', activityIds: [] })
    ).toBe(one);
  });

  it('leaves the routes through a spot', () => {
    expect(
      nextView(spotOpen, {
        type: 'pickDay',
        day: '2026-05-01',
        activityIds: [7, 8],
      })
    ).toEqual(day);
  });
});

describe('a click on the map', () => {
  it('on several routes shows the routes through the spot', () => {
    expect(nextView(day, { type: 'pickSpot', activityIds: [1, 2, 3] })).toEqual(
      spot
    );
  });

  it('on one route opens it, among the spot routes too', () => {
    expect(nextView(ALL, { type: 'openRoute', activityId: 7 })).toEqual(one);
    expect(nextView(day, { type: 'openRoute', activityId: 7 })).toEqual(one);
    expect(nextView(spot, { type: 'openRoute', activityId: 2 })).toEqual(
      spotOpen
    );
  });

  it('on the open route changes nothing', () => {
    expect(nextView(one, { type: 'openRoute', activityId: 7 })).toBe(one);
  });
});

describe('the close button', () => {
  it('goes back to the spot from one of its activities', () => {
    expect(nextView(spotOpen, { type: 'close' })).toEqual(spot);
  });

  it('otherwise goes back to all', () => {
    for (const view of [spot, day, one, { ...day, activityId: 7 }]) {
      expect(nextView(view, { type: 'close' })).toBe(ALL);
    }
  });
});

describe('Back / Forward', () => {
  const to = (activityId: number | null, onDay: string | null = null) =>
    ({ type: 'address', activityId, day: onDay }) as const;

  it('to no activity closes the open one, back to its spot', () => {
    expect(nextView(one, to(null))).toBe(ALL);
    expect(nextView({ ...day, activityId: 7 }, to(null))).toBe(ALL);
    expect(nextView(spotOpen, to(null))).toEqual(spot);
    expect(nextView(spot, to(null))).toBe(spot);
    expect(nextView(ALL, to(null))).toBe(ALL);
  });

  it('to an activity opens it', () => {
    expect(nextView(ALL, to(7, '2026-05-01'))).toEqual(one);
    expect(nextView(one, to(8))).toEqual({ kind: 'activity', activityId: 8 });
  });

  it('to the open activity changes nothing', () => {
    expect(nextView(one, to(7))).toBe(one);
  });

  it('keeps the spot or the day the activity belongs to', () => {
    expect(nextView(spot, to(2))).toEqual(spotOpen);
    expect(nextView(spot, to(9))).toEqual({ kind: 'activity', activityId: 9 });
    expect(nextView(day, to(8, '2026-05-01'))).toEqual({
      ...day,
      activityId: 8,
    });
    expect(nextView(day, to(8, '2026-06-01'))).toEqual({
      kind: 'activity',
      activityId: 8,
    });
  });
});

describe('a new filter', () => {
  it('shows all of its routes', () => {
    for (const view of [ALL, day, spotOpen, one]) {
      expect(nextView(view, { type: 'newFilter' })).toBe(ALL);
    }
  });

  it("switched to the open activity's year keeps only the activity", () => {
    expect(nextView(spotOpen, { type: 'yearOfOpen' })).toEqual({
      kind: 'activity',
      activityId: 2,
    });
    expect(nextView(day, { type: 'yearOfOpen' })).toBe(ALL);
    expect(nextView(one, { type: 'yearOfOpen' })).toEqual(one);
  });
});

describe('openActivityId', () => {
  it('is the activity open, if any', () => {
    expect(openActivityId(ALL)).toBe(null);
    expect(openActivityId(day)).toBe(null);
    expect(openActivityId(spotOpen)).toBe(2);
    expect(openActivityId(one)).toBe(7);
  });
});

describe('captionForView', () => {
  const sample = activity({
    activity_id: 7,
    name: '西湖',
    distance: 12345,
    start_date_local: '2026-05-01 09:00:00',
  });
  const activityById = (id: number) => (id === 7 ? sample : undefined);
  const filter = { year: '2026', type: null, city: null };

  it('names the open activity, its day and its distance', () => {
    expect(captionForView(one, filter, activityById)).toBe(
      '西湖 2026-05-01 12.3 km'
    );
    expect(
      captionForView({ ...spotOpen, activityId: 7 }, filter, activityById)
    ).toContain('西湖');
  });

  it('names the day, the spot or the filter otherwise', () => {
    expect(captionForView(day, filter, activityById)).toBe('2026-05-01 轨迹');
    expect(captionForView(spot, filter, activityById)).toBe(
      '经过此处的 3 条轨迹'
    );
    expect(captionForView(ALL, filter, activityById)).toBe('2026 轨迹');
    expect(
      captionForView(
        ALL,
        { year: 'Total', type: null, city: null },
        activityById
      )
    ).toBe('全部轨迹');
  });
});

describe('nextReveal', () => {
  const smooth = { activityId: 7, reveal: 'smooth' } as const;

  it("is the move's own request for the activity it opened", () => {
    expect(
      nextReveal(null, one, {
        type: 'openRoute',
        activityId: 7,
        reveal: 'smooth',
      })
    ).toEqual(smooth);
    expect(
      nextReveal(null, one, {
        type: 'address',
        activityId: 7,
        day: null,
        reveal: 'instant',
      })
    ).toEqual({ activityId: 7, reveal: 'instant' });
  });

  it('stays while the same activity stays open', () => {
    expect(nextReveal(smooth, one, { type: 'yearOfOpen' })).toBe(smooth);
  });

  it('goes with a move to another activity, or to none', () => {
    const other: MapView = { kind: 'activity', activityId: 8 };
    expect(nextReveal(smooth, other, { type: 'tapRow', activityId: 8 })).toBe(
      null
    );
    expect(nextReveal(smooth, ALL, { type: 'close' })).toBe(null);
    expect(
      nextReveal(smooth, ALL, {
        type: 'address',
        activityId: null,
        day: null,
        reveal: 'smooth',
      })
    ).toBe(null);
  });
});
