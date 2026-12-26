import { createHash } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import process from 'node:process';
import zlib from 'node:zlib';
import { defineConfig, type Plugin } from 'vite';
import react from '@vitejs/plugin-react';
import svgr from 'vite-plugin-svgr';
import tailwindcss from '@tailwindcss/vite';
import polyline from '@mapbox/polyline';
import {
  litOf,
  locator,
  stateLocator,
  type States,
  type Units,
} from './src/utils/boundaries.ts';
import {
  MAX_ZOOM,
  type FogData,
  type FogPixels,
  areaByRegion,
  cellTiles,
  encodeTile,
  readTile,
  summarize,
  tileIdFromName,
  tileLines,
} from './src/utils/fogOfWorld.ts';
import { cityDistances } from './src/utils/routeCities.ts';
import { startCities } from './src/utils/startCity.ts';
import { routeLights } from './src/utils/routeLights.ts';
import { searchAddress, shortAddress } from './src/utils/shortAddress.ts';
import { SCOPE_COOKIE } from './src/utils/scope.ts';
import { buildDataset, journeyLinks } from './src/utils/travel/dataset.ts';

// node_modules packages that get a chunk of their own, so a page only
// downloads the big libraries it uses (recharts: /summary, mapbox: /)
const vendorChunks: [string, string[]][] = [
  ['mapbox', ['mapbox-gl', 'react-map-gl', '@mapbox/']],
  // recharts and the packages only it pulls in; check with `pnpm why <pkg>`
  // before adding one, as a package the map page also uses must stay in
  // vendors
  [
    'recharts',
    [
      'recharts',
      'victory-vendor',
      'd3-',
      'internmap',
      'es-toolkit',
      '@reduxjs/toolkit',
      'react-redux',
      'redux',
      'immer',
      'reselect',
      'use-sync-external-store',
      'decimal.js-light',
      'eventemitter3',
      'tiny-invariant',
      'clsx',
      'react-is',
    ],
  ],
];

// The following are known larger packages or packages that can be loaded asynchronously.
const individuallyPackages = ['activities'];

const inPackages = (id: string, pkgs: string[]) =>
  pkgs.some((pkg) => id.includes(`/node_modules/${pkg}`));

// A group takes the modules it matches and everything they import that a
// group of higher priority hasn't taken. vendors goes first, so React and
// the other shared packages stay there rather than following a page's
// chunk.
const chunkGroups = [
  {
    name: 'vendors',
    priority: 3,
    test: (id: string) =>
      id.includes('/node_modules/') &&
      !vendorChunks.some(([, pkgs]) => inPackages(id, pkgs)),
  },
  ...vendorChunks.map(([name, pkgs]) => ({
    name,
    priority: 2,
    test: (id: string) => inPackages(id, pkgs),
  })),
  ...individuallyPackages.map((name) => ({
    name,
    priority: 1,
    test: (id: string) => !id.includes('/node_modules/') && id.includes(name),
  })),
  // the newest year's routes and the URLs of the others: data, which the
  // nightly sync changes, so a code change doesn't send it again
  {
    name: 'routes',
    priority: 1,
    test: (id: string) =>
      id.includes('virtual:routes-') || id.includes('virtual:footprint'),
  },
];

// China's provinces and cities as the maps light them
// (src/utils/boundaries.ts), read again when the file changes
const UNITS_JSON = new URL(
  './src/static/boundaries/units.json',
  import.meta.url
).pathname;
let units: { mtime: number; data: Units } | null = null;
const readUnits = () => {
  const mtime = fs.statSync(UNITS_JSON).mtimeMs;
  if (units?.mtime !== mtime)
    units = { mtime, data: JSON.parse(fs.readFileSync(UNITS_JSON, 'utf8')) };
  return units.data;
};
// and the US's states, once the boundaries workflow has written them
const STATES_JSON = new URL(
  './src/static/boundaries/states.json',
  import.meta.url
).pathname;
let states: { mtime: number; data: States } | null = null;
const readStates = (): States | null => {
  if (!fs.existsSync(STATES_JSON)) return null;
  const mtime = fs.statSync(STATES_JSON).mtimeMs;
  if (states?.mtime !== mtime)
    states = { mtime, data: JSON.parse(fs.readFileSync(STATES_JSON, 'utf8')) };
  return states.data;
};

