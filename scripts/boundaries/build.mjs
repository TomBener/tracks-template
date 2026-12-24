// China's boundaries from OpenStreetMap, the basemap's own data, for the
// vector tiles both maps light China from, and for the site's build to tell
// which province and city a place or a route is in. China's own line on the
// disputed stretches of the border (DataV, 高德's), 台湾 as a province. Run
// after fetch.sh (see README):
//
//   node scripts/boundaries/build.mjs
//
// It reads $BOUNDARIES_WORK (default .boundaries/ in the repo) and writes,
// in its out/:
//   regions.geojsonseq  level 2 China as one shape, 4 the provinces, 5 the
//                       cities (and, on their own, the cities' pieces of
//                       兵团 land and 深汕特别合作区), for tippecanoe
//                       (tiles.sh)
//   lines.geojsonseq    level 2 the border on land, 4 the province lines
//   units.json          the provinces and cities, simplified to about 50 m,
//                       for the site's build (src/static/boundaries/)
//   zone.json           where the basemap's province lines and labels give
//                       way to China's maps' (basemap.ts)
//   report.json         counts, areas and the lines' lengths, which
//                       check.mjs compares with the last build's
import {
  createReadStream,
  createWriteStream,
  mkdirSync,
  readFileSync,
  writeFileSync,
} from 'node:fs';
import { execFileSync } from 'node:child_process';
import readline from 'node:readline';
import polyline from '@mapbox/polyline';
import buffer from '@turf/buffer';
import { difference, intersection, union } from 'polyclip-ts';

const ROOT = new URL('../../', import.meta.url);
const WORK = process.env.BOUNDARIES_WORK ?? new URL('.boundaries', ROOT).pathname;
const OSM = `${WORK}/osm`;
const DATAV = `${WORK}/datav`;
const OUT = `${WORK}/out`;
mkdirSync(OUT, { recursive: true });
const t0 = Date.now();
const log = (...a) =>
  console.log(`[${((Date.now() - t0) / 1000).toFixed(0)}s]`, ...a);

// ---------- geometry: MultiPolygon coordinates, [lon, lat] ----------
const polys = (g) =>
  !g
    ? []
    : g.type === 'Polygon'
      ? [g.coordinates]
      : g.type === 'MultiPolygon'
        ? g.coordinates
        : [];
// a ring's area, km², on a sinusoidal projection
const ringKm2 = (r) => {
  let s = 0;
  for (let i = 1; i < r.length; i++) {
    const x1 = r[i - 1][0] * 111.32 * Math.cos((r[i - 1][1] * Math.PI) / 180);
    const y1 = r[i - 1][1] * 110.54;
    const x2 = r[i][0] * 111.32 * Math.cos((r[i][1] * Math.PI) / 180);
    const y2 = r[i][1] * 110.54;
    s += x1 * y2 - x2 * y1;
  }
  return Math.abs(s) / 2;
};
const km2 = (mp) =>
  mp.reduce(
    (s, p) => s + ringKm2(p[0]) - p.slice(1).reduce((t, h) => t + ringKm2(h), 0),
    0
  );
const bboxOf = (mp) => {
  const b = [Infinity, Infinity, -Infinity, -Infinity];
  for (const p of mp)
    for (const [x, y] of p[0]) {
      if (x < b[0]) b[0] = x;
      if (y < b[1]) b[1] = y;
      if (x > b[2]) b[2] = x;
      if (y > b[3]) b[3] = y;
    }
  return b;
};
const inRing = ([x, y], ring) => {
  let inside = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const [xi, yi] = ring[i];
    const [xj, yj] = ring[j];
    if (yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi)
      inside = !inside;
  }
  return inside;
};
const contains = (mp, bb, p) =>
  p[0] >= bb[0] &&
  p[0] <= bb[2] &&
  p[1] >= bb[1] &&
  p[1] <= bb[3] &&
  mp.some((rings) => inRing(p, rings[0]) && !rings.slice(1).some((h) => inRing(p, h)));
// a point inside a shape: on a finer and finer grid over its largest piece
const interior = (mp) => {
  let best = mp[0];
  let bestA = -1;
  for (const p of mp) {
    const a = ringKm2(p[0]);
    if (a > bestA) [bestA, best] = [a, p];
  }
  const bb = bboxOf([best]);
  for (let n = 1; n <= 32; n *= 2)
    for (let i = 1; i < 2 * n; i += 2)
      for (let j = 1; j < 2 * n; j += 2) {
        const q = [
          bb[0] + ((bb[2] - bb[0]) * i) / (2 * n),
          bb[1] + ((bb[3] - bb[1]) * j) / (2 * n),
        ];
        if (contains([best], bb, q)) return q;
      }
  return best[0][0];
};
const within = (a, b) => a[0] >= b[0] && a[2] <= b[2] && a[1] >= b[1] && a[3] <= b[3];
const inBb = (bb, [x, y]) => x >= bb[0] && x <= bb[2] && y >= bb[1] && y <= bb[3];
// a point, as OSM's ways share it (to about a centimetre)
const ptKey = ([x, y]) => `${x.toFixed(7)},${y.toFixed(7)}`;
// Douglas–Peucker, in degrees; a closed ring keeps its ends
const simplify = (line, tol) => {
  if (line.length < 3) return line;
  const keep = new Uint8Array(line.length);
  keep[0] = keep[line.length - 1] = 1;
  const stack = [[0, line.length - 1]];
  while (stack.length) {
    const [a, b] = stack.pop();
    const [x1, y1] = line[a];
    const [x2, y2] = line[b];
    const L = Math.hypot(x2 - x1, y2 - y1);
    let far = -1;
    let at = 0;
    for (let i = a + 1; i < b; i++) {
      const [x, y] = line[i];
      const d = L
        ? Math.abs((x2 - x1) * (y1 - y) - (x1 - x) * (y2 - y1)) / L
        : Math.hypot(x - x1, y - y1);
      if (d > far) [far, at] = [d, i];
    }
    if (far > tol) {
      keep[at] = 1;
      stack.push([a, at], [at, b]);
    }
  }
  return line.filter((_, i) => keep[i]);
};
const pathKm = (c) => {
  let s = 0;
  for (let i = 1; i < c.length; i++) {
    const [x1, y1] = c[i - 1];
    const [x2, y2] = c[i];
    const a =
      Math.sin(((y2 - y1) * Math.PI) / 360) ** 2 +
      Math.cos((y1 * Math.PI) / 180) *
        Math.cos((y2 * Math.PI) / 180) *
        Math.sin(((x2 - x1) * Math.PI) / 360) ** 2;
    s += 2 * 6371.0088 * Math.asin(Math.sqrt(a));
  }
  return s;
};
const safeUnion = (parts, label) => {
  try {
    return union(...parts);
  } catch (e) {
    log(`union failed (${label}): ${e.message}; one by one`);
    let out = parts[0];
    for (const p of parts.slice(1)) {
      try {
        out = union(out, p);
      } catch {
        out = [...out, ...p];
      }
    }
    return out;
  }
};

