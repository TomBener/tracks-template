import { useSyncExternalStore } from 'react';

// The point on the open activity's charts, as a fraction (0 to 1) of the way
// along it: the chart in the list and the dot on the map follow it. It is
// the point picked (a click, a tap, a key, a drag, or a flight along the
// route, which goes on from it), or, while a mouse passes over a chart, the
// point under it, which goes when the mouse does and leaves the picked one
// shown again. It changes on every pointer move, so it lives outside React
// state: only the components that show it re-render, not the page.
let picked: number | null = null;
let passing: number | null = null;
const listeners = new Set<() => void>();

const set = (nextPicked: number | null, nextPassing: number | null) => {
  if (nextPicked === picked && nextPassing === passing) return;
  picked = nextPicked;
  passing = nextPassing;
  listeners.forEach((listener) => listener());
};

/** picks a point, or none */
export const setScrub = (value: number | null) => set(value, null);

/** the point under a mouse passing over a chart, or none once it leaves */
export const passScrub = (value: number | null) => set(picked, value);

/** the point picked, not one a mouse passes */
export const pickedScrub = () => picked;

const subscribe = (listener: () => void) => {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
};

export const useScrub = () =>
  useSyncExternalStore(subscribe, () => passing ?? picked);