// activities.json, as written by the sync, split in two so the page doesn't
// wait for every route before it shows anything:
// - virtual:activities: every activity without its route (summary_polyline),
//   its address cut to what the page reads (src/utils/shortAddress.ts), and
//   without the fields the page doesn't read (RawActivity), with has_route
//   telling which have one, and the city and province or
//   state it starts in when its address can't give them: abroad, or an
//   address in China that names no city (start_city, start_province;
//   src/utils/startCity.ts); and one whose route passes through more than
//   one city in China, its distance in each (city_distances;
//   src/utils/routeCities.ts)
// - virtual:routes-latest: { activity_id: summary_polyline } for the newest year,
//   which the page opens on
// - virtual:routes-index: the URL of each older year's routes, a JSON file
//   the page fetches when it needs them. A fetch that fails can be made
//   again; a failed import() of a chunk may not be retried by the browser.
// - virtual:footprint: where every route of every year went, as a few
//   hundred points: the lights on the globe, there before the older years'
//   routes have loaded
// - virtual:activity-regions: the cities in China the routes pass through,
//   which the map page lights over their provinces, by the boundary tiles'
//   ids, and the provinces' ids by name; and the US states they pass through
// - virtual:activity-addresses: the whole address of each activity whose
//   address virtual:activities cut, which the list's search loads when it is
//   first used (src/utils/search.ts)
// virtual:activities and virtual:routes-latest are emitted as JSON.parse of
// a string, which parses faster than the same data as an object literal.
const ACTIVITIES_JSON = new URL('./src/static/activities.json', import.meta.url)
  .pathname;
const PLACES_CSV = new URL('./src/static/travel/places.csv', import.meta.url)
  .pathname;
const LEGS_CSV = new URL('./src/static/travel/legs.csv', import.meta.url)
  .pathname;
interface RawActivity {
  activity_id: number;
  distance: number;
  start_date_local: string;
  location_country?: string | null;
  summary_polyline?: string | null;
  // the sync's, which the page doesn't read: the start in UTC and where it
  // came from
  start_date?: string;
  source?: string;
}
// where every route of every year went (src/utils/routeLights.ts)
const footprint = (routes: Record<string, Record<number, string>>) => {
  const decoded: [number, number][][] = [];
  for (const byId of Object.values(routes)) {
    for (const encoded of Object.values(byId)) {
      try {
        decoded.push(
          polyline
            .decode(encoded)
            .map(([lat, lng]): [number, number] => [lng, lat])
        );
      } catch {
        continue;
      }
    }
  }
  return routeLights(decoded);
};
// the cities and pieces of 兵团 land (and 深汕特别合作区) the routes pass
// through, and the US states
const activityRegions = (routes: Record<string, Record<number, string>>) => {
  const data = readUnits();
  const locate = locator(data);
  const stateData = readStates();
  const locateState = stateData && stateLocator(stateData);
  const states = new Set<string>();
  function* regions() {
    for (const byId of Object.values(routes)) {
      for (const encoded of Object.values(byId)) {
        let points: [number, number][];
        try {
          points = polyline.decode(encoded);
        } catch {
          continue;
        }
        for (const [lat, lng] of points) {
          const region = locate([lng, lat]);
          if (!region && locateState) {
            const state = locateState([lng, lat]);
            if (state) states.add(state);
          }
          yield region;
        }
      }
    }
  }
  const { cities, pieces } = litOf(regions());
  return {
    cities,
    pieces,
    states: [...states].sort(),
    provinces: Object.fromEntries(
      Object.entries(data.provinces).map(([id, [name]]) => [name, id])
    ),
  };
};