// ---------- DataV (GCJ-02, turned back to WGS-84) ----------
const A = 6378245.0;
const EE = 0.00669342162296594323;
const tLat = (x, y) =>
  -100 + 2 * x + 3 * y + 0.2 * y * y + 0.1 * x * y + 0.2 * Math.sqrt(Math.abs(x)) +
  ((20 * Math.sin(6 * x * Math.PI) + 20 * Math.sin(2 * x * Math.PI)) * 2) / 3 +
  ((20 * Math.sin(y * Math.PI) + 40 * Math.sin((y / 3) * Math.PI)) * 2) / 3 +
  ((160 * Math.sin((y / 12) * Math.PI) + 320 * Math.sin((y * Math.PI) / 30)) * 2) / 3;
const tLon = (x, y) =>
  300 + x + 2 * y + 0.1 * x * x + 0.1 * x * y + 0.1 * Math.sqrt(Math.abs(x)) +
  ((20 * Math.sin(6 * x * Math.PI) + 20 * Math.sin(2 * x * Math.PI)) * 2) / 3 +
  ((20 * Math.sin(x * Math.PI) + 40 * Math.sin((x / 3) * Math.PI)) * 2) / 3 +
  ((150 * Math.sin((x / 12) * Math.PI) + 300 * Math.sin((x / 30) * Math.PI)) * 2) / 3;
const toGcj = ([lon, lat]) => {
  const rad = (lat / 180) * Math.PI;
  const m = 1 - EE * Math.sin(rad) ** 2;
  const s = Math.sqrt(m);
  return [
    lon + (tLon(lon - 105, lat - 35) * 180) / ((A / s) * Math.cos(rad) * Math.PI),
    lat + (tLat(lon - 105, lat - 35) * 180) / (((A * (1 - EE)) / (m * s)) * Math.PI),
  ];
};
const toWgs = ([lon, lat]) => {
  let w = [lon, lat];
  for (let i = 0; i < 20; i++) {
    const g = toGcj(w);
    w = [w[0] - (g[0] - lon), w[1] - (g[1] - lat)];
  }
  return w;
};
const datav = (file) =>
  JSON.parse(readFileSync(`${DATAV}/${file}`, 'utf8')).features.map((f) => ({
    name: f.properties.name,
    adcode: f.properties.adcode,
    mp: polys(f.geometry).map((p) => p.map((r) => r.map(toWgs))),
  }));

// ---------- OSM ----------
async function* seq(file) {
  const rl = readline.createInterface({
    input: createReadStream(file),
    crlfDelay: Infinity,
  });
  for await (const line of rl) {
    const s = line.replace(/^\x1e/, '').trim();
    if (s) yield JSON.parse(s);
  }
}
// a relation's lines in the .opl files: its tags and its members
const opl = (files) => {
  const out = new Map();
  for (const file of files)
    for (const line of readFileSync(`${OSM}/${file}`, 'utf8').split('\n')) {
      if (!line.startsWith('r')) continue;
      const id = line.slice(1, line.indexOf(' '));
      if (out.has(id)) continue;
      out.set(id, {
        tags: (/ T(\S*)/.exec(line)?.[1] ?? '').split(','),
        members: (/ M(\S*)/.exec(line)?.[1] ?? '').split(',').filter(Boolean),
      });
    }
  return out;
};
// a relation fetched whole is newer than the extract's
const rels = opl(['missing-rels.opl', 'china-rels.opl']);
const memberIds = (id, type, role) =>
  (rels.get(id)?.members ?? [])
    .filter((m) => m.startsWith(type) && (!role || m.endsWith(`@${role}`)))
    .map((m) => m.slice(1, m.indexOf('@')));
const chineseName = (p) =>
  p['name:zh-Hans'] ?? p['name:zh'] ?? (p.name ?? '').split(/\s+/)[0];

const rel = new Map();
for (const file of ['china-areas', 'missing-areas', 'taiwan-areas'])
  for await (const f of seq(`${OSM}/${file}.geojsonseq`)) {
    const p = f.properties;
    if (p['@type'] !== 'relation') continue;
    rel.set(String(p['@id']), {
      id: String(p['@id']),
      level: p.admin_level,
      name: chineseName(p),
      iso: p['ISO3166-2'] ?? '',
      mp: polys(f.geometry),
    });
  }
log(`${rel.size} relations`);
const R = (id) => {
  const r = rel.get(id);
  if (!r) throw new Error(`relation ${id} has no outline`);
  return r;
};

// ---------- provinces ----------
// The mainland's 31, 香港 and 澳门 (OSM's level 3), and 台湾 put together
// from its counties but for 金门 and 马祖, which go to 福建 (泉州, 福州).
const CHINA = '270056';
const NAMES = { 'CN-HK': '香港特别行政区', 'CN-MO': '澳门特别行政区' };
const KINMEN = '3339695';
const MATSU = '3777249';
const provinces = [...rel.values()]
  .filter(
    (r) =>
      (r.level === '4' && /^CN-/.test(r.iso) && r.iso !== 'CN-TW') ||
      (r.level === '3' && ['CN-HK', 'CN-MO'].includes(r.iso))
  )
  .map((r) => ({ id: r.id, name: NAMES[r.iso] ?? r.name, iso: r.iso, mp: r.mp }));
const counties = [...rel.values()].filter(
  (r) => r.level === '4' && /^TW-/.test(r.iso) && ![KINMEN, MATSU].includes(r.id)
);
log(`台湾: ${counties.length} counties`);
provinces.push({
  id: '449220',
  name: '台湾省',
  iso: 'CN-TW',
  mp: safeUnion(
    counties.map((c) => c.mp),
    '台湾'
  ),
});
if (provinces.length !== 34) throw new Error(`${provinces.length} provinces, not 34`);
for (const p of provinces) p.bb = bboxOf(p.mp);
const byIso = (iso) => provinces.find((p) => p.iso === iso);
// a municipality's city, and 港澳台's, is the province itself
const MUNICIPAL = new Set(['CN-BJ', 'CN-TJ', 'CN-SH', 'CN-CQ', 'CN-HK', 'CN-MO', 'CN-TW']);

