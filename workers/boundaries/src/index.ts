// Serves the vector tiles of China's boundaries (scripts/boundaries/) from
// the PMTiles files in R2, one for each build, at
//
//   https://boundaries.example.com/<version>/<z>/<x>/<y>.pbf
//
// version being the OpenStreetMap data's date and the start of the file's
// SHA-256, 2026-11-24-1a2b3c4d (src/static/boundaries/tiles.json names the
// one the site uses): a build of the same data made again is a version of
// its own. A version's tiles never change, so browsers and Cloudflare's
// cache keep them for a year.
//
// The builds are china/<version>.pmtiles in the bucket, which publish.sh
// keeps down to those in use. One put by hand in kept/ stays, for another
// site on the same Worker (a demo with other countries lit), at
//
//   https://boundaries.example.com/kept/<version>/<z>/<x>/<y>.pbf
import {
  Compression,
  PMTiles,
  ResolvedValueCache,
  type RangeResponse,
  type Source,
} from 'pmtiles';

interface Env {
  BUCKET: R2Bucket;
}

// a PMTiles file in R2, read a range at a time
class R2Source implements Source {
  constructor(
    private bucket: R2Bucket,
    private key: string
  ) {}

  getKey() {
    return this.key;
  }

  async getBytes(offset: number, length: number): Promise<RangeResponse> {
    const object = await this.bucket.get(this.key, {
      range: { offset, length },
    });
    if (!object) throw new Error(`no ${this.key}`);
    return { data: await object.arrayBuffer(), etag: object.etag };
  }
}

// The headers and directories this isolate has read, of every archive: what
// has arrived, not the promise of it. PMTiles' own default keeps the
// promise of a read for the next request to wait on, and here a read
// belongs to the request that began it: when that request was dropped
// half-way (the map had moved on), the promise never settled, and every
// later tile under that directory failed (error 1101) for as long as the
// isolate lived.
const DIRECTORIES = new ResolvedValueCache(100);
const archiveOf = (env: Env, file: string) =>
  new PMTiles(new R2Source(env.BUCKET, file), DIRECTORIES);
const CORS = { 'Access-Control-Allow-Origin': '*' };
// what goes wrong on the way to a tile is answered, not thrown: the browser
// gets a status it may read (the runtime's own error page has no CORS
// header), and nothing of it is kept
const failed = (status: number, text: string) =>
  new Response(text, {
    status,
    headers: { ...CORS, 'Cache-Control': 'no-store' },
  });

const TILE =
  /^\/(kept\/)?(\d{4}-\d{2}-\d{2}-[0-9a-f]{8})\/(\d{1,2})\/(\d+)\/(\d+)\.pbf$/;
// What the cache's entries are filed under. A build deleted from R2 is
// still served from the cache, where its tiles stay for up to their year.
// To take one off line at once (its version got out, and the tiles tell
// which countries are lit): put the file in R2 under another version, move
// the site onto it (tiles.json), delete the old file, then raise this and
// deploy. The cache has nothing under the new name, so the old version is
// gone and the others start cold.
const SHELF = 'shelf-2';

export default {
  async fetch(request, env, ctx): Promise<Response> {
    if (request.method === 'OPTIONS')
      return new Response(null, {
        headers: {
          ...CORS,
          'Access-Control-Allow-Methods': 'GET, HEAD',
          'Access-Control-Max-Age': '86400',
        },
      });
    if (request.method !== 'GET' && request.method !== 'HEAD')
      return new Response('Method not allowed', { status: 405, headers: CORS });
    const url = new URL(request.url);
    const match = TILE.exec(url.pathname);
    if (!match)
      return new Response('Not found', { status: 404, headers: CORS });

    const cache = caches.default;
    const key = new Request(`${url.origin}/${SHELF}${url.pathname}`);
    const cached = await cache.match(key);
    if (cached) return cached;

    const [, kept, version, z, x, y] = match;
    const file = `${kept ?? 'china/'}${version}.pmtiles`;
    const archive = archiveOf(env, file);
    let header;
    try {
      header = await archive.getHeader();
    } catch {
      // no such version (yet)
      return failed(404, 'No such version');
    }
    const headers = new Headers({
      ...CORS,
      'Content-Type': 'application/x-protobuf',
      'Cache-Control': 'public, max-age=31536000, immutable',
    });
    let tile;
    try {
      tile = await archive.getZxy(Number(z), Number(x), Number(y));
    } catch (error) {
      console.error(`${url.pathname}: ${String(error)}`);
      return failed(503, 'The tile could not be read');
    }
    let response: Response;
    if (!tile) {
      // nothing of China's in this tile
      response = new Response(null, { status: 204, headers });
    } else {
      // tippecanoe gzips the tiles and getZxy() unzips them: the runtime
      // gzips them again for the header (its default encodeBody). Sent
      // unzipped under that header, as with encodeBody 'manual', a tile
      // failed in the browser until the cache's copy (zipped) took over.
      if (header.tileCompression === Compression.Gzip)
        headers.set('Content-Encoding', 'gzip');
      response = new Response(tile.data, { headers });
    }
    ctx.waitUntil(cache.put(key, response.clone()).catch(() => {}));
    return response;
  },
} satisfies ExportedHandler<Env>;