// where `pnpm dev` serves each year's routes; a build writes them to
// assets/ with a hash in the name
const DEV_ROUTES = '__routes/';
// The routes of the year a link opens on (/2019, /all), asked for by a
// script in the page's head as soon as it arrives, together with the app's
// code rather than after it: the map page waits for them (main.tsx), and
// useRoutes takes the response.
const earlyRoutes = (urls: Record<string, string>, base: string) => `(() => {
  const urls = ${JSON.stringify(urls)};
  const path = location.pathname.slice(${JSON.stringify(base.replace(/\/$/, ''))}.length);
  const year = new RegExp(${JSON.stringify('^/(\\d{4}|all)/?$')}).exec(path)?.[1];
  if (!year) return;
  const years = year === 'all' ? Object.keys(urls) : year in urls ? [year] : [];
  window.__earlyRoutes = Object.fromEntries(years.map((y) => [y, fetch(urls[y])]));
})();`;

const splitActivities = (): Plugin => {
  let base = '/';
  let serve = false;
  // each older year's routes file in the build, for earlyRoutes
  let built: Record<string, string> = {};
  // read once for the six modules, and again when a file it reads changes
  let last: { stamp: string; split: ReturnType<typeof split> } | null = null;
  const read = () => {
    const stamp = [
      ACTIVITIES_JSON,
      PLACES_CSV,
      LEGS_CSV,
      UNITS_JSON,
      STATES_JSON,
    ]
      .map((file) => (fs.existsSync(file) ? fs.statSync(file).mtimeMs : 0))
      .join();
    if (last?.stamp !== stamp) last = { stamp, split: split() };
    return last.split;
  };
  const split = () => {
    const all: RawActivity[] = JSON.parse(
      fs.readFileSync(ACTIVITIES_JSON, 'utf8')
    );
    const routes: Record<string, Record<number, string>> = {};
    const found = startCities(all, {
      places: fs.readFileSync(PLACES_CSV, 'utf8'),
      legs: fs.readFileSync(LEGS_CSV, 'utf8'),
      states: readStates(),
      units: readUnits(),
    });
    const locate = locator(readUnits());
    const addresses: Record<number, string> = {};
    const meta = all.map(
      ({
        summary_polyline,
        location_country,
        start_date: _utc,
        source: _source,
        ...activity
      }) => {
        if (summary_polyline) {
          const year = activity.start_date_local.slice(0, 4);
          (routes[year] ??= {})[activity.activity_id] = summary_polyline;
        }
        if (location_country) {
          const full = searchAddress(location_country);
          if (full !== shortAddress(location_country))
            addresses[activity.activity_id] = full;
        }
        const where = found[activity.activity_id];
        const cities =
          summary_polyline &&
          cityDistances(summary_polyline, activity.distance, locate);
        return {
          ...activity,
          ...(location_country
            ? { location_country: shortAddress(location_country) }
            : {}),
          has_route: !!summary_polyline,
          ...(cities ? { city_distances: cities } : {}),
          ...(where?.city ? { start_city: where.city } : {}),
          ...(where?.province ? { start_province: where.province } : {}),
        };
      }
    );
    return {
      meta,
      routes,
      addresses,
      latest: Object.keys(routes).sort().pop() ?? '',
    };
  };
  const parsed = (data: unknown) =>
    `export default JSON.parse(${JSON.stringify(JSON.stringify(data))});`;
  return {
    name: 'split-activities',
    configResolved(config) {
      base = config.base;
      serve = config.command === 'serve';
    },
    configureServer(server) {
      server.middlewares.use(`${base}${DEV_ROUTES}`, (req, res) => {
        const year = /^\/(\d{4})\.json$/.exec(req.url ?? '')?.[1];
        const routes = year && read().routes[year];
        if (!routes) {
          res.statusCode = 404;
          res.end();
          return;
        }
        res.setHeader('Content-Type', 'application/json');
        res.end(JSON.stringify(routes));
      });
    },
    transformIndexHtml: {
      order: 'post',
      handler() {
        if (serve || !Object.keys(built).length) return;
        return [
          {
            tag: 'script',
            children: earlyRoutes(built, base),
            injectTo: 'head',
          },
        ];
      },
    },
    resolveId(id) {
      if (
        id === 'virtual:activities' ||
        id === 'virtual:routes-latest' ||
        id === 'virtual:routes-index' ||
        id === 'virtual:footprint' ||
        id === 'virtual:activity-regions' ||
        id === 'virtual:activity-addresses'
      ) {
        return `\0${id}`;
      }
    },
    load(id) {
      if (
        id !== '\0virtual:activities' &&
        id !== '\0virtual:routes-latest' &&
        id !== '\0virtual:routes-index' &&
        id !== '\0virtual:footprint' &&
        id !== '\0virtual:activity-regions' &&
        id !== '\0virtual:activity-addresses'
      )
        return;
      this.addWatchFile(ACTIVITIES_JSON);
      this.addWatchFile(PLACES_CSV);
      this.addWatchFile(LEGS_CSV);
      this.addWatchFile(UNITS_JSON);
      if (fs.existsSync(STATES_JSON)) this.addWatchFile(STATES_JSON);
      const { meta, routes, addresses, latest } = read();
      const name = id.slice('\0virtual:'.length);
      if (name === 'activities') return parsed(meta);
      if (name === 'activity-addresses') return parsed(addresses);
      if (name === 'footprint') return parsed(footprint(routes));
      if (name === 'activity-regions') {
        this.addWatchFile(UNITS_JSON);
        if (fs.existsSync(STATES_JSON)) this.addWatchFile(STATES_JSON);
        return `export default ${JSON.stringify(activityRegions(routes))};`;
      }
      if (name === 'routes-latest') {
        return `export const year = ${JSON.stringify(latest)};\n${parsed(routes[latest] ?? {})}`;
      }
      if (name === 'routes-index') {
        const urls: Record<string, string> = {};
        for (const year of Object.keys(routes)) {
          if (year === latest) continue;
          if (serve) {
            urls[year] = `${base}${DEV_ROUTES}${year}.json`;
            continue;
          }
          const source = JSON.stringify(routes[year]);
          const hash = createHash('sha256')
            .update(source)
            .digest('hex')
            .slice(0, 8);
          const fileName = `assets/routes-${year}-${hash}.json`;
          this.emitFile({ type: 'asset', fileName, source });
          urls[year] = `${base}${fileName}`;
        }
        if (!serve) built = urls;
        return `export default ${JSON.stringify(urls)};`;
      }
    },
  };
};