// ---------- cities ----------
// Every level-5 unit in a mainland province; and the county-level units
// under a province itself (湖北's 仙桃, 海南's counties), from the
// province's subareas, where no city already holds their land.
const cities = [];
for (const r of rel.values()) {
  if (r.level !== '5' || !r.mp.length) continue;
  const at = interior(r.mp);
  const prov = provinces.find((p) => !MUNICIPAL.has(p.iso) && contains(p.mp, p.bb, at));
  if (prov) cities.push({ id: r.id, name: r.name, province: prov.id, mp: r.mp });
}
for (const c of cities) c.bb = bboxOf(c.mp);
{
  const have = new Set(cities.map((c) => c.id));
  const want = [
    ...new Set(
      provinces
        .filter((p) => !MUNICIPAL.has(p.iso))
        .flatMap((p) => memberIds(p.id, 'r', 'subarea'))
        .filter((id) => !have.has(id))
    ),
  ];
  // county-level units are below the levels fetch.sh turns into areas
  const fetch = want.filter((id) => !rel.has(id));
  if (fetch.length) {
    execFileSync('osmium', ['getid', '-r', `${OSM}/china-admin.pbf`, ...fetch.map((id) => `r${id}`), '-o', `${OSM}/subareas.pbf`, '--overwrite'], { stdio: 'pipe' });
    execFileSync('osmium', ['export', `${OSM}/subareas.pbf`, '-a', 'type,id', '--geometry-types=polygon', '-f', 'geojsonseq', '-o', `${OSM}/subareas.geojsonseq`, '--overwrite'], { stdio: 'pipe' });
    for await (const f of seq(`${OSM}/subareas.geojsonseq`)) {
      const p = f.properties;
      const id = String(p['@id']);
      if (p['@type'] === 'relation' && fetch.includes(id))
        rel.set(id, { id, level: p.admin_level, name: chineseName(p), iso: '', mp: polys(f.geometry) });
    }
  }
  const added = [];
  for (const id of want) {
    const r = rel.get(id);
    if (!r?.mp.length) continue;
    const bb = bboxOf(r.mp);
    // most of its land already a city's: no city of its own
    let n = 0;
    let held = 0;
    for (let i = 1; i < 16; i += 2)
      for (let j = 1; j < 16; j += 2) {
        const q = [bb[0] + ((bb[2] - bb[0]) * i) / 16, bb[1] + ((bb[3] - bb[1]) * j) / 16];
        if (!contains(r.mp, bb, q)) continue;
        n++;
        if (cities.some((c) => contains(c.mp, c.bb, q))) held++;
      }
    if (!n || held >= n / 2) continue;
    const at = interior(r.mp);
    const prov = provinces.find((p) => !MUNICIPAL.has(p.iso) && contains(p.mp, p.bb, at));
    if (!prov) continue;
    cities.push({ id, name: r.name, province: prov.id, mp: r.mp, bb, direct: true });
    added.push(`${prov.name.slice(0, 2)}·${r.name}`);
  }
  log(`county-level units under a province, as cities: ${added.join('、')}`);
}
for (const p of provinces)
  if (MUNICIPAL.has(p.iso)) cities.push({ id: p.id, name: p.name, province: p.id, mp: p.mp, bb: p.bb });
// 金门 → 泉州, 马祖 → 福州, both in 福建
{
  const fj = byIso('CN-FJ');
  const add = (id, parts) => {
    const c = cities.find((x) => x.id === id);
    if (!c) throw new Error(`no city ${id} for 金门 or 马祖`);
    c.mp = [...c.mp, ...parts];
  };
  add('2666969', R(KINMEN).mp);
  add('3263977', R(MATSU).mp);
  fj.mp = [...fj.mp, ...R(KINMEN).mp, ...R(MATSU).mp];
}
log(`${cities.length} cities`);

// ---------- the disputed stretches: China's own line ----------
// In the disputed areas (Natural Earth's, scripts/china-border-areas.json,
// and a box round 藏南), 西藏's and 新疆's cities reach as far as DataV
// draws them.
const areas = JSON.parse(readFileSync(new URL('scripts/china-border-areas.json', ROOT), 'utf8'));
const ARUNACHAL = [[91.4, 26.2], [97.6, 26.2], [97.6, 29.8], [91.4, 29.8], [91.4, 26.2]];
const closed = (ring) =>
  ring[0][0] === ring.at(-1)[0] && ring[0][1] === ring.at(-1)[1] ? ring : [...ring, ring[0]];
const disputed = [areas.southTibet, ARUNACHAL, ...Object.values(areas.others)].map((ring) => [
  [closed(ring)],
]);
const disputedAll = safeUnion(disputed, 'areas');
const disputedBb = bboxOf(disputedAll);
const XZ = byIso('CN-XZ');
const XJ = byIso('CN-XJ');

