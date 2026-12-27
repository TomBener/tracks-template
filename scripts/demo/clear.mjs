// Empties the demo data the template comes with, so that a site made from
// it starts with nothing of the made-up person's:
//
//   node scripts/demo/clear.mjs
//
// It leaves no activity, no journey, no bike, no Mapbox token, and points
// the boundary tiles at a placeholder address (a site builds its own:
// README, 用这个模板建自己的网站). Run it once, before the first sync: it
// asks nothing and empties whatever is there.
import { readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const at = (path) => fileURLToPath(new URL(`../../${path}`, import.meta.url));
const write = (path, text) => writeFileSync(at(path), text);

write('src/static/activities.json', '[]\n');
for (const name of readdirSync(at('public/streams')))
  rmSync(at(`public/streams/${name}`));
// git keeps no empty folder
write('public/streams/.gitkeep', '');

// the three CSVs: their column names, and no rows
for (const name of ['legs', 'places', 'names']) {
  const file = `src/static/travel/${name}.csv`;
  write(file, `${readFileSync(at(file), 'utf8').split(/\r?\n/)[0]}\n`);
}

write(
  'src/static/bikes.ts',
  `import type { Bike } from '@/utils/bikes';
import type { Activity } from '@/utils/utils';

// This site's bikes (src/utils/bikes.ts counts the rides of each): which
// they are, which is which on Strava, and which one a ride with no bike
// picked there was on.

// the bike still ridden first, then the others by when they were last
// ridden
export const OWN_BIKES: Bike[] = [
  // { key: 'road', name: 'Giant TCR', current: true },
];

// the bikes on Strava by gear id (the number in the address of the bike's
// page there, strava.com/bikes/<id>), e.g. { 12345678: 'road' }
export const ON_STRAVA: Record<number, string> = {};

/** The bike of a ride with none picked on Strava: one of OWN_BIKES' keys,
 * or "other" (a shared, borrowed or rented bike). Add rules by the date or
 * the place (activity.start_date_local, activity.location_country). */
export const inferBike = (_activity: Activity): string => 'other';
`
);

const site = 'src/static/site.ts';
write(
  site,
  readFileSync(at(site), 'utf8').replace(
    /(export const MAPBOX_TOKEN =\s*)'[^']*'/,
    "$1'pk.your-mapbox-public-token'"
  )
);

// no country lit (the boundaries workflow lights those of the journeys)
write('src/static/boundaries/countries.json', '{}\n');
const report = 'src/static/boundaries/report.json';
const built = JSON.parse(readFileSync(at(report), 'utf8'));
built.world.countries = [];
write(report, `${JSON.stringify(built, null, 1)}\n`);
// the tiles' address is their domain and their version: neither stays (of
// the version only the data's date, which units.json has too)
const tiles = 'src/static/boundaries/tiles.json';
write(
  tiles,
  readFileSync(at(tiles), 'utf8')
    .replace(
      /"tiles": "https:\/\/[^/"]+\/(?:kept\/)?/,
      '"tiles": "https://boundaries.example.com/'
    )
    .replace(/(\d{4}-\d{2}-\d{2})-[0-9a-f]{8}/g, '$1-00000000')
);
write(
  'src/static/exceptions.json',
  `${JSON.stringify({ unrecorded: [], near: [], short: [], apart: [], keepJoined: {} }, null, 2)}\n`
);

console.log('the demo data is gone: the site is empty');
