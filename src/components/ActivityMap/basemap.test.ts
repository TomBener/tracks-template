import type { Style } from 'mapbox-gl';
import type { MapboxMap } from 'react-map-gl';
import { describe, expect, it } from 'vitest';
import { MAP_TILE_STYLE_DARK, MAP_TILE_STYLE_LIGHT } from '@/utils/const';
import {
  COUNTRY_BORDERS,
  HIDDEN,
  fetchStyle,
  styleFor,
  styleNameFor,
  tuneBasemap,
} from './basemap';

describe('the style shown', () => {
  it("is the theme's own without the satellite imagery", () => {
    expect(styleNameFor(false, false)).toBe(MAP_TILE_STYLE_LIGHT);
    expect(styleNameFor(true, false)).toBe(MAP_TILE_STYLE_DARK);
  });

  it('is the light one under the imagery, in both themes', () => {
    expect(styleNameFor(false, true)).toBe(MAP_TILE_STYLE_LIGHT);
    expect(styleNameFor(true, true)).toBe(MAP_TILE_STYLE_LIGHT);
  });
});

// the styles come over the network: more than vitest's 5 s, at times
const FETCHED = 60_000;

type Layer = {
  id: string;
  'source-layer'?: string;
  filter?: unknown;
  layout?: Record<string, unknown>;
};

// Carto's styles as they are on line, tuned as the maps tune them: by a
// border, only the boundary tiles' lines (ChinaBoundaries.tsx). Run only
// with CARTO_STYLES set, as the boundaries workflow does each month before
// it moves the site onto new tiles: a style that has changed its layers
// stops it here, before the maps show a line of Carto's by a border, or
// none at all (the tiles' lines take Carto's line styles).
describe.runIf(process.env.CARTO_STYLES)("Carto's styles", () => {
  // a map of a style's layers that keeps what is set on them
  const mapOf = (style: Style) => {
    const layers = new Map(
      (style.layers as unknown as Layer[]).map((l) => [
        l.id,
        { ...l, layout: { ...l.layout } },
      ])
    );
    const layer = (id: string) => layers.get(id)!;
    return {
      getStyle: () => ({ ...style, layers: [...layers.values()] }),
      getLayer: (id: string) => layers.get(id),
      getFilter: (id: string) => layers.get(id)?.filter,
      setFilter: (id: string, filter: unknown) => {
        layer(id).filter = filter;
      },
      setLayoutProperty: (id: string, key: string, value: unknown) => {
        layer(id).layout[key] = value;
      },
      setPaintProperty: () => {},
      setLayerZoomRange: () => {},
    } as unknown as MapboxMap;
  };

  it.each([
    [MAP_TILE_STYLE_LIGHT, false],
    [MAP_TILE_STYLE_DARK, true],
  ])(
    '%s: no line or edge of its own by a border',
    async (name, dark) => {
      const style = await fetchStyle(styleFor(name));
      const map = mapOf(style);
      tuneBasemap(map, dark);
      const layers = map.getStyle().layers as unknown as Layer[];
      const shown = layers.filter((l) => l.layout?.visibility !== 'none');
      // its lines: the country lines hidden, which the tiles' lines copy, and
      // the province and county lines, which basemap.ts filters
      expect(
        layers
          .filter((l) => l['source-layer'] === 'boundaries')
          .map((l) => l.id)
          .sort()
      ).toEqual(
        [...COUNTRY_BORDERS, 'boundary_county', 'boundary_state'].sort()
      );
      expect(shown.filter((l) => COUNTRY_BORDERS.includes(l.id))).toEqual([]);
      // nature reserves and national parks, hidden
      for (const id of HIDDEN) expect(map.getLayer(id), id).toBeDefined();
      expect(
        shown.filter((l) =>
          /nature_reserve|national_park/.test(JSON.stringify(l.filter))
        )
      ).toEqual([]);
    },
    FETCHED
  );
});