// ---------- 藏南's edges with Bhutan and Myanmar ----------
// There China's line is India's with them: the ways Arunachal Pradesh
// (fetched whole) shares with Bhutan or Myanmar, which go on from the
// tripoints as China's own ways with them. The basemap draws OSM's line;
// DataV's coarse one strays up to 2.5 km from it. So DataV's cities take
// OSM's line along each, before anything is made of them (the claims, so
// the fills and units.json, and DataV's line below), and in the box round
// 藏南 China's ways with Bhutan and Myanmar stay: only the McMahon line,
// India's, gives way to DataV's.
const ARUNACHAL_PRADESH = '2027346';
const NEIGHBOURS = { Bhutan: '184629', Myanmar: '50371' };
const waysOf = (id) => new Set(memberIds(id, 'w'));
const ofChina = waysOf(CHINA);
const ofArunachal = waysOf(ARUNACHAL_PRADESH);
if (!ofArunachal.size) throw new Error(`no Arunachal Pradesh (r${ARUNACHAL_PRADESH}): run fetch.sh`);
// the box round 藏南, and a little more, as China's ways go on past it
const BOX = bboxOf([[ARUNACHAL]]);
const EDGE_BOX = [BOX[0] - 0.05, BOX[1] - 0.05, BOX[2] + 0.05, BOX[3] + 0.05];
const edgeWays = Object.fromEntries(Object.keys(NEIGHBOURS).map((n) => [n, []]));
{
  const theirs = Object.entries(NEIGHBOURS).map(([n, id]) => [n, waysOf(id)]);
  const got = new Set();
  for (const file of ['china-ways', 'missing-ways'])
    for await (const f of seq(`${OSM}/${file}.geojsonseq`)) {
      const id = String(f.properties['@id']);
      if (f.properties['@type'] !== 'way' || got.has(id)) continue;
      const n = theirs.find(([, ways]) => ways.has(id))?.[0];
      const c = f.geometry.coordinates;
      if (!n) continue;
      if (ofArunachal.has(id) || (ofChina.has(id) && c.some((q) => inBb(EDGE_BOX, q)))) {
        got.add(id);
        edgeWays[n].push({ id, china: ofChina.has(id), c });
      }
    }
}
// the ways joined end to end: one line along each neighbour
const join = (ways) => {
  const left = ways.map((w) => w.c);
  const out = [];
  while (left.length) {
    let line = left.pop();
    for (let grown = true; grown; ) {
      grown = false;
      for (let i = 0; i < left.length && !grown; i++) {
        const c = left[i];
        const [s, e] = [ptKey(line[0]), ptKey(line.at(-1))];
        if (ptKey(c[0]) === e) line = [...line, ...c.slice(1)];
        else if (ptKey(c.at(-1)) === e) line = [...line, ...[...c].reverse().slice(1)];
        else if (ptKey(c.at(-1)) === s) line = [...c, ...line.slice(1)];
        else if (ptKey(c[0]) === s) line = [...[...c].reverse(), ...line.slice(1)];
        else continue;
        left.splice(i, 1);
        grown = true;
      }
    }
    out.push(line);
  }
  return out;
};
const edgeLines = Object.entries(edgeWays).map(([n, ways]) => {
  const joined = join(ways);
  if (joined.length !== 1)
    throw new Error(`藏南's edge with ${n}: ${ways.length} ways make ${joined.length} lines, not one`);
  return [n, joined[0]];
});
// China's ways there, which the lines below keep, and the points of
// Arunachal's (the edges proper) and of all of them
const chinaAlong = new Set(Object.values(edgeWays).flatMap((ws) => ws.filter((w) => w.china).map((w) => w.id)));
// km from a point to a line, and the line's point nearest it of the
// nearest segment's two
const nearestOn = (line, p) => {
  const kx = 111.32 * Math.cos((p[1] * Math.PI) / 180);
  let best = { d: Infinity, i: 0 };
  for (let i = 1; i < line.length; i++) {
    const ax = (line[i - 1][0] - p[0]) * kx;
    const ay = (line[i - 1][1] - p[1]) * 110.54;
    const dx = (line[i][0] - line[i - 1][0]) * kx;
    const dy = (line[i][1] - line[i - 1][1]) * 110.54;
    const L = dx * dx + dy * dy;
    const t = L ? Math.max(0, Math.min(1, -(ax * dx + ay * dy) / L)) : 0;
    const d = Math.hypot(ax + t * dx, ay + t * dy);
    if (d < best.d) best = { d, i: t < 0.5 ? i - 1 : i };
  }
  return best;
};
// DataV's line takes up an edge and leaves it within 1 km of it, and
// strays up to 2.5 km from it in between; where it leaves (藏南's southern
// line) its next points are 4 km off
const CLOSE = 1;
const NEAR = 3;
const stretches = [];
// a ring with its stretch along an edge, from the first of its points close
// to the edge to the last, OSM's
const snap = (ring, name, edge, line) => {
  const n = ring.length - 1;
  const at = ring.slice(0, n).map((q) => (inBb(EDGE_BOX, q) ? nearestOn(line, q) : { d: Infinity }));
  const close = at.flatMap((x, i) => (x.d <= CLOSE ? [i] : []));
  if (!close.length) return ring;
  // the shortest part of the ring holding them all: all but its widest gap
  let gap = -1;
  let first = 0;
  for (let k = 0; k < close.length; k++) {
    const next = k + 1 < close.length ? close[k + 1] : close[0] + n;
    if (next - close[k] > gap) [gap, first] = [next - close[k], (k + 1) % close.length];
  }
  const a = close[first];
  const b = close[(first + close.length - 1) % close.length];
  const len = ((b - a + n) % n) + 1;
  for (let k = 0; k < len; k++) {
    const j = (a + k) % n;
    if (!(at[j].d <= NEAR))
      throw new Error(`${name}: DataV's line leaves its edge with ${edge} at ${ring[j]}, ${at[j].d.toFixed(1)} km off`);
  }
  const [ia, ib] = [at[a].i, at[b].i];
  const path = ia <= ib ? line.slice(ia, ib + 1) : line.slice(ib, ia + 1).reverse();
  const rest = Array.from({ length: n - len }, (_, k) => ring[(b + 1 + k) % n]);
  stretches.push({ name, edge, points: len, km: pathKm(path), from: path[0], to: path.at(-1) });
  const out = [...rest, ...path];
  return [...out, out[0]];
};
const dvCities = [...datav('540000_full.json'), ...datav('650000_full.json')].map((c) => ({
  ...c,
  mp: c.mp.map((p) => p.map((r) => edgeLines.reduce((ring, [edge, line]) => snap(ring, c.name, edge, line), r))),
}));
for (const edge of Object.keys(NEIGHBOURS))
  if (stretches.filter((s) => s.edge === edge).length !== 1)
    throw new Error(`藏南's edge with ${edge}: ${stretches.filter((s) => s.edge === edge).length} stretches of DataV's line along it, not one`);
const fmt = (q) => q.map((v) => v.toFixed(3)).join(',');
log(
  "藏南's edges:",
  stretches.map((s) => `${s.name} along ${s.edge}, ${s.points} of DataV's points → ${s.km.toFixed(0)} km of OSM's line, ${fmt(s.from)} to ${fmt(s.to)}`).join('; ')
);
{
  const osmWest = safeUnion([XZ.mp, XJ.mp], 'west');
  const claims = [];
  const SLIVER = 0.1; // km²
  const slivers = { n: 0, km2: 0 };
  for (const c of dvCities) {
    let piece;
    try {
      piece = difference(intersection(c.mp, disputedAll), osmWest);
    } catch (e) {
      log(`claim ${c.name}: ${e.message}`);
      continue;
    }
    // without slivers: scraps where DataV's outline and OSM's cross, outside
    // China's line, which its border, drawn round its outline (below),
    // would ring
    const parts = [];
    for (const poly of piece) {
      const a = km2([poly]);
      if (a >= SLIVER) parts.push(poly);
      else [slivers.n, slivers.km2] = [slivers.n + 1, slivers.km2 + a];
    }
    if (!parts.length) continue;
    claims.push({ name: c.name, province: String(c.adcode).startsWith('54') ? XZ : XJ, mp: parts });
  }
  log(
    'claims:',
    `${claims.map((c) => `${c.name} ${km2(c.mp).toFixed(0)} km²`).join('、')}; ${slivers.n} slivers left out, ${slivers.km2.toFixed(2)} km²`
  );
  for (const c of claims) {
    c.province.mp = safeUnion([c.province.mp, c.mp], `claim ${c.name}`);
    const city = cities.find((x) => x.province === c.province.id && x.name === c.name);
    if (city) city.mp = safeUnion([city.mp, c.mp], `claim city ${c.name}`);
    else log(`no city named ${c.name} for its claim`);
  }
}
for (const p of provinces) p.bb = bboxOf(p.mp);
for (const c of cities) c.bb = bboxOf(c.mp);

