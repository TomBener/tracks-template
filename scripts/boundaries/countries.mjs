// Prints the countries the maps light, but China, by their ISO codes: those
// a journey reached (src/static/travel/), which the activities' are among.
// world.py fetches their areas from Overture into the boundary tiles; a
// test checks the tiles have every one.
//
//   node scripts/boundaries/countries.mjs > .boundaries/overture/countries.txt

import { readFileSync } from 'node:fs';
import { buildDataset } from '../../src/utils/travel/dataset.ts';

const read = (name) =>
  readFileSync(new URL(`../../src/static/travel/${name}.csv`, import.meta.url), 'utf8');
const { data, errors } = buildDataset({ legs: read('legs'), places: read('places') });
if (errors.length) {
  console.error(errors.join('\n'));
  process.exit(1);
}
const reached = new Set(
  data.journeys.flatMap((j) => j.route).map((id) => data.places[id].country)
);
reached.delete('CN');
console.log([...reached].sort().join(' '));
