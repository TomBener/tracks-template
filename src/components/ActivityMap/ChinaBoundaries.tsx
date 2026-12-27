import { useEffect, useState } from 'react';
import type { Expression, Style } from 'mapbox-gl';
import { Layer, Source, useMap } from 'react-map-gl';
import tiles from '@/static/boundaries/tiles.json';
import { fetchStyle, styleFor } from './basemap';
import { holdCoarserTiles } from './coarserTiles';

// China, its provinces and cities, and every country's border, from
// OpenStreetMap as vector tiles (scripts/boundaries/, served by
// workers/boundaries), China as China's maps have it (DataV's line on the
// disputed stretches): both maps light what was visited from them, the
// countries abroad too, and draw from them, in the basemap's own style,
// every country's border, whose lines the basemap hides (basemap.ts), and
// the province lines it leaves out round 香港 and 澳门 and by the disputed
// places. China's border is its lit outline itself, and a country's abroad
// comes with its shape, so a lit edge and its border meet at every zoom
// (scripts/boundaries/scan.py checks each build). The US is lit state by
// state, as China by province, its states' lines the basemap's.

type LineStyle = {
  paint: Record<string, unknown>;
  layout: Record<string, unknown>;
  minzoom?: number;
  maxzoom?: number;
};
type Lines = {
  province: LineStyle;
  outline: LineStyle;
  inner: LineStyle;
  // the basemap's layer just above its border lines
  before?: string;
};

// A colour, opacity or width set at once on a theme switch, as the basemap
// changes (paintAtOnce in basemap.ts), not faded over 300 ms.
const atOnce = (paint: Record<string, unknown>) => {
  const out = { ...paint };
  for (const key of Object.keys(paint))
    if (/-(color|opacity|width)$/.test(key))
      out[`${key}-transition`] = { duration: 0, delay: 0 };
  return out;
};

/** The basemap's border and province lines in a theme's style. */
const linesFrom = (style: Style): Lines | null => {
  const layers = style.layers as unknown as ({ id: string } & LineStyle)[];
  const of = (id: string): LineStyle | null => {
    const layer = layers.find((l) => l.id === id);
    return layer
      ? {
          paint: atOnce(layer.paint ?? {}),
          layout: layer.layout ?? {},
          minzoom: layer.minzoom,
          maxzoom: layer.maxzoom,
        }
      : null;
  };
  const province = of('boundary_state');
  const outline = of('boundary_country_outline');
  const inner = of('boundary_country_inner');
  if (!province || !outline || !inner) return null;
  const at = layers.findIndex((l) => l.id === 'boundary_country_inner');
  return { province, outline, inner, before: layers[at + 1]?.id };
};

const SOURCE = 'china-boundaries';

const zooms = ({ minzoom, maxzoom }: LineStyle, least = 0) => ({
  minzoom: Math.max(least, minzoom ?? 0),
  ...(maxzoom === undefined ? {} : { maxzoom }),
});

/** What the map lights, by the tiles' ids (src/utils/boundaries.ts). */
export type ChinaLit = {
  /** the countries abroad, by their ISO codes or Chinese names
   * (src/static/boundaries/countries.json) */
  countries: string[];
  /** the US's states, by their codes (src/static/boundaries/states.json):
   * a country with a state lit is faint all over, as China is, and its
   * states lit as a country is */
  states: string[];
  china: boolean;
  provinces: string[];
  cities: string[];
  /** pieces of 兵团 land, lit with the city round them (their host), and
   * 深汕特别合作区, which has none: lit when a place visited lies in one */
  pieces: string[];
};

