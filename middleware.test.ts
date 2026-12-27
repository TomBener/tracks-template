/// <reference types="node" />
import { readdirSync } from 'node:fs';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import middleware from './middleware';

const SITE = 'https://tracks.example';
const PASSWORD = 'correct horse';
const DAY = 60 * 60 * 24;

const get = (path: string, cookie?: string) =>
  middleware(
    new Request(SITE + path, { headers: cookie ? { cookie } : undefined })
  );

const post = (path: string, fields: Record<string, string>, cookie?: string) =>
  middleware(
    new Request(SITE + path, {
      method: 'POST',
      body: new URLSearchParams(fields),
      headers: cookie ? { cookie } : undefined,
    })
  );

// the cookies a response sets, as the browser sends them back
const cookiesOf = (response: Response | undefined) => {
  if (!response) return [];
  const raw = response.headers.getSetCookie?.() ?? [];
  return raw.map((c) => c.split(';')[0]);
};

const cookieHeaderOf = (response: Response | undefined) => {
  const list = cookiesOf(response);
  return list.length ? list.join('; ') : undefined;
};

const authCookieOf = (response: Response | undefined) =>
  cookiesOf(response).find((c) => c.startsWith('__Host-tracks_auth='));

const scopeCookieOf = (response: Response | undefined) =>
  cookiesOf(response).find((c) => c.startsWith('__Host-tracks_scope='));

const maxAgeOf = (response: Response | undefined) =>
  Number(
    /Max-Age=(\d+)/.exec(response?.headers.getSetCookie?.()[0] ?? '')?.[1]
  );

const signIn = async () =>
  cookieHeaderOf(await post('/__login', { password: PASSWORD, next: '/' }));

// a link made on the owner's page, as the address it opens
const makeLink = async (days = '7', scope?: 'sport' | 'all') => {
  const fields: Record<string, string> = { days };
  if (scope) fields.scope = scope;
  const response = await post('/__share', fields, await signIn());
  const html = (await response?.text()) ?? '';
  const link = /id="link" readonly value="([^"]+)"/.exec(html)?.[1] ?? '';
  expect(link.startsWith(`${SITE}/?key=`)).toBe(true);
  return link.slice(SITE.length);
};

// opens a link and gives back the cookie header it signs the visitor in with
const visit = async (address: string, cookie?: string) =>
  cookieHeaderOf(await get(address, cookie));

const keyOf = (address: string) =>
  new URLSearchParams(address.split('?')[1]).get('key') ?? '';

const later = (seconds: number) =>
  vi.setSystemTime(Date.now() + seconds * 1000);

beforeEach(() => {
  vi.stubEnv('SITE_PASSWORD', PASSWORD);
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(new Date('2026-12-01T12:00:00Z'));
});

afterEach(() => {
  vi.unstubAllEnvs();
  vi.useRealTimers();
});

describe('a public site', () => {
  it('opens every address to everyone with SITE_PUBLIC=1, password or not', async () => {
    vi.stubEnv('SITE_PUBLIC', '1');
    expect(await get('/travel/all')).toBeUndefined();
    expect(await get('/__share')).toBeUndefined();
    vi.stubEnv('SITE_PASSWORD', '');
    expect(await get('/')).toBeUndefined();
  });

  it('is only that: any other value, or none, leaves the site closed', async () => {
    vi.stubEnv('SITE_PUBLIC', 'true');
    expect((await get('/'))?.status).toBe(401);
    vi.stubEnv('SITE_PUBLIC', '');
    vi.stubEnv('SITE_PASSWORD', '');
    expect((await get('/'))?.status).toBe(503);
  });
});

describe('what is open to everyone', () => {
  // public/ but the activities' samples
  const open = [
    '/robots.txt',
    ...readdirSync(new URL('./public/images', import.meta.url)).map(
      (name) => `/images/${name}`
    ),
  ];

  it("is robots.txt and the password page's icons", async () => {
    expect(open.length).toBeGreaterThan(1);
    for (const path of open) expect(await get(path)).toBeUndefined();
    expect(await get('/images/favicon.svg?v=2')).toBeUndefined();
  });

  // none of these is a file, so Vercel would answer each with the site's
  // first page, which names the data files
  it('is no address that only starts like them', async () => {
    for (const path of [
      '/images',
      '/images/',
      '/imagesx',
      '/images/none.png',
      '/images/favicon.svgx',
      '/images/favicon.svg/',
      '/images/favicon.svg/x',
      '/Images/favicon.svg',
      '/images%2Ffavicon.svg',
      '/images/%66avicon.svg',
      '/robots.txtx',
      '/robotsXtxt',
      '/robots.txt/',
      '/_vercel',
      '/_vercelx',
      '/_vercel/x',
      '/_vercel/insights/script.js',
    ]) {
      expect((await get(path))?.status).toBe(401);
    }
  });

  it("is none of the site's data", async () => {
    for (const path of [
      '/',
      '/streams/12345.json',
      '/assets/index-abc12345.js',
      '/assets/routes-2025-abc12345.json',
      '/images/../streams/12345.json',
      '/images/..%2Fstreams/12345.json',
    ]) {
      expect((await get(path))?.status).toBe(401);
    }
  });
});