// ---------- holes ----------
// A hole in a unit is another unit's enclave, a neighbour's land (North
// Korea's islands in the 图们江, the sea round 金门: bounded by OSM's
// border, outside the disputed areas), or land no unit holds (上海's farms
// in 盐城 and 宣城, slivers along China's own line). Land no unit holds goes
// to the unit round it, or, for a province, to the province of the city
// that holds it (拉萨's park in 格尔木). An enclave stays a hole: it lights
// with its own city.
const borderWays = new Set(memberIds(CHINA, 'w'));
const borderPts = new Set();
for (const file of ['china-ways', 'missing-ways'])
  for await (const f of seq(`${OSM}/${file}.geojsonseq`)) {
    if (f.properties['@type'] !== 'way' || !borderWays.has(String(f.properties['@id']))) continue;
    for (const q of f.geometry.coordinates) borderPts.add(ptKey(q));
  }
log(`the border: ${borderWays.size} ways`);
const foreign = (ring) =>
  ring.filter((q) => borderPts.has(ptKey(q))).length >= ring.length / 2 &&
  !contains(disputedAll, disputedBb, interior([[ring]]));
const holes = { foreign: 0, filled: 0, given: 0, enclaves: 0 };
const fixHoles = (units, level) => {
  const pieces = units.flatMap((u) => u.mp.map((poly) => ({ u, poly, bb: bboxOf([poly]) })));
  const pt = (pc) => (pc.pt ??= interior([pc.poly]));
  const drop = new Set(); // pieces covered once their hole is filled
  for (const u of units)
    for (const poly of u.mp) {
      if (drop.has(poly)) continue;
      const keep = [poly[0]];
      for (const hole of poly.slice(1)) {
        if (foreign(hole)) {
          holes.foreign++;
          keep.push(hole);
          continue;
        }
        const hb = bboxOf([[hole]]);
        const inside = pieces.filter((pc) => pc.poly !== poly && within(pc.bb, hb) && inRing(pt(pc), hole));
        if (inside.some((pc) => pc.u !== u)) {
          holes.enclaves++;
          keep.push(hole);
          continue;
        }
        const at = interior([[hole]]);
        const holder = level === 4 && cities.find((c) => c.province !== u.id && contains(c.mp, c.bb, at));
        const to = holder && provinces.find((q) => q.id === holder.province);
        if (to) {
          to.mp.push([[...hole].reverse()]);
          keep.push(hole);
          holes.given++;
          log(`hole in ${u.name}: ${km2([[hole]]).toFixed(1)} km² to ${to.name} (${holder.name})`);
          continue;
        }
        for (const pc of inside) drop.add(pc.poly);
        holes.filled++;
        if (km2([[hole]]) > 10) log(`hole in ${u.name}: ${km2([[hole]]).toFixed(1)} km² filled`);
      }
      poly.splice(0, poly.length, ...keep);
    }
  for (const u of units) {
    u.mp = u.mp.filter((poly) => !drop.has(poly));
    u.bb = bboxOf(u.mp);
  }
};
fixHoles(provinces, 4);
for (const c of cities) {
  const p = provinces.find((q) => q.id === c.id);
  if (p) [c.mp, c.bb] = [p.mp, p.bb];
}
fixHoles(cities, 5);
log(`holes: ${holes.foreign} a neighbour's, ${holes.filled} filled, ${holes.given} given to another province, ${holes.enclaves} enclaves`);

// ---------- overlaps ----------
// A county-level unit under a province that overlaps a city is no city of
// its own; any other overlapping piece is left out, the other city keeping
// the land (平潭综合实验区 in 福州, a scrap of 克拉玛依 in 塔城).
{
  const all = cities.flatMap((c) => c.mp.map((poly) => ({ c, poly, bb: bboxOf([poly]) })));
  const dropCity = new Set();
  const dropPiece = new Set();
  for (const a of all) {
    if (dropCity.has(a.c)) continue;
    const at = interior([a.poly]);
    const b = all.find(
      (x) => x.c !== a.c && !dropCity.has(x.c) && !dropPiece.has(x.poly) && contains([x.poly], x.bb, at)
    );
    if (!b) continue;
    if (a.c.direct) dropCity.add(a.c);
    else if (!b.c.direct) dropPiece.add(a.poly);
    else continue;
    log(`overlap: ${a.c.name} ${km2([a.poly]).toFixed(1)} km² in ${b.c.name}`);
  }
  for (const c of dropCity) cities.splice(cities.indexOf(c), 1);
  for (const c of cities) {
    c.mp = c.mp.filter((poly) => !dropPiece.has(poly));
    c.bb = bboxOf(c.mp);
  }
  const empty = cities.filter((c) => !c.mp.length);
  for (const c of empty) cities.splice(cities.indexOf(c), 1);
}

// ---------- 兵团 land ----------
// The 兵团's land (OSM's 新疆生产建设兵团) lies in pieces among 新疆's
// prefectures: farms inside them, regiments along the border, 137团's
// pasture that OSM gives to 克拉玛依. As DataV drew it, a city's piece that
// is mostly 兵团 land (and every piece of a 兵团 city) lights with the
// prefecture it shares the most edge with, its host, and when a place
// visited lies in it; not with the city OSM gives it to, which may be far
// off.
const BINGTUAN = '9437432';
const cityPieces = [];
{
  execFileSync('osmium', ['getid', '-r', `${OSM}/china-admin.pbf`, `r${BINGTUAN}`, '-o', `${OSM}/bingtuan.pbf`, '--overwrite'], { stdio: 'pipe' });
  execFileSync('osmium', ['export', `${OSM}/bingtuan.pbf`, '-a', 'type,id', '--geometry-types=polygon', '-f', 'geojsonseq', '-o', `${OSM}/bingtuan.geojsonseq`, '--overwrite'], { stdio: 'pipe' });
  let btMp = [];
  for await (const f of seq(`${OSM}/bingtuan.geojsonseq`))
    if (f.properties['@type'] === 'relation' && String(f.properties['@id']) === BINGTUAN) btMp = polys(f.geometry);
  if (!btMp.length) throw new Error(`no outline for the 兵团 (relation ${BINGTUAN})`);
  const parts = btMp.map((poly) => ({ poly, bb: bboxOf([poly]) }));
  const inBt = (q) => parts.some((x) => contains([x.poly], x.bb, q));
  // the share of a piece that is 兵团 land, from points on a grid in it
  const share = (poly) => {
    const bb = bboxOf([poly]);
    let n = 0;
    let k = 0;
    for (let i = 1; i < 16; i += 2)
      for (let j = 1; j < 16; j += 2) {
        const q = [bb[0] + ((bb[2] - bb[0]) * i) / 16, bb[1] + ((bb[3] - bb[1]) * j) / 16];
        if (!contains([poly], bb, q)) continue;
        n++;
        if (inBt(q)) k++;
      }
    return n ? k / n : inBt(interior([poly])) ? 1 : 0;
  };
  const xjCities = cities.filter((c) => c.province === XJ.id);
  for (const c of xjCities)
    c.mp.forEach((poly, k) => {
      if (share(poly) >= 0.5) cityPieces.push({ c, poly, id: `${c.id}.${k}` });
    });
  // a city mostly of 兵团 land (石河子, 可克达拉) hosts none, and all of it
  // is 兵团 land, though OSM's outline of the 兵团 misses some
  const btArea = new Map();
  for (const x of cityPieces) btArea.set(x.c, (btArea.get(x.c) ?? 0) + km2([x.poly]));
  const btCity = new Set([...btArea].filter(([c, a]) => a >= km2(c.mp) / 2).map(([c]) => c.id));
  const isBt = new Set(cityPieces.map((x) => x.poly));
  for (const c of xjCities)
    if (btCity.has(c.id))
      c.mp.forEach((poly, k) => {
        if (!isBt.has(poly)) cityPieces.push({ c, poly, id: `${c.id}.${k}` });
      });
  const want = new Set();
  for (const x of cityPieces) for (const q of x.poly[0]) want.add(ptKey(q));
  const owners = new Map();
  for (const c of xjCities)
    for (const poly of c.mp)
      for (const ring of poly)
        for (const q of ring) {
          const k = ptKey(q);
          if (!want.has(k)) continue;
          const o = owners.get(k);
          if (o) o.add(c.id);
          else owners.set(k, new Set([c.id]));
        }
  for (const x of cityPieces) {
    const n = new Map();
    for (const q of x.poly[0])
      for (const id of owners.get(ptKey(q)) ?? [])
        if (id !== x.c.id && !btCity.has(id)) n.set(id, (n.get(id) ?? 0) + 1);
    if (n.size) x.host = [...n].sort((a, b) => b[1] - a[1])[0][0];
  }
  const names = new Map(cities.map((c) => [c.id, c.name]));
  log(`兵团 land: ${cityPieces.length} pieces of ${btArea.size} cities, ${cityPieces.filter((x) => x.host).length} with a host; mostly 兵团: ${[...btCity].map((id) => names.get(id)).join('、')}`);
}