export default function ChinaBoundaries({
  theme,
  styleLoads,
  under,
  lit,
  color,
  opacity,
  fillsUntil,
  cityEdges,
}: {
  /** the basemap's theme, whose line styles the lines take */
  theme: string;
  /** changes with each style the map loads */
  styleLoads: number | boolean;
  /** the basemap's layer the fills go under (its water) */
  under?: string;
  lit: ChinaLit;
  color: string;
  opacity: {
    countries: unknown;
    china: unknown;
    provinces: unknown;
    cities: unknown;
  };
  /** the zooms the fills end at: the countries, states and provinces, and
   * the cities with their edges */
  fillsUntil?: { regions: number; cities: number };
  /** a line round each city lit, from a zoom on, as the basemap's province
   * lines but finer: none if not given */
  cityEdges?: {
    opacity: unknown;
    from: number;
    /** in place of the province lines' colour */
    color?: string;
  };
}) {
  const { current: map } = useMap();
  const [lines, setLines] = useState<Lines | null>(null);
  useEffect(() => {
    let stale = false;
    fetchStyle(styleFor(theme)).then(
      (style) => {
        if (!stale) setLines(linesFrom(style));
      },
      () => {} // no lines of China's own, then: the basemap's stay hidden
    );
    return () => {
      stale = true;
    };
  }, [theme]);
  // what is lit stays lit while the camera moves: the tiles coming into
  // view are drawn from coarser ones until they have loaded. Those are
  // asked for once the map has first drawn, so it opens no later for them.
  useEffect(() => {
    const m = map?.getMap();
    if (!m) return;
    let drawn = false;
    const hold = () => {
      if (drawn) holdCoarserTiles(m, SOURCE);
    };
    const first = () => {
      drawn = true;
      hold();
    };
    if (m.loaded()) first();
    else m.once('idle', first);
    m.on('sourcedata', hold);
    return () => {
      m.off('idle', first);
      m.off('sourcedata', hold);
    };
  }, [map]);
  // just above the basemap's border lines, once its style is up
  const before =
    styleLoads && lines?.before && map?.getMap().getLayer(lines.before)
      ? lines.before
      : undefined;
  const fill = (value: unknown) => ({
    'fill-color': color,
    // no edge smoothing: where two lit shapes meet, both smoothed edges
    // would show as a bright seam
    'fill-antialias': false,
    'fill-opacity': value as Expression,
  });
  const until = fillsUntil ? { maxzoom: fillsUntil.regions } : {};
  const citiesUntil = fillsUntil ? { maxzoom: fillsUntil.cities } : {};
  const countryLit: Expression = [
    'any',
    ['in', ['get', 'iso'], ['literal', lit.countries]],
    ['in', ['get', 'name'], ['literal', lit.countries]],
  ];
  // the countries lit state by state: those of the states lit
  const byState: Expression = [
    'in',
    ['get', 'iso'],
    ['literal', [...new Set(lit.states.map((code) => code.split('-')[0]))]],
  ];
  const citiesLit: Expression = [
    'all',
    ['==', ['get', 'level'], 5],
    [
      'any',
      // a city, but not its pieces of 兵团 land, nor 深圳 its 深汕
      [
        'all',
        ['!', ['has', 'piece']],
        ['in', ['get', 'osm'], ['literal', lit.cities]],
      ],
      ['in', ['coalesce', ['get', 'piece'], ''], ['literal', lit.pieces]],
      ['in', ['coalesce', ['get', 'host'], ''], ['literal', lit.cities]],
    ],
  ];

  return (
    <Source
      id={SOURCE}
      type="vector"
      tiles={[tiles.tiles]}
      maxzoom={tiles.maxzoom}
      // the borders abroad and the countries lit, OpenStreetMap's as
      // Overture gives them (scripts/boundaries/world.py)
      attribution="© Overture Maps Foundation"
    >
      <Layer
        id="lit-countries"
        type="fill"
        source-layer="regions"
        beforeId={under}
        filter={[
          'all',
          ['==', ['get', 'level'], 0],
          countryLit,
          ['!', byState],
        ]}
        paint={fill(opacity.countries)}
        {...until}
      />
      {/* a country lit state by state, faint as China, and its states lit
          as a country */}
      <Layer
        id="lit-country-states"
        type="fill"
        source-layer="regions"
        beforeId={under}
        filter={['all', ['==', ['get', 'level'], 0], countryLit, byState]}
        paint={fill(opacity.china)}
        {...until}
      />
      <Layer
        id="lit-states"
        type="fill"
        source-layer="regions"
        beforeId={under}
        filter={[
          'all',
          ['==', ['get', 'level'], 1],
          ['in', ['get', 'iso'], ['literal', lit.states]],
        ]}
        paint={fill(opacity.countries)}
        {...until}
      />
      <Layer
        id="china-country"
        type="fill"
        source-layer="regions"
        beforeId={under}
        filter={['==', ['get', 'level'], lit.china ? 2 : -1]}
        paint={fill(opacity.china)}
        {...until}
      />
      <Layer
        id="china-provinces"
        type="fill"
        source-layer="regions"
        beforeId={under}
        filter={[
          'all',
          ['==', ['get', 'level'], 4],
          ['in', ['get', 'osm'], ['literal', lit.provinces]],
        ]}
        paint={fill(opacity.provinces)}
        {...until}
      />
      <Layer
        id="china-cities"
        type="fill"
        source-layer="regions"
        beforeId={under}
        filter={citiesLit}
        paint={fill(opacity.cities)}
        {...citiesUntil}
      />
      {/* under the water as the fills, so the edge of a city by the sea
          runs along its coast, not out to sea; round the 兵团 land a host
          city's shape leaves out, it draws a line inside the city */}
      {cityEdges && lines && (
        <Layer
          id="china-city-edges"
          type="line"
          source-layer="regions"
          beforeId={under}
          filter={citiesLit}
          paint={{
            'line-color': (cityEdges.color ??
              lines.province.paint['line-color']) as never,
            'line-dasharray': lines.province.paint['line-dasharray'] as never,
            // the province lines are 0.8 to 1 px wide at these zooms
            'line-width': 0.6,
            'line-opacity': cityEdges.opacity as Expression,
          }}
          layout={lines.province.layout as never}
          minzoom={cityEdges.from}
          {...citiesUntil}
        />
      )}
      {lines && (
        <Layer
          id="china-province-lines"
          type="line"
          source-layer="lines"
          // from zoom 6, as the basemap's own
          {...zooms(lines.province, 6)}
          beforeId={before}
          filter={[
            'all',
            ['==', ['get', 'level'], 4],
            ['any', ['has', 'hkmo'], ['has', 'claimed']],
          ]}
          paint={lines.province.paint as never}
          layout={lines.province.layout as never}
        />
      )}
      {lines && (
        <Layer
          id="china-border-outline"
          type="line"
          source-layer="lines"
          {...zooms(lines.outline)}
          beforeId={before}
          filter={['==', ['get', 'level'], 2]}
          paint={lines.outline.paint as never}
          layout={lines.outline.layout as never}
        />
      )}
      {lines && (
        <Layer
          id="china-border"
          type="line"
          source-layer="lines"
          {...zooms(lines.inner)}
          beforeId={before}
          filter={['==', ['get', 'level'], 2]}
          paint={lines.inner.paint as never}
          layout={lines.inner.layout as never}
        />
      )}
    </Source>
  );
}