// The Fog of World footprint (src/utils/fogOfWorld.ts), from the app's own
// sync files in src/static/fog-of-world, for the travel page's tab. Under
// assets/travel/ (served at __fog/ in `pnpm dev`), as the travel data is, so
// middleware.ts keeps it from links that show activities only:
// - its data (FogData): its numbers, the cells the panel sums it up in, its
//   area in each province of China, and where its map tiles are, with the list of those that have a line. virtual:fog-of-world is its address, which the page imports and
//   fetches when the tab is opened.
// - the map tiles, a vector tile of lines for each tile with any and one
//   empty one for the rest: written next to the build in
//   assets/travel/fog-<hash>/, the hash of what they hold, and made by
//   `pnpm dev` as the map asks for them. Written by hand, not emitted, so
//   the build's report doesn't list thousands of tiles.
const FOG_DIR = new URL('./src/static/fog-of-world/', import.meta.url).pathname;
const DEV_FOG = '__fog/';
const EMPTY_TILE = encodeTile([]);
const fogOfWorld = (): Plugin => {
  let base = '/';
  let serve = false;
  let read: FogPixels | null = null;
  const fog = () => {
    if (read) return read;
    read = { x: [], y: [] };
    for (const name of fs.readdirSync(FOG_DIR).sort()) {
      const id = tileIdFromName(name);
      if (id === null) continue;
      const file = fs.readFileSync(path.join(FOG_DIR, name));
      readTile(id, zlib.inflateSync(file), read);
    }
    return read;
  };
  // every zoom's tiles, by "z/x/y": those with a cell and those round them
  // that its lines reach into; and the hash of them all, which names their
  // folder, so a change to how they are drawn is a new folder, never one a
  // browser keeps from before
  let drawn: { tiles: Map<string, Uint8Array>; hash: string } | null = null;
  const tiles = () => {
    if (drawn) return drawn;
    const all = new Map<string, Uint8Array>();
    for (let zoom = 0; zoom <= MAX_ZOOM; zoom++) {
      const cells = cellTiles(fog(), zoom);
      const near = new Set<string>();
      const last = 2 ** zoom - 1;
      for (const key of cells.keys()) {
        const [, tx, ty] = key.split('/').map(Number);
        for (let dy = -1; dy <= 1; dy++)
          for (let dx = -1; dx <= 1; dx++) {
            const [x, y] = [tx + dx, ty + dy];
            if (x >= 0 && x <= last && y >= 0 && y <= last)
              near.add(`${x}/${y}`);
          }
      }
      for (const at of near) {
        const [tx, ty] = at.split('/').map(Number);
        const lines = tileLines(cells, zoom, tx, ty);
        if (lines.length) all.set(`${zoom}/${at}`, encodeTile(lines));
      }
    }
    const hash = createHash('sha256');
    for (const [key, tile] of all) hash.update(key).update(tile);
    drawn = { tiles: all, hash: hash.digest('hex').slice(0, 8) };
    return drawn;
  };
  const folder = () => (serve ? DEV_FOG : `assets/travel/fog-${tiles().hash}/`);
  const data = (): FogData => {
    const at = `${base}${folder()}`;
    const summary = summarize(fog());
    const locate = locator(readUnits());
    return {
      ...summary,
      provinces: areaByRegion(
        summary.cells,
        (point) => locate(point)?.provinceName
      ),
      tiles: `${at}{z}/{x}/{y}.pbf`,
      empty: `${at}empty.pbf`,
      have: [...tiles().tiles.keys()],
      maxzoom: MAX_ZOOM,
    };
  };
  return {
    name: 'fog-of-world',
    configResolved(config) {
      base = config.base;
      serve = config.command === 'serve';
    },
    configureServer(server) {
      server.middlewares.use(`${base}${DEV_FOG}`, (req, res) => {
        if (req.url === '/data.json') {
          res.setHeader('Content-Type', 'application/json');
          res.end(JSON.stringify(data()));
          return;
        }
        const key = /^\/(\d+\/\d+\/\d+|empty)\.pbf$/.exec(req.url ?? '')?.[1];
        if (!key) {
          res.statusCode = 404;
          res.end();
          return;
        }
        res.setHeader('Content-Type', 'application/x-protobuf');
        res.end(tiles().tiles.get(key) ?? EMPTY_TILE);
      });
    },
    resolveId(id) {
      if (id === 'virtual:fog-of-world') return `\0${id}`;
    },
    load(id) {
      if (id !== '\0virtual:fog-of-world') return;
      this.addWatchFile(UNITS_JSON);
      if (serve)
        return `export default ${JSON.stringify(`${base}${DEV_FOG}data.json`)};`;
      const source = JSON.stringify(data());
      const hash = createHash('sha256')
        .update(source)
        .digest('hex')
        .slice(0, 8);
      const fileName = `assets/travel/fog-${hash}.json`;
      this.emitFile({ type: 'asset', fileName, source });
      return `export default ${JSON.stringify(`${base}${fileName}`)};`;
    },
    writeBundle({ dir }) {
      if (!dir || !drawn) return;
      const out = path.join(dir, folder());
      const write = (key: string, tile: Uint8Array) => {
        const file = path.join(out, `${key}.pbf`);
        fs.mkdirSync(path.dirname(file), { recursive: true });
        fs.writeFileSync(file, tile);
      };
      write('empty', EMPTY_TILE);
      for (const [key, tile] of drawn.tiles) write(key, tile);
    },
  };
};

