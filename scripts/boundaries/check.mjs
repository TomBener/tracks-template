// Compares a build's report ($BOUNDARIES_WORK/out/report.json) with the one
// published last (src/static/boundaries/report.json), before anything is
// uploaded. A broken build or an edit gone wrong in OpenStreetMap shows as
// a province, city or US state gone or new, an area much changed, or lines
// lost: the borders and China's province lines are the tiles' own, the
// basemap's hidden, so a lost line is no line at all; the world's borders
// (world.py) go by their length, and a country lit abroad mustn't go. Any of these
// stops the monthly run (exit 1) with the differences; after a look, run
// it by hand with "accept" to publish them anyway.
//
//   node scripts/boundaries/check.mjs
import { existsSync, readFileSync } from 'node:fs';

const ROOT = new URL('../../', import.meta.url);
const WORK = process.env.BOUNDARIES_WORK ?? new URL('.boundaries', ROOT).pathname;
const LAST = new URL('src/static/boundaries/report.json', ROOT);
const now = JSON.parse(readFileSync(`${WORK}/out/report.json`, 'utf8'));

const problems = [];
if (Object.keys(now.provinces).length !== 34)
  problems.push(`${Object.keys(now.provinces).length} provinces, not 34`);
// China's land border is about 22,800 km
if (now.lines.border.km < 22000) problems.push(`the border is only ${now.lines.border.km} km long`);
// the world's other borders on land, about 230,000 km
if (!now.world) problems.push('no borders abroad: run world.py build');
else if (now.world.km < 200000) problems.push(`the borders abroad are only ${now.world.km} km long`);
// the US, lit state by state (world.py): its 50 states and DC
const states = Object.keys(now.world?.states ?? {}).length;
if (now.world?.countries.includes('US') && states !== 51) problems.push(`${states} states of the US, not 51`);

if (existsSync(LAST)) {
  const last = JSON.parse(readFileSync(LAST, 'utf8'));
  const units = (before, after, share, least) => {
    for (const [id, u] of Object.entries(before))
      if (!after[id]) problems.push(`${u.name} (${id}) is gone`);
    for (const [id, u] of Object.entries(after)) {
      const was = before[id];
      if (!was) problems.push(`${u.name} (${id}) is new`);
      else if (Math.abs(u.km2 - was.km2) > Math.max(least, was.km2 * share))
        problems.push(`${u.name}: ${was.km2} km² → ${u.km2} km²`);
    }
  };
  units(last.provinces, now.provinces, 0.01, 100);
  units(last.cities, now.cities, 0.03, 100);
  // a report from before the states were in the tiles has none
  if (last.world?.states && now.world?.states) units(last.world.states, now.world.states, 0.01, 100);
  for (const [kind, share] of [['border', 0.01], ['province', 0.02]]) {
    const was = last.lines[kind].km;
    const is = now.lines[kind].km;
    if (Math.abs(is - was) > was * share)
      problems.push(`${kind === 'border' ? 'the border' : 'the province lines'}: ${was} km → ${is} km`);
  }
  // a report from before the world's borders were in the tiles has none
  if (last.world && now.world) {
    const [was, is] = [last.world.km, now.world.km];
    if (Math.abs(is - was) > was * 0.01) problems.push(`the borders abroad: ${was} km → ${is} km`);
    for (const country of last.world.countries)
      if (!now.world.countries.includes(country)) problems.push(`${country} is no longer lit`);
  }
  console.log(`OpenStreetMap of ${now.date}, against ${last.date}`);
}

if (problems.length) {
  console.log(`${problems.length} differences:\n${problems.map((p) => `- ${p}`).join('\n')}`);
  if (process.env.ACCEPT !== 'true') process.exit(1);
  console.log('accepted');
} else console.log('no great differences');