describe('the password', () => {
  it('is asked for everywhere', async () => {
    const response = await get('/travel/all');
    expect(response?.status).toBe(401);
    expect(await response?.text()).toContain('请输入密码访问');
  });

  it('signs the owner in for a year with full access and goes back where they were going', async () => {
    const response = await post('/__login', {
      password: PASSWORD,
      next: '/travel/all',
    });
    expect(response?.status).toBe(303);
    expect(response?.headers.get('location')).toBe('/travel/all');
    expect(maxAgeOf(response)).toBe(365 * DAY);
    expect(scopeCookieOf(response)).toBe('__Host-tracks_scope=all');
    const cookies = cookieHeaderOf(response);
    expect(await get('/travel/all', cookies)).toBeUndefined();
    expect(await get('/assets/travel/data-1234.json', cookies)).toBeUndefined();
  });

  it('turns a wrong one away', async () => {
    const response = await post('/__login', { password: 'nope', next: '/' });
    expect(response?.status).toBe(401);
    expect(await response?.text()).toContain('密码不对');
  });

  it('signs out everyone when it changes, links included', async () => {
    const owner = await signIn();
    const sportVisitor = await visit(await makeLink('7', 'sport'));
    const allVisitor = await visit(await makeLink('7', 'all'));
    vi.stubEnv('SITE_PASSWORD', 'a new one');
    expect((await get('/', owner))?.status).toBe(401);
    expect((await get('/', sportVisitor))?.status).toBe(401);
    expect((await get('/travel', allVisitor))?.status).toBe(401);
  });
});

describe('making links', () => {
  it('is for the owner only', async () => {
    expect((await get('/__share'))?.status).toBe(401);
    const visitor = await visit(await makeLink('7', 'all'));
    expect((await get('/__share', visitor))?.status).toBe(401);
    expect((await post('/__share', { days: '7' }, visitor))?.status).toBe(401);
  });

  it('offers sport (default) or all, and 1, 7 and 30 days', async () => {
    const html = (await (await get('/__share', await signIn()))?.text()) ?? '';
    expect(html).toContain('value="sport" checked>');
    expect(html).toContain('value="all">');
    expect(html).toContain('value="1">');
    expect(html).toContain('value="7" checked>');
    expect(html).toContain('value="30">');
  });

  it('rejects unknown length or scope', async () => {
    const badDays = await post('/__share', { days: '365' }, await signIn());
    expect(badDays?.status).toBe(400);
    expect(await badDays?.text()).not.toContain('id="link"');
    const badScope = await post(
      '/__share',
      { days: '7', scope: 'admin' },
      await signIn()
    );
    expect(badScope?.status).toBe(400);
    expect(await badScope?.text()).not.toContain('id="link"');
  });
});