// The travel page's data, src/static/travel/*.csv (described in the
// README there), checked and turned into what the page draws
// (src/utils/travel/dataset.ts). Emitted as standalone JSON files under
// assets/travel/ (served at __travel/ in `pnpm dev`) so middleware.ts can
// block them for sport-only visitors and no travel data enters the app's
// JS chunks. A problem in the data stops `pnpm dev` with its file and line.
// A build only warns, and leaves the rows with a problem out, so a slip in
// the travel data can't hold back the rest of the site (a new day's
// activities); `pnpm run ci` and the GitHub check fail on it all the same.
const TRAVEL_DIR = new URL('./src/static/travel/', import.meta.url).pathname;
const DEV_TRAVEL = '__travel/';
// The journeys each ride or walk was a leg of, asked for by a script in the
// page's head as soon as it arrives, as earlyRoutes asks for the routes, so
// an activity opened by its address shows its journey from the first frame
// (main.tsx); travel/data.ts takes the response. Not for a link that shows
// activities only, which the site wouldn't give them to.
const earlyTravelLinks = (url: string) => `(() => {
  const scope = document.cookie.split(/;\\s*/).find((c) => c.startsWith(${JSON.stringify(`${SCOPE_COOKIE}=`)}));
  if (scope === ${JSON.stringify(`${SCOPE_COOKIE}=sport`)}) return;
  window.__earlyTravelLinks = fetch(${JSON.stringify(url)});
})();`;
const travelData = (): Plugin => {
  let base = '/';
  let serve = false;
  // the links file in the build, for earlyTravelLinks
  let builtLinks = '';
  const build = () => {
    const read = (name: string) =>
      fs.readFileSync(path.join(TRAVEL_DIR, name), 'utf8');
    const hasStates = fs.existsSync(STATES_JSON);
    return buildDataset({
      legs: read('legs.csv'),
      places: read('places.csv'),
      names: read('names.csv'),
      units: fs.readFileSync(UNITS_JSON, 'utf8'),
      states: hasStates ? fs.readFileSync(STATES_JSON, 'utf8') : undefined,
      activities: fs.readFileSync(
        new URL('./src/static/activities.json', import.meta.url),
        'utf8'
      ),
    });
  };
  return {
    name: 'travel-data',
    configResolved(config) {
      base = config.base;
      serve = config.command === 'serve';
    },
    configureServer(server) {
      server.middlewares.use(`${base}${DEV_TRAVEL}`, (req, res) => {
        const which = /^\/(data|links)\.json$/.exec(req.url ?? '')?.[1];
        if (!which) {
          res.statusCode = 404;
          res.end();
          return;
        }
        const { data, errors } = build();
        if (errors.length) {
          res.statusCode = 500;
          res.setHeader('Content-Type', 'text/plain; charset=utf-8');
          res.end(
            `src/static/travel 里有 ${errors.length} 处错误：\n${errors.join('\n')}`
          );
          return;
        }
        res.setHeader('Content-Type', 'application/json');
        res.end(JSON.stringify(which === 'links' ? journeyLinks(data) : data));
      });
    },
    resolveId(id) {
      if (id === 'virtual:travel-urls') return `\0${id}`;
    },
    load(id) {
      if (id !== '\0virtual:travel-urls') return;
      for (const name of ['legs.csv', 'places.csv', 'names.csv']) {
        this.addWatchFile(path.join(TRAVEL_DIR, name));
      }
      this.addWatchFile(UNITS_JSON);
      if (fs.existsSync(STATES_JSON)) this.addWatchFile(STATES_JSON);
      this.addWatchFile(ACTIVITIES_JSON);
      const { data, errors } = build();
      if (errors.length) {
        const message = `src/static/travel 里有 ${errors.length} 处错误：\n${errors.join('\n')}`;
        if (serve) this.error(message);
        this.warn(`${message}\n这些行没有放上网站。`);
      }
      if (serve) {
        return `export default ${JSON.stringify({
          data: `${base}${DEV_TRAVEL}data.json`,
          links: `${base}${DEV_TRAVEL}links.json`,
        })};`;
      }
      const emit = (name: string, value: unknown) => {
        const source = JSON.stringify(value);
        const hash = createHash('sha256')
          .update(source)
          .digest('hex')
          .slice(0, 8);
        const fileName = `assets/travel/${name}-${hash}.json`;
        this.emitFile({ type: 'asset', fileName, source });
        return `${base}${fileName}`;
      };
      builtLinks = emit('links', journeyLinks(data));
      return `export default ${JSON.stringify({
        data: emit('data', data),
        links: builtLinks,
      })};`;
    },
    transformIndexHtml: {
      order: 'post',
      handler() {
        if (serve || !builtLinks) return;
        return [
          {
            tag: 'script',
            children: earlyTravelLinks(builtLinks),
            injectTo: 'head',
          },
        ];
      },
    },
  };
};

