import { type RefObject, useCallback, useLayoutEffect, useRef } from 'react';
import type { Map as MapboxMap } from 'mapbox-gl';

// The pages cross-fade (react-router's viewTransition on the header's
// links, src/styles/index.css). A map page builds its map afresh, which
// draws nothing for a moment: faded in at once, the map is blank, then its
// tiles and lines pop in, a flicker at every switch between 运动 and 旅程.
// So the map holds the fade, the old page still on screen, until it has
// drawn, or for a second at most.
//
// A page opened directly has no fade to hold, and its map showed the
// basemap a moment before the borders and lit regions, whose tiles come
// from another host (ChinaBoundaries.tsx). So the map also stays out of
// sight until it has drawn, for a second at most, and then shows whole.

const LONGEST = 1000; // ms
// a fade further on than this when the map comes is left to run: rewound,
// the old page would come back
const LATE = 50; // ms

/** Pauses the cross-fade under way, if there is one, at its start: the old
 * page on screen. The function given back lets it go on. */
const holdFade = (): (() => void) => {
  let held: Animation[] = [];
  let done = false;
  let frame = 0;
  const pause = () => {
    if (done) return;
    held = document.getAnimations().filter((a) => {
      const { effect } = a;
      return (
        effect instanceof KeyframeEffect &&
        !!effect.pseudoElement?.startsWith('::view-transition')
      );
    });
    if (held.some((a) => Number(a.currentTime ?? 0) > LATE)) {
      held = [];
      return;
    }
    held.forEach((a) => {
      a.pause();
      a.currentTime = 0;
    });
  };
  // the fade starts once the page's update is in, and the map mounts inside
  // it (a layout effect, below): paused as it starts
  const active = (
    document as Document & { activeViewTransition?: ViewTransition | null }
  ).activeViewTransition;
  if (active) active.ready.then(pause, () => {});
  // or, in a browser without activeViewTransition, from the frame after
  // the update, and from the start again
  else
    frame = requestAnimationFrame(() => {
      frame = requestAnimationFrame(pause);
    });
  const release = () => {
    if (done) return;
    done = true;
    cancelAnimationFrame(frame);
    clearTimeout(timer);
    held.forEach((a) => a.play());
  };
  const timer = setTimeout(release, LONGEST);
  return release;
};

// the hold a map page's loading state began while its code came in, for
// the page's map to take over
let waiting: (() => void) | null = null;

/** In a map page's loading state: holds the fade until the page's map has
 * drawn (useHoldPageFade), so it doesn't fade to an empty map. */
export function useHoldPageFadeWhileLoading() {
  useLayoutEffect(() => {
    waiting?.();
    waiting = holdFade();
  }, []);
}

/** Holds the pages' cross-fade while this map draws, and keeps the element
 * the map is in (`sight`) out of sight till then. Give the map to the
 * function it returns as soon as it is there. */
export function useHoldPageFade(sight: RefObject<HTMLElement | null>) {
  const release = useRef<(() => void) | null>(null);
  const watched = useRef<MapboxMap | null>(null);
  // in the page's update, before the fade starts and the map's first frame;
  // or the hold the page's loading state began
  useLayoutEffect(() => {
    const fade = waiting ?? holdFade();
    waiting = null;
    const element = sight.current;
    element?.style.setProperty('visibility', 'hidden');
    let done = false;
    const show = () => {
      if (done) return;
      done = true;
      clearTimeout(timer);
      element?.style.removeProperty('visibility');
      fade();
    };
    const timer = setTimeout(show, LONGEST);
    release.current = show;
    return show;
  }, [sight]);
  return useCallback((map: MapboxMap | null | undefined) => {
    if (!map || watched.current === map) return;
    watched.current = map;
    // the first frame from now in which the map has all it needs, its
    // style, its sources and the tiles in view: mapbox's own test for its
    // load event. Given the map as it loads, that is the load; given it in
    // the load event, as the travel map does, the changes made there (its
    // labels in Chinese) are drawn too.
    const onRender = () => {
      if (!map.loaded()) return;
      map.off('render', onRender);
      release.current?.();
    };
    map.on('render', onRender);
    map.triggerRepaint();
  }, []);
}
