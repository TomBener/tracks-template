import { memo, useEffect, useMemo } from 'react';
import { Layer, Source, useMap } from 'react-map-gl';
import { SATELLITE_IMAGERY, SATELLITE_LAYER, satelliteBefore } from './basemap';

/**
 * The satellite imagery, under the basemap, on the map page. It goes in
 * once the style has loaded (`styleLoads`), so it has a place under the
 * basemap's layers, and goes out whole when turned off: a source kept
 * keeps its tiles, which shown again come without a word, and the basemap
 * would wait for them (revealImagery in basemap.ts). The browser still
 * has them. Hidden with the rest of the basemap when the map's lights are
 * off (`visible`). `onFail` when none comes at all: its address refused
 * (403: the token's URL restrictions don't list the site) or no network.
 */
const SatelliteImagery = memo(function SatelliteImagery({
  show,
  styleLoads,
  visible = true,
  onFail,
}: {
  show: boolean;
  styleLoads: number;
  visible?: boolean;
  onFail?: () => void;
}) {
  const { current: map } = useMap();
  // an error before the first image (the source's own, or its tiles'):
  // none is coming. One tile failing later leaves the rest.
  useEffect(() => {
    const m = map?.getMap();
    if (!show || !m || !onFail) return;
    const onError = (e: { sourceId?: string }) => {
      if (e.sourceId !== SATELLITE_LAYER) return;
      stop();
      onFail();
    };
    const onData = (e: { sourceId?: string; tile?: unknown }) => {
      if (e.sourceId === SATELLITE_LAYER && e.tile) stop();
    };
    const stop = () => {
      m.off('error', onError);
      m.off('sourcedata', onData);
    };
    m.on('error', onError);
    m.on('sourcedata', onData);
    return stop;
  }, [show, map, onFail]);
  // read once a style load, not at every frame the map moves: getStyle
  // copies the whole style
  const before = useMemo(
    () => (styleLoads ? satelliteBefore(map?.getMap()) : undefined),
    [styleLoads, map]
  );
  if (!show || !before) return null;
  return (
    <Source
      id={SATELLITE_LAYER}
      type="raster"
      tileSize={256}
      maxzoom={19}
      {...SATELLITE_IMAGERY}
    >
      <Layer
        id={SATELLITE_LAYER}
        type="raster"
        beforeId={before}
        layout={{ visibility: visible ? 'visible' : 'none' }}
      />
    </Source>
  );
});

export default SatelliteImagery;