describe('a link', () => {
  it('defaults to sport-only, redirects /travel to /, and blocks travel assets', async () => {
    const response = await get(await makeLink());
    expect(response?.status).toBe(303);
    expect(response?.headers.get('location')).toBe('/');
    expect(scopeCookieOf(response)).toBe('__Host-tracks_scope=sport');
    const visitor = cookieHeaderOf(response);

    expect(await get('/', visitor)).toBeUndefined();
    expect(await get('/summary', visitor)).toBeUndefined();
    expect(await get('/assets/routes-2025.json', visitor)).toBeUndefined();

    const travelRoot = await get('/travel', visitor);
    expect(travelRoot?.status).toBe(303);
    expect(travelRoot?.headers.get('location')).toBe('/');

    const travelSub = await get('/travel/2025-xian?lang=en', visitor);
    expect(travelSub?.status).toBe(303);
    expect(travelSub?.headers.get('location')).toBe('/?lang=en');

    const travelAsset = await get('/assets/travel/data-abc12345.json', visitor);
    expect(travelAsset?.status).toBe(404);
    const linksAsset = await get('/assets/travel/links-abc12345.json', visitor);
    expect(linksAsset?.status).toBe(404);
    // the Fog of World footprint, which the travel page shows: its data and
    // its map tiles
    const fogData = await get('/assets/travel/fog-abc12345.json', visitor);
    expect(fogData?.status).toBe(404);
    const fogTile = await get(
      '/assets/travel/fog-abc12345/9/419/207.png',
      visitor
    );
    expect(fogTile?.status).toBe(404);
  });

  // Vercel decodes an address before it looks for the file, and reads a
  // backslash as a slash and repeated slashes as one
  it('keeps travel assets from a sport link however the address is encoded', async () => {
    const visitor = await visit(await makeLink('7', 'sport'));
    for (const path of [
      '/assets/%74ravel/data-abc12345.json',
      '/assets/travel%2Fdata-abc12345.json',
      '/assets%2Ftravel%2Flinks-abc12345.json',
      '/assets/%2Ftravel/data-abc12345.json',
      '/assets%2F%2Ftravel/links-abc12345.json',
      '/assets%5Ctravel%5Cdata-abc12345.json',
      '/assets/travel/%E0%A4%A',
    ]) {
      expect((await get(path, visitor))?.status).toBe(404);
    }
    const travelPage = await get('/tr%61vel/2025-xian', visitor);
    expect(travelPage?.status).toBe(303);
    expect(travelPage?.headers.get('location')).toBe('/');
  });

  it('redirects a sport link opened on a travel address straight to /', async () => {
    const key = keyOf(await makeLink('7', 'sport'));
    const response = await get(`/travel/2025-xian?lang=en&key=${key}`);
    expect(response?.status).toBe(303);
    expect(response?.headers.get('location')).toBe('/?lang=en');
    expect(scopeCookieOf(response)).toBe('__Host-tracks_scope=sport');
  });

  it('opens travel pages and assets for an all-site link', async () => {
    const key = keyOf(await makeLink('7', 'all'));
    const response = await get(`/travel/2025-xian?lang=en&key=${key}`);
    expect(response?.status).toBe(303);
    expect(response?.headers.get('location')).toBe('/travel/2025-xian?lang=en');
    expect(scopeCookieOf(response)).toBe('__Host-tracks_scope=all');
    const visitor = cookieHeaderOf(response);
    expect(await get('/travel/2025-xian', visitor)).toBeUndefined();
    expect(
      await get('/assets/travel/data-abc12345.json', visitor)
    ).toBeUndefined();
    expect(
      await get('/assets/travel/fog-abc12345/9/419/207.png', visitor)
    ).toBeUndefined();
  });

  it('lasts the days picked', async () => {
    const visitor = await visit(await makeLink('1', 'sport'));
    later(DAY - 60);
    expect(await get('/', visitor)).toBeUndefined();
    later(120);
    const response = await get('/', visitor);
    expect(response?.status).toBe(401);
    expect(await response?.text()).toContain('这个链接已经失效了');
    expect(maxAgeOf(response)).toBe(0);
    expect(scopeCookieOf(response)).toBe('__Host-tracks_scope=');
  });

  it('keeps its cookie a while past its end, to say it ended', async () => {
    const response = await get(await makeLink('7'));
    expect(maxAgeOf(response)).toBe(7 * DAY + 30 * DAY);
  });

  it('says so when it is opened after it ends', async () => {
    const link = await makeLink('1');
    later(DAY + 1);
    const response = await get(link);
    expect(response?.status).toBe(401);
    expect(await response?.text()).toContain('这个链接已经失效了');
    expect(response?.headers.get('set-cookie')).toBeNull();
  });

  it("can't be stretched or escalated from sport to all", async () => {
    const [scope, time, signature] = keyOf(await makeLink('1', 'sport')).split(
      '.'
    );
    const longer = (parseInt(time, 36) + 30 * DAY).toString(36);
    expect((await get(`/?key=${scope}.${longer}.${signature}`))?.status).toBe(
      401
    );
    expect((await get(`/?key=all.${time}.${signature}`))?.status).toBe(401);
  });

  it("leaves the owner's own sign-in as it is", async () => {
    const response = await get(await makeLink(), await signIn());
    expect(response?.status).toBe(303);
    expect(response?.headers.get('location')).toBe('/');
    expect(response?.headers.get('set-cookie')).toBeNull();
  });

  it('replaces a shorter link of the same scope, and leaves a longer one', async () => {
    const short = await visit(await makeLink('1', 'sport'));
    const long = await visit(await makeLink('30', 'sport'), short);
    expect(long).toBeDefined();
    expect(long).not.toBe(short);
    const again = await get(await makeLink('1', 'sport'), long);
    expect(again?.status).toBe(303);
    expect(again?.headers.get('set-cookie')).toBeNull();
  });

  it('upgrades sport to all, and never downgrades all to sport', async () => {
    const sportLong = await visit(await makeLink('30', 'sport'));
    const upgradedRes = await get(await makeLink('1', 'all'), sportLong);
    expect(upgradedRes?.status).toBe(303);
    expect(scopeCookieOf(upgradedRes)).toBe('__Host-tracks_scope=all');
    const allShort = cookieHeaderOf(upgradedRes);
    expect(authCookieOf(upgradedRes)).toBeDefined();
    expect(await get('/travel/all', allShort)).toBeUndefined();

    // opening a longer sport-only link must not downgrade an active all-site session
    const downgradeAttempt = await get(await makeLink('30', 'sport'), allShort);
    expect(downgradeAttempt?.status).toBe(303);
    expect(downgradeAttempt?.headers.get('set-cookie')).toBeNull();
    expect(await get('/travel/all', allShort)).toBeUndefined();
  });

  it('works no more in the form it had before', async () => {
    const response = await get('/?key=an%20old%20shared%20key');
    expect(response?.status).toBe(401);
  });
});
