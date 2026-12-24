// Prints, one a line, the relations fetch.sh fetches whole from the
// OpenStreetMap API: China's provinces, their cities and 台湾's counties
// that osmium couldn't make an outline of from Geofabrik's extracts, as
// some of their ways lie beyond them (西藏, 福建, 高雄); and Arunachal
// Pradesh, India's, whose edges with Bhutan and Myanmar are 藏南's
// (build.mjs).
//
//   node scripts/boundaries/missing.mjs > .boundaries/osm/missing.txt
import { createReadStream, readFileSync } from 'node:fs';
import readline from 'node:readline';

const ROOT = new URL('../../', import.meta.url);
const OSM = `${process.env.BOUNDARIES_WORK ?? new URL('.boundaries', ROOT).pathname}/osm`;

const built = async (file) => {
  const ids = new Set();
  const rl = readline.createInterface({ input: createReadStream(file), crlfDelay: Infinity });
  for await (const line of rl) {
    const m = /"@type":"relation","@id":(\d+)/.exec(line) ?? /"@id":(\d+),"@type":"relation"/.exec(line);
    if (m) ids.add(m[1]);
  }
  return ids;
};
const relations = (file) => {
  const out = new Map();
  for (const line of readFileSync(file, 'utf8').split('\n')) {
    if (!line.startsWith('r')) continue;
    const tags = Object.fromEntries(
      (/ T(\S*)/.exec(line)?.[1] ?? '')
        .split(',')
        .filter(Boolean)
        .map((kv) => [kv.slice(0, kv.indexOf('=')), kv.slice(kv.indexOf('=') + 1)])
    );
    const members = (/ M(\S*)/.exec(line)?.[1] ?? '').split(',').filter(Boolean);
    out.set(line.slice(1, line.indexOf(' ')), { tags, members });
  }
  return out;
};

const want = new Set();
{
  const have = await built(`${OSM}/china-areas.geojsonseq`);
  const rels = relations(`${OSM}/china-rels.opl`);
  for (const [id, r] of rels) {
    const iso = r.tags['ISO3166-2'] ?? '';
    if (!/^CN-/.test(iso) || iso === 'CN-TW' || !['3', '4'].includes(r.tags.admin_level)) continue;
    if (!have.has(id)) want.add(id);
    for (const m of r.members) {
      if (!m.startsWith('r') || !m.endsWith('@subarea')) continue;
      const sub = m.slice(1, m.indexOf('@'));
      if (rels.get(sub)?.tags.admin_level === '5' && !have.has(sub)) want.add(sub);
    }
  }
}
{
  const have = await built(`${OSM}/taiwan-areas.geojsonseq`);
  for (const [id, r] of relations(`${OSM}/taiwan-rels.opl`))
    if (r.tags.admin_level === '4' && /^TW-/.test(r.tags['ISO3166-2'] ?? '') && !have.has(id)) want.add(id);
}
want.add('2027346'); // Arunachal Pradesh
for (const id of want) console.log(id);