// Archivo's latin part (@fontsource-variable/archivo, imported in
// main.tsx), which the header and the figures are set in. The browser finds
// it in the stylesheet only once the app has drawn text in it, and then
// swaps the fallback font out; a preload asks for it with the page.
const FONT_FILE = /\/archivo-latin-wdth-normal-[\w-]+\.woff2$/;
const preloadFont = (): Plugin => {
  let base = '/';
  let warn = (_message: string) => {};
  return {
    name: 'preload-font',
    apply: 'build',
    configResolved(config) {
      base = config.base;
      warn = (message) => config.logger.warn(message);
    },
    transformIndexHtml: {
      order: 'post',
      handler(_html, { bundle }) {
        const file = Object.keys(bundle ?? {}).find((name) =>
          FONT_FILE.test(name)
        );
        if (!file) {
          warn('preload-font: no Archivo latin font in the build');
          return;
        }
        return [
          {
            tag: 'link',
            attrs: {
              rel: 'preload',
              href: base + file,
              as: 'font',
              type: 'font/woff2',
              // fonts are fetched with CORS, even from the page's own origin
              crossorigin: true,
            },
            injectTo: 'head',
          },
        ];
      },
    },
  };
};

// https://vitejs.dev/config/
// The boundary tiles' server (src/static/boundaries/tiles.json, each site
// its own): a preconnect beside index.html's, as the map asks for the tiles
// only once the basemap's style is in.
const preconnectTiles = (): Plugin => ({
  name: 'preconnect-tiles',
  transformIndexHtml() {
    const { tiles } = JSON.parse(
      fs.readFileSync(
        new URL('./src/static/boundaries/tiles.json', import.meta.url),
        'utf8'
      )
    ) as { tiles?: string };
    if (!tiles) return;
    return [
      {
        tag: 'link',
        attrs: {
          rel: 'preconnect',
          href: new URL(tiles).origin,
          crossorigin: true,
        },
        injectTo: 'head',
      },
    ];
  },
});