// ---------- zones a city runs on another's land ----------
// 深汕特别合作区 is 深圳's to run, but it lies in 汕尾, apart from 深圳: no
// part of 深圳 a visitor to 深圳 has seen. As a piece of 兵团 land with no
// host, it lights only when a place visited or a route lies in it. A city's
// own exclaves light with it: 克拉玛依's 独山子, 格尔木's 唐古拉山镇,
// 廊坊's 北三县.
const ZONES = [
  // [the zone, the city that runs it]
  ['9223823', '3464353'], // 深汕特别合作区, 深圳
];
{
  const isPiece = new Set(cityPieces.map((x) => x.poly));
  for (const [id, cityId] of ZONES) {
    const zone = rel.get(id);
    const c = cities.find((x) => x.id === cityId);
    const found = [];
    if (zone?.mp.length && c) {
      const bb = bboxOf(zone.mp);
      c.mp.forEach((poly, k) => {
        if (isPiece.has(poly) || !contains(zone.mp, bb, interior([poly]))) return;
        cityPieces.push({ c, poly, id: `${c.id}.${k}` });
        found.push(`${km2([poly]).toFixed(0)} km²`);
      });
    }
    // OSM may give the zone to another city one day: it lights with that
    // one then
    log(`${zone?.name ?? id}: ${found.length ? `lit on its own, ${c.name}'s ${found.join(', ')}` : `no part of ${c?.name ?? cityId} in it`}`);
  }
}
const pieceOf = new Map(cityPieces.map((x) => [x.poly, x]));

// ---------- China, one shape ----------
log('China: the provinces put together…');
const china = safeUnion(
  provinces.map((p) => p.mp),
  'China'
);
// without pinholes: slivers the union leaves where two provinces' edges
// don't quite meet, which would show as dots of border (below)
let pinholes = 0;
for (const poly of china) {
  const holes = poly.slice(1).filter((h) => km2([[h]]) >= 0.005);
  pinholes += poly.length - 1 - holes.length;
  poly.splice(1, Infinity, ...holes);
}
// and without spikes: stretches of the outline that run out and back the
// same way, no land at all, which the union leaves where DataV's line meets
// OSM's. A tile's shape drops them, and the border, drawn round the outline
// (below), would show each as a tick.
const SPIKE = (1 * Math.PI) / 180; // a turn sharper than 1° is a spike's tip
const sharp = (p, q, r) => {
  const k = Math.cos((q[1] * Math.PI) / 180);
  const [ax, ay, bx, by] = [(p[0] - q[0]) * k, p[1] - q[1], (r[0] - q[0]) * k, r[1] - q[1]];
  return (!ax && !ay) || (!bx && !by) || (ax * bx + ay * by > 0 && Math.atan2(Math.abs(ax * by - ay * bx), ax * bx + ay * by) < SPIKE);
};
let spikes = 0;
const peel = (ring) => {
  let pts = ring.slice(0, -1);
  for (let changed = true; changed && pts.length > 3; ) {
    const before = pts.length;
    const out = [];
    for (const q of pts) {
      out.push(q);
      while (out.length >= 3 && sharp(out.at(-3), out.at(-2), out.at(-1))) out.splice(-2, 1);
    }
    // round the ring's start
    while (out.length > 3 && sharp(out.at(-2), out.at(-1), out[0])) out.pop();
    while (out.length > 3 && sharp(out.at(-1), out[0], out[1])) out.shift();
    spikes += before - out.length;
    changed = out.length < before;
    pts = out;
  }
  return [...pts, pts[0]];
};
for (const poly of china) poly.splice(0, Infinity, ...poly.map(peel));
log(`China: ${km2(china).toFixed(0)} km², ${china.length} parts, ${pinholes} pinholes filled, ${spikes} points of spikes taken off`);

// ---------- the report, for the next build to be checked against ----------
const report = { provinces: {}, cities: {}, lines: {} };
for (const p of provinces) {
  const mine = cities.filter((c) => c.province === p.id);
  report.provinces[p.id] = { name: p.name, km2: Math.round(km2(p.mp)), cities: mine.length };
}
for (const c of cities) report.cities[c.id] = { name: c.name, province: c.province, km2: Math.round(km2(c.mp)) };

// ---------- lines ----------
// Each boundary way at the lowest level of the relations it bounds: 2 the
// border, 4 a province line (香港's and 澳门's, level 2 in OSM, too). Left
// out: ways marked as at sea, ways of China's alone that DataV's land
// doesn't hold the middle of (at sea, unmarked), and the border in the
// disputed areas, where DataV's line runs instead. A way China's outline
// shares with a neighbour's is on land, though DataV's coarse outline may
// miss its middle.
//
// The maps draw the border from these; of the province lines, only those
// the basemap leaves out or hides, marked: 香港's and 澳门's (hkmo), which
// it doesn't draw, and those in or by the disputed areas (claimed), where
// it marks its own as disputed (basemap.ts).
const members = new Map();
const levelOf = new Map([[CHINA, 2]]);
for (const p of provinces) levelOf.set(p.id, 4);
for (const c of cities) if (!levelOf.has(c.id)) levelOf.set(c.id, 5);
const HKMO = new Set([byIso('CN-HK').id, byIso('CN-MO').id]);
for (const [id, lv] of levelOf)
  for (const w of memberIds(id, 'w')) {
    const was = members.get(w);
    members.set(w, {
      level: Math.min(was?.level ?? 9, lv),
      hkmo: (was?.hkmo ?? false) || HKMO.has(id),
      // the provinces it bounds: two for a line between them
      provinces: (was?.provinces ?? 0) + (lv === 4 ? 1 : 0),
    });
  }
const shared = new Set();
for (const [id, r] of rels)
  if (id !== CHINA && r.tags.includes('admin_level=2') && r.tags.includes('boundary=administrative'))
    for (const w of memberIds(id, 'w')) shared.add(w);
const dvLand = datav('100000_full.json').filter((f) => typeof f.adcode === 'number');
for (const f of dvLand) f.bb = bboxOf(f.mp);
const onLand = (p) => dvLand.some((f) => contains(f.mp, f.bb, p));
const inDisputed = (p) => disputed.some((d) => contains(d, bboxOf(d), p));
const nearDisputed = polys(
  buffer({ type: 'Feature', properties: {}, geometry: { type: 'MultiPolygon', coordinates: disputedAll } }, 10, { units: 'kilometers' }).geometry
);
const nearDisputedBb = bboxOf(nearDisputed);
const lines = createWriteStream(`${OUT}/lines.geojsonseq`);
const count = { province: 0, runs: 0, sea: 0 };
const km = { border: 0, province: 0 };
const seen = new Set();
// China's border ways on land, OSM's: they only tell where its outline is
// a border (below)
const landBorder = [];
for (const file of ['china-ways', 'missing-ways'])
  for await (const f of seq(`${OSM}/${file}.geojsonseq`)) {
    const id = String(f.properties['@id']);
    if (f.properties['@type'] !== 'way' || seen.has(id)) continue;
    const m = members.get(id);
    if (!m) continue;
    seen.add(id);
    if (f.properties.maritime === 'yes') continue;
    const level = m.level === 2 && m.hkmo ? 4 : m.level;
    if (level > 4) continue;
    const c = f.geometry.coordinates;
    const mid = c[Math.floor(c.length / 2)];
    if (!(level === 2 && shared.has(id)) && !onLand(mid)) {
      count.sea++;
      continue;
    }
    if (level === 2) {
      if (!(inDisputed(mid) && !chinaAlong.has(id))) landBorder.push(c);
      continue;
    }
    const properties = { level };
    if (m.hkmo) properties.hkmo = true;
    // a line between two provinces by the disputed areas (新疆 and 西藏's in
    // 阿克赛钦); one province's edge there is no line between provinces
    if (m.provinces > 1 && c.some((q) => contains(nearDisputed, nearDisputedBb, q))) properties.claimed = true;
    lines.write(`${JSON.stringify({ type: 'Feature', properties, geometry: f.geometry })}\n`);
    count.province++;
    km.province += pathKm(c);
  }
// China's border: its lit outline itself, where that runs on land, so that
// the line and the lit edge are one. On land: within BY of China's border
// ways, or in the disputed areas and 10 km round them, where the outline is
// China's own line (DataV's) or OSM's, whichever lies further out. The coast
// and the rivers' mouths are no border.
{
  const BY = 0.3; // km
  const CELL = 0.02; // degrees
  const cells = new Map();
  const cellOf = (x, y) => `${Math.floor(x / CELL)},${Math.floor(y / CELL)}`;
  for (const c of landBorder)
    for (let i = 1; i < c.length; i++) {
      const [p, q] = [c[i - 1], c[i]];
      for (let x = Math.floor(Math.min(p[0], q[0]) / CELL); x <= Math.floor(Math.max(p[0], q[0]) / CELL); x++)
        for (let y = Math.floor(Math.min(p[1], q[1]) / CELL); y <= Math.floor(Math.max(p[1], q[1]) / CELL); y++) {
          const k = `${x},${y}`;
          if (!cells.has(k)) cells.set(k, []);
          cells.get(k).push([p, q]);
        }
    }
  // km from a point to a segment, flat over these short distances
  const kmTo = ([x, y], [[x1, y1], [x2, y2]]) => {
    const kx = 111.32 * Math.cos((y * Math.PI) / 180);
    const [ax, ay, bx, by] = [(x1 - x) * kx, (y1 - y) * 110.57, (x2 - x) * kx, (y2 - y) * 110.57];
    const [dx, dy] = [bx - ax, by - ay];
    const t = dx || dy ? Math.max(0, Math.min(1, -(ax * dx + ay * dy) / (dx * dx + dy * dy))) : 0;
    return Math.hypot(ax + t * dx, ay + t * dy);
  };
  const byWay = ([x, y]) => {
    const [cx, cy] = cellOf(x, y).split(',').map(Number);
    for (let i = -1; i <= 1; i++)
      for (let j = -1; j <= 1; j++)
        for (const seg of cells.get(`${cx + i},${cy + j}`) ?? []) if (kmTo([x, y], seg) <= BY) return true;
    return false;
  };
  const onBorder = (p, q) => {
    const m = [(p[0] + q[0]) / 2, (p[1] + q[1]) / 2];
    return contains(nearDisputed, nearDisputedBb, m) || byWay(m);
  };
  for (const poly of china)
    for (const ring of poly) {
      // from a vertex off the border, so that no run is cut in two where the
      // ring starts
      let start = ring.findIndex((p, i) => i > 0 && !onBorder(ring[i - 1], p));
      if (start < 0) start = 1;
      const n = ring.length - 1;
      let run = [];
      const flush = () => {
        if (run.length > 1) {
          lines.write(`${JSON.stringify({ type: 'Feature', properties: { level: 2 }, geometry: { type: 'LineString', coordinates: run } })}\n`);
          count.runs++;
          km.border += pathKm(run);
        }
        run = [];
      };
      for (let k = 0; k < n; k++) {
        const i = ((start + k - 1) % n) + 1;
        const [p, q] = [ring[i - 1], ring[i]];
        if (!onBorder(p, q)) {
          flush();
          continue;
        }
        if (!run.length) run.push(p);
        run.push(q);
      }
      flush();
    }
}
await new Promise((r) => lines.end(r));
report.lines = {
  border: { runs: count.runs, km: Math.round(km.border) },
  province: { ways: count.province, km: Math.round(km.province) },
};
log(`lines: the border ${count.runs} runs of China's outline, ${Math.round(km.border)} km; province lines ${count.province} ways, ${Math.round(km.province)} km; ${count.sea} at sea left out`);

// ---------- regions, for the tiles ----------
{
  const regions = createWriteStream(`${OUT}/regions.geojsonseq`);
  const put = (properties, mp) =>
    mp.length &&
    regions.write(`${JSON.stringify({ type: 'Feature', properties, geometry: { type: 'MultiPolygon', coordinates: mp } })}\n`);
  put({ level: 2, osm: 'CN', name: '中国' }, china);
  for (const p of provinces) put({ level: 4, osm: p.id, name: p.name }, p.mp);
  for (const c of cities) {
    put({ level: 5, osm: c.id, name: c.name }, c.mp.filter((poly) => !pieceOf.has(poly)));
    for (const x of cityPieces.filter((y) => y.c === c))
      put({ level: 5, osm: c.id, name: c.name, piece: x.id, ...(x.host ? { host: x.host } : {}) }, [x.poly]);
  }
  await new Promise((r) => regions.end(r));
}

// ---------- units.json, for the site's build ----------
// The provinces and cities, and a city's shapes simplified to about 50 m,
// as polylines ([lat, lon], 5 places): one line each, so a month's changes
// stay small in git.
{
  const shapes = [];
  const encode = (mp) =>
    mp
      .map((poly) =>
        poly
          .map((ring) => simplify(ring, 0.0005))
          .filter((ring) => ring.length >= 4)
          .map((ring) => polyline.encode(ring.map(([x, y]) => [y, x]), 5))
      )
      .filter((poly) => poly.length);
  const byId = (a, b) => a.localeCompare(b, 'en', { numeric: true });
  for (const c of [...cities].sort((a, b) => byId(a.id, b.id))) {
    shapes.push([c.id, null, null, encode(c.mp.filter((poly) => !pieceOf.has(poly)))]);
    for (const x of cityPieces.filter((y) => y.c === c).sort((a, b) => byId(a.id, b.id)))
      shapes.push([c.id, x.id, x.host ?? null, encode([x.poly])]);
  }
  const date = readFileSync(`${OSM}/date.txt`, 'utf8').trim();
  const row = (v) => JSON.stringify(v);
  const text = [
    `{"date":${row(date)},`,
    '"provinces":{',
    [...provinces]
      .sort((a, b) => byId(a.id, b.id))
      .map((p) => `${row(p.id)}:${row([p.name, p.iso])}`)
      .join(',\n'),
    '},',
    '"cities":{',
    [...cities]
      .sort((a, b) => byId(a.id, b.id))
      .map((c) => `${row(c.id)}:${row([c.name, c.province])}`)
      .join(',\n'),
    '},',
    '"shapes":[',
    shapes.filter((s) => s[3].length).map(row).join(',\n'),
    ']}',
    '',
  ].join('\n');
  writeFileSync(`${OUT}/units.json`, text);
  report.date = date;
  log(`units.json: ${provinces.length} provinces, ${cities.length} cities, ${shapes.length} shapes, ${(text.length / 1e6).toFixed(1)} MB`);
}

// ---------- the zone where the basemap's lines give way ----------
{
  const simple = (mp, tol) =>
    mp.map((p) => p.map((r) => simplify(r, tol))).filter((p) => p[0].length >= 4 && ringKm2(p[0]) > 1);
  const parts = [];
  for (const part of simple(china, 0.02)) {
    if (ringKm2(part[0]) < 10) continue;
    let g;
    try {
      g = polys(buffer({ type: 'Feature', properties: {}, geometry: { type: 'Polygon', coordinates: [part[0]] } }, 5, { units: 'kilometers' }).geometry);
    } catch {
      g = null;
    }
    // turf can't buffer every part: its box, then
    if (!g?.length) {
      const [x0, y0, x1, y1] = bboxOf([part]);
      g = [[[[x0 - 0.05, y0 - 0.05], [x1 + 0.05, y0 - 0.05], [x1 + 0.05, y1 + 0.05], [x0 - 0.05, y1 + 0.05], [x0 - 0.05, y0 - 0.05]]]];
    }
    parts.push(g);
  }
  const round = (r) => r.map(([x, y]) => [+x.toFixed(3), +y.toFixed(3)]);
  const shape = (mp) => ({ type: 'MultiPolygon', coordinates: simple(mp, 0.01).map((p) => p.map(round)) });
  const grow = (ring, km) =>
    polys(buffer({ type: 'Feature', properties: {}, geometry: { type: 'Polygon', coordinates: [closed(ring)] } }, km, { units: 'kilometers' }).geometry);
  const box = ([x0, y0, x1, y1]) => [[[[x0, y0], [x1, y0], [x1, y1], [x0, y1], [x0, y0]]]];
  const zoneMp = safeUnion(parts, 'zone');
  const nepal = Object.values(areas.nepal);
  // the disputed areas China holds: there the basemap's other lines are
  // China's own
  const HELD = ['阿克赛钦'];
  const claimsMp = safeUnion([areas.southTibet, ...Object.values(areas.others)].map((r) => grow(r, 8)), 'claims');
  const foreignMp = safeUnion(
    [areas.southTibet, ...Object.entries(areas.others).filter(([name]) => !HELD.includes(name)).map(([, r]) => r)].map((r) => grow(r, 8)),
    'foreign'
  );
  const out = {
    // the disputed areas but those China holds, and 8 km round them:
    // India's and Bhutan's state and district lines in the places China
    // claims, which give way
    foreign: shape(foreignMp),
    // China and 5 km round it, the disputed areas and 8 km round them,
    // Arunachal and the disputed places between India and Nepal, where the
    // maps hide every line the basemap marks disputed: Carto's tiles put a
    // tile's disputed lines in one feature, which can only be hidden whole
    wide: shape(safeUnion([zoneMp, claimsMp, [[closed(ARUNACHAL)]], ...nepal.map((r) => box(r.box))], 'wide')),
    // 藏南 and 8 km round it, where the maps hide the places not named in
    // Chinese
    south: shape(grow(areas.southTibet, 8)),
    // 台湾 and 澎湖, whose counties the basemap draws as provinces
    taiwan: { type: 'MultiPolygon', coordinates: box([119.2, 21.8, 122.3, 25.45]) },
  };
  writeFileSync(`${OUT}/zone.json`, `${JSON.stringify(out)}\n`);
  log(`zone: foreign ${out.foreign.coordinates.length} parts, wide ${out.wide.coordinates.length}`);
}
writeFileSync(`${OUT}/report.json`, `${JSON.stringify(report, null, 1)}\n`);
log('done');
