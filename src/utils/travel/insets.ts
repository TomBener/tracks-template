import type { Insets } from './camera';

/**
 * The panel's right edge, over the map on a wide screen; 0 on a phone,
 * where the panel is under the map. Found by its id: the map measures it
 * before the page's own refs are set. The map page's panel is laid out the
 * same, so there it is the travel page's too (prefetchTiles.ts).
 */
export const panelRight = () => {
  const panel = document.getElementById('map-panel');
  return panel &&
    getComputedStyle(panel).position === 'absolute' &&
    !document.fullscreenElement
    ? panel.offsetLeft + panel.offsetWidth
    : 0;
};

/** What covers the travel map: the panel beside it on a wide screen, the
 * caption along the top, the buttons down the right, the attribution at
 * the foot. The map's caption and the attribution start at the panel's
 * edge. */
export const mapInsets = (): Insets => ({
  top: 56,
  right: 60,
  bottom: 28,
  left: panelRight() + 12,
});
