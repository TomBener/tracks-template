// This site's own settings. Everything that is this site's and no other's
// is in src/static (these settings, bikes.ts, the data and the tests of
// it), public/streams, sync/data.db and
// workers/boundaries/cloudflare.config.ts; the rest of the repo is the same
// for every site made from the template.
//
// Plain constants only: vite.config.ts and the scripts read this file too.

/** Mapbox's public token (pk.), with URL restrictions set to the site's
 * addresses: mapbox-gl asks for one, and the satellite images and the 3D
 * terrain come from Mapbox with it. Not the account's default public
 * token, which takes no URL restrictions
 * (https://github.com/yihong0618/running_page/issues/643#issuecomment-2042668580).
 *
 * The demo site's own token is not here: its build is given it as
 * VITE_MAPBOX_TOKEN (src/utils/const.ts), as the template is public. */
export const MAPBOX_TOKEN = 'pk.your-mapbox-public-token';

/** The day of the last journey the Fog of World footprint shows (its files
 * keep no dates, src/static/fog-of-world): the tab draws the journeys up
 * to it over the footprint. Set it to the day your footprint ends. */
export const FOG_UNTIL = '2019-12-31';