export default defineConfig({
  plugins: [
    splitActivities(),
    fogOfWorld(),
    travelData(),
    preloadFont(),
    preconnectTiles(),
    react(),
    tailwindcss(),
    svgr({
      include: ['**/*.svg'],
      svgrOptions: {
        exportType: 'named',
        namedExport: 'ReactComponent',
        plugins: ['@svgr/plugin-svgo', '@svgr/plugin-jsx'],
        svgoConfig: {
          floatPrecision: 2,
          plugins: [
            {
              name: 'preset-default',
              params: {
                overrides: {
                  removeTitle: false,
                  removeViewBox: false,
                },
              },
            },
          ],
        },
      },
    }),
  ],
  resolve: { tsconfigPaths: true },
  // the dev server previewed over Tailscale (`tailscale serve`), e.g. from
  // a phone, answers to the tailnet's *.ts.net name
  server: { allowedHosts: ['.ts.net'] },
  base: process.env.PATH_PREFIX || '/',
  define: {
    'import.meta.env.VERCEL': JSON.stringify(process.env.VERCEL),
    // the travel page has the Fog of World tab only with the app's files in
    // src/static/fog-of-world
    'import.meta.env.HAS_FOG': JSON.stringify(
      fs.readdirSync(FOG_DIR).some((name) => tileIdFromName(name) !== null)
    ),
    // a new value with each deploy, the only time public/ can change: the
    // streams' URLs carry it, so vercel.json lets a browser keep them
    'import.meta.env.DEPLOY_ID': JSON.stringify(
      process.env.VERCEL_GIT_COMMIT_SHA?.slice(0, 8) ?? String(Date.now())
    ),
  },
  build: {
    outDir: './dist', // for user easy to use, vercel use default dir -> dist
    rolldownOptions: {
      output: { codeSplitting: { groups: chunkGroups } },
    },
  },
});
