/// <reference types="node" />

// A password in front of the whole site, routes and activity data
// included: Vercel runs this before every request it serves
// (vercel.com/docs/routing-middleware). `pnpm dev` doesn't run it, so local
// development is unaffected.
//
// The password, the SITE_PASSWORD environment variable of the Vercel
// project, is the owner's alone. Changing it signs out everyone and ends
// every temporary link.
//
// Everyone else comes in by a temporary link, which the owner makes at
// /__share once signed in with the password: any address on the site with
// ?key=<token>. The token carries its scope (`sport` for activities only,
// or `all` for the whole site), when the link ends, and a signature made
// with the password, so the site keeps no list of links: it checks the
// signature and the date. The link signs the visitor in until it ends,
// then the key leaves the address bar. No one link can be withdrawn early;
// changing the password ends them all. Whoever holds a link can try
// passwords against its signature on their own computer, as fast as their
// hardware goes, so the password must be long and random.
//
// A site whose data is for everyone to see (the template's demo) sets
// SITE_PUBLIC=1 instead: then nothing is asked, and there are no links.
// Without that and without a password, nothing is served.

// What anyone may have without signing in: robots.txt and the password
// page's icons, each by its whole address. There is no matcher, so every
// address comes through here, and one that only starts like these
// (/imagesx, /images/none.png) is kept out with the rest: it is no file,
// and Vercel answers what is no file with the site's first page
// (vercel.json), which names the data files. Vercel's own /_vercel
// (analytics) needs no place in the list: the pages that send to it are
// the signed-in visitors', whose cookie goes along.
const OPEN = new Set([
  '/robots.txt',
  '/images/favicon.svg',
  '/images/favicon.png',
  '/images/apple-touch-icon.png',
]);

// __Host-: the browser takes the cookie only from this host, over HTTPS,
// for the whole site, so no other subdomain can set or replace it
const COOKIE = '__Host-tracks_auth';
// a readable copy of the visitor's scope (`sport` or `all`) so the app can
// hide the travel navigation without a round trip; enforcement always uses
// the HttpOnly auth cookie above
const SCOPE_COOKIE = '__Host-tracks_scope';
const LOGIN_PATH = '/__login';
const SHARE_PATH = '/__share';
const SHARE_PARAM = 'key';
const DAY = 60 * 60 * 24;
// the owner types the password once a year
const OWNER_MAX_AGE = 365 * DAY;
// how many days a link can last; 7 unless the owner picks another
const LINK_DAYS = [1, 7, 30];
const DEFAULT_DAYS = 7;
// what a link can open: activities only, or the whole site (travel too)
type Scope = 'sport' | 'all';
const SCOPES: Scope[] = ['sport', 'all'];
const DEFAULT_SCOPE: Scope = 'sport';
// A link's cookie outlives the link by this much, so a visitor who comes
// back after it ends is told so rather than asked for a password
const LINK_GRACE = 30 * DAY;

const encoder = new TextEncoder();

const nowSeconds = () => Math.floor(Date.now() / 1000);

// The owner's cookie holds a digest, never the password
async function digest(text: string) {
  const hash = await crypto.subtle.digest('SHA-256', encoder.encode(text));
  return Array.from(new Uint8Array(hash), (b) =>
    b.toString(16).padStart(2, '0')
  ).join('');
}

// A link's signature: an HMAC-SHA-256, its first 16 bytes in base64url
async function sign(secret: string, text: string) {
  const key = await crypto.subtle.importKey(
    'raw',
    encoder.encode(secret),
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign']
  );
  const mac = new Uint8Array(
    await crypto.subtle.sign('HMAC', key, encoder.encode(text))
  );
  return btoa(String.fromCharCode(...mac.subarray(0, 16)))
    .replace(/\+/g, '-')
    .replace(/\//g, '_')
    .replace(/=+$/, '');
}

// Looks at every character, so the time it takes doesn't tell how much of
// a guess was right
const same = (a: string, b: string) => {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
};

// A link's token: its scope, when it ends (seconds since 1970, in base 36),
// and the signature of both
const TOKEN = /^(sport|all)\.([0-9a-z]{1,10})\.([\w-]{22})$/;

interface LinkInfo {
  scope: Scope;
  ends: number;
}

async function makeToken(secret: string, scope: Scope, ends: number) {
  const time = ends.toString(36);
  return `${scope}.${time}.${await sign(secret, `link:${scope}:${time}`)}`;
}

// The link's scope and end time, or null for a token the site didn't sign
async function parseToken(
  secret: string,
  token: string | undefined
): Promise<LinkInfo | null> {
  const match = token ? TOKEN.exec(token) : null;
  if (!match) return null;
  const scope = match[1] as Scope;
  return same(await sign(secret, `link:${scope}:${match[2]}`), match[3])
    ? { scope, ends: parseInt(match[2], 36) }
    : null;
}

const authCookie = (value: string, maxAge: number) =>
  `${COOKIE}=${value}; Path=/; Max-Age=${maxAge}; HttpOnly; Secure; SameSite=Lax`;
const scopeCookie = (value: string, maxAge: number) =>
  `${SCOPE_COOKIE}=${value}; Path=/; Max-Age=${maxAge}; Secure; SameSite=Lax`;
const clearCookies = () => [authCookie('', 0), scopeCookie('', 0)];

const setCookies = (headers: Headers, cookies: string[]) => {
  for (const c of cookies) headers.append('Set-Cookie', c);
};

// The middleware gets the address as sent, but Vercel finds a file by the
// address decoded once, a backslash read as a slash and repeated slashes as
// one: /assets/%74ravel/, /assets/travel%2F, /assets%5Ctravel/ and
// /assets/%2Ftravel/ are all /assets/travel/. So the travel checks read the
// address that way too. One that won't decode counts as travel: kept out
// rather than let through.
const decodedPath = (pathname: string) => {
  try {
    return decodeURIComponent(pathname)
      .replace(/\\/g, '/')
      .replace(/\/{2,}/g, '/');
  } catch {
    return null;
  }
};
const isTravelPage = (pathname: string) => {
  const path = decodedPath(pathname);
  return path === null || path === '/travel' || path.startsWith('/travel/');
};
const isTravelAsset = (pathname: string) => {
  const path = decodedPath(pathname);
  return path === null || path.startsWith('/assets/travel/');
};

const cookieValue = (request: Request, name: string) =>
  request.headers
    .get('cookie')
    ?.split(/;\s*/)
    .find((c) => c.startsWith(`${name}=`))
    ?.slice(name.length + 1);

// a form that doesn't parse reads as an empty one
const formOf = (request: Request) =>
  request.formData().catch(() => new FormData());

// back to where the visitor was going, on this site only
const safeNext = (value: unknown) =>
  typeof value === 'string' &&
  /^\/(?![/\\])/.test(value) &&
  !value.startsWith(LOGIN_PATH)
    ? value
    : '/';

const escapeAttr = (value: string) =>
  value.replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;');

// Chinese unless ?lang= asks for another language, as on the site
const isChinese = (url: URL) => {
  const lang = url.searchParams.get('lang');
  return !lang || /^zh/i.test(lang);
};

// The headers vercel.json gives the site's pages, which Vercel may leave
// off a response the middleware writes itself: no other site may show the
// password page in a frame, and no file is read as another type than it
// says it is
const page = (status: number, html: string, cookies?: string[]) => {
  const headers = new Headers({
    'Content-Type': 'text/html; charset=utf-8',
    'Cache-Control': 'no-store',
    'X-Robots-Tag': 'noindex, nofollow, noarchive',
    'Content-Security-Policy': "frame-ancestors 'none'",
    'X-Frame-Options': 'DENY',
    'X-Content-Type-Options': 'nosniff',
    'Referrer-Policy': 'strict-origin-when-cross-origin',
  });
  if (cookies) setCookies(headers, cookies);
  return new Response(html, { status, headers });
};

// the page's colours are the site's tokens from src/styles/index.css
const shell = (zh: boolean, body: string) => `<!doctype html>
<html lang="${zh ? 'zh-CN' : 'en'}">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="robots" content="noindex, nofollow, noarchive">
<title>${zh ? '轨迹' : 'Tracks'}</title>
<link rel="icon" type="image/svg+xml" href="/images/favicon.svg">
<link rel="apple-touch-icon" href="/images/apple-touch-icon.png">
<style>
:root { --bg: #f6f5f1; --surface: #fff; --border: #e3e0d8; --text: #14161b;
  --muted: #636975; --accent: #b93d0b; color-scheme: light dark; }
@media (prefers-color-scheme: dark) {
  :root { --bg: #0a0c10; --surface: #12151b; --border: #242934;
    --text: #edf0f5; --muted: #8d95a5; --accent: #ff7a3d; }
}
* { box-sizing: border-box; }
[hidden] { display: none !important; }
body { margin: 0; min-height: 100dvh; display: grid; place-items: center;
  padding: 16px; background: var(--bg); color: var(--text);
  font: 15px/1.5 system-ui, -apple-system, 'PingFang SC', sans-serif; }
main { width: 100%; max-width: 340px; padding: 28px 24px; border-radius: 16px;
  background: var(--surface); border: 1px solid var(--border); }
h1 { display: flex; align-items: center; gap: 10px; margin: 0 0 6px;
  font-size: 1.15rem; }
h1 img { width: 32px; height: 32px; }
p { margin: 0 0 18px; color: var(--muted); }
label, legend { display: block; margin-bottom: 6px; padding: 0; font-weight: 600; }
input, button { width: 100%; font: inherit; border-radius: 10px; padding: 10px 12px; }
input { border: 1px solid var(--border); background: var(--bg); color: var(--text); }
input:focus { outline: 2px solid var(--accent); outline-offset: 1px; }
button { margin-top: 12px; border: 0; background: var(--accent); color: var(--bg);
  font-weight: 600; cursor: pointer; }
.error { margin: 10px 0 0; color: var(--accent); }
fieldset { margin: 0 0 14px; padding: 0; border: 0; }
.choice { display: inline-flex; align-items: center; gap: 6px; margin: 0 18px 0 0;
  font-weight: 400; }
.choice input { width: auto; padding: 0; accent-color: var(--accent); }
.made { margin-bottom: 22px; }
.made input { font-size: 0.85rem; }
.row { display: flex; gap: 8px; }
.secondary { background: transparent; color: var(--accent);
  border: 1px solid var(--accent); }
.hint { margin: 10px 0 0; font-size: 0.85rem; }
</style>
</head>
<body>${body}</body>
</html>`;

// `next` is where to go once signed in; `ended` when the visitor came by a
// link that no longer works
const loginPage = (next: string, notice: 'wrong' | 'ended' | null = null) => {
  const zh = isChinese(new URL(next, 'https://x'));
  const t = (cn: string, en: string) => (zh ? cn : en);
  return shell(
    zh,
    `<main>
<h1><img src="/images/favicon.svg" alt="">${t('轨迹', 'Tracks')}</h1>
<p>${
      notice === 'ended'
        ? t(
            '这个链接已经失效了。请向分享给你的人要一个新链接。',
            'This link no longer works. Ask the person who shared it for a new one.'
          )
        : t('请输入密码访问。', 'Enter the password to continue.')
    }</p>
<form method="post" action="${LOGIN_PATH}">
<input type="hidden" name="next" value="${escapeAttr(next)}">
<label for="password">${t('密码', 'Password')}</label>
<input type="password" id="password" name="password"
  autocomplete="current-password" required autofocus>
<button type="submit">${t('进入', 'Continue')}</button>
${notice === 'wrong' ? `<p class="error" role="alert">${t('密码不对，请再试一次。', 'Wrong password, please try again.')}</p>` : ''}
</form>
</main>
<script>
// an older shared link names its activity in the hash (#activity_<id>),
// which the server never sees: keep it
// (after a wrong password the address is ${LOGIN_PATH}, and the field
// already holds the whole destination)
if (location.pathname !== '${LOGIN_PATH}') {
  document.querySelector('[name=next]').value =
    location.pathname + location.search + location.hash;
}
</script>`
  );
};

interface Made {
  link: string;
  ends: number;
  days: number;
  scope: Scope;
}

// The owner's page for making links, with the link just made, if any
const sharePage = (url: URL, made: Made | null) => {
  const zh = isChinese(url);
  const t = (cn: string, en: string) => (zh ? cn : en);
  const lang = url.searchParams.get('lang');
  const action = lang
    ? `${SHARE_PATH}?lang=${encodeURIComponent(lang)}`
    : SHARE_PATH;
  const pickedScope = made?.scope ?? DEFAULT_SCOPE;
  const scopeLabel = (s: Scope) =>
    s === 'sport'
      ? t('仅运动', 'Activities only')
      : t('全站（运动 + 旅程）', 'Whole site');
  const scopeChoices = SCOPES.map(
    (s) =>
      `<label class="choice"><input type="radio" name="scope" value="${s}"${
        s === pickedScope ? ' checked' : ''
      }>${scopeLabel(s)}</label>`
  ).join('\n');
  const picked = made?.days ?? DEFAULT_DAYS;
  const choices = LINK_DAYS.map(
    (days) =>
      `<label class="choice"><input type="radio" name="days" value="${days}"${
        days === picked ? ' checked' : ''
      }>${t(`${days} 天`, days === 1 ? '1 day' : `${days} days`)}</label>`
  ).join('\n');
  // the end in UTC until the script writes it in the owner's own time
  const ends = made && new Date(made.ends * 1000).toISOString();
  const result =
    made && ends
      ? `<section class="made">
<label for="link">${t(`临时链接（${scopeLabel(made.scope)}）`, `Temporary link (${scopeLabel(made.scope)})`)}</label>
<input id="link" readonly value="${escapeAttr(made.link)}">
<p class="hint">${t('到期时间：', 'Ends: ')}<time datetime="${ends}">${ends.slice(0, 16).replace('T', ' ')} UTC</time></p>
<div class="row">
<button type="button" id="copy" data-done="${t('已复制', 'Copied')}">${t('复制', 'Copy')}</button>
<button type="button" id="share" class="secondary" hidden>${t('分享', 'Share')}</button>
</div>
</section>`
      : '';
  return shell(
    zh,
    `<main>
<h1><img src="/images/favicon.svg" alt="">${t('分享', 'Share')}</h1>
<p>${t(
      '生成一条临时链接。到期之前，打开它的人不用密码就能看选定范围的内容。',
      'Make a temporary link. Until it ends, anyone who opens it sees the chosen section without the password.'
    )}</p>
${result}
<form method="post" action="${action}">
<fieldset>
<legend>${t('可见范围', 'Shows')}</legend>
${scopeChoices}
</fieldset>
<fieldset>
<legend>${t('有效期', 'Lasts')}</legend>
${choices}
</fieldset>
<button type="submit">${made ? t('再生成一条', 'Make another') : t('生成链接', 'Make a link')}</button>
</form>
<p class="hint">${t(
      '网站不记录发出的链接，所以没法单独收回一条。要让所有临时链接立刻失效，在 Vercel 上改密码并重新部署。',
      'The site keeps no list of links, so no one link can be withdrawn. To end every link at once, change the password on Vercel and redeploy.'
    )}</p>
</main>
<script>
// in the owner's own time; in Chinese a date is all numbers, as on the
// rest of the site, with no 年, 月 or 日 run up against the digits
const time = document.querySelector('time');
if (time) {
  const d = new Date(time.dateTime);
  const two = (n) => String(n).padStart(2, '0');
  time.textContent = document.documentElement.lang.startsWith('zh')
    ? d.getFullYear() + '-' + two(d.getMonth() + 1) + '-' + two(d.getDate()) +
      ' ' + two(d.getHours()) + ':' + two(d.getMinutes())
    : d.toLocaleString('en', { dateStyle: 'medium', timeStyle: 'short' });
}
const link = document.getElementById('link');
if (link) {
  const copy = document.getElementById('copy');
  const share = document.getElementById('share');
  link.addEventListener('focus', () => link.select());
  copy.addEventListener('click', () => {
    navigator.clipboard.writeText(link.value).then(
      () => { copy.textContent = copy.dataset.done; },
      () => { link.focus(); }
    );
  });
  if (navigator.share) {
    share.hidden = false;
    share.addEventListener('click', () => {
      navigator.share({ url: link.value }).catch(() => {});
    });
  }
}
</script>`
  );
};

// /__share for the owner: the page, or a new link on it
async function shareResponse(
  request: Request,
  url: URL,
  secret: string,
  now: number
) {
  if (request.method !== 'POST') return page(200, sharePage(url, null));
  const form = await formOf(request);
  const days = Number(form.get('days'));
  const scopeRaw = form.get('scope') ?? DEFAULT_SCOPE;
  const scope = SCOPES.includes(scopeRaw as Scope) ? (scopeRaw as Scope) : null;
  if (!LINK_DAYS.includes(days) || scope === null)
    return page(400, sharePage(url, null));
  const ends = now + days * DAY;
  const link = `${url.origin}/?${SHARE_PARAM}=${await makeToken(secret, scope, ends)}`;
  return page(200, sharePage(url, { link, ends, days, scope }));
}

// Whether a newly opened valid link should replace the visitor's current
// link cookie: always upgrade from `sport` to `all`, never downgrade from
// `all` to `sport`, and within the same scope keep whichever lasts longer.
const shouldAdoptLink = (current: LinkInfo | null, incoming: LinkInfo) => {
  if (!current) return true;
  if (current.scope === 'sport' && incoming.scope === 'all') return true;
  if (current.scope === 'all' && incoming.scope === 'sport') return false;
  return incoming.ends > current.ends;
};

export default async function middleware(request: Request) {
  // a site meant to be seen by everyone: nothing to ask, nothing to sign
  if (process.env.SITE_PUBLIC === '1') return;
  const url = new URL(request.url);
  if (OPEN.has(url.pathname)) return;
  const password = process.env.SITE_PASSWORD;
  // without a password set, serve nothing rather than everything
  if (!password) {
    return page(
      503,
      shell(true, '<main><p>SITE_PASSWORD is not set.</p></main>')
    );
  }
  const ownerToken = await digest(`tracks:${password}`);
  // what links are signed with, so changing the password ends every link
  const secret = `tracks-link:${password}`;

  if (url.pathname === LOGIN_PATH && request.method === 'POST') {
    const form = await formOf(request);
    const next = safeNext(form.get('next'));
    if (form.get('password') !== password) {
      return page(401, loginPage(next, 'wrong'));
    }
    const headers = new Headers({
      Location: next,
      'Cache-Control': 'no-store',
    });
    setCookies(headers, [
      authCookie(ownerToken, OWNER_MAX_AGE),
      scopeCookie('all', OWNER_MAX_AGE),
    ]);
    return new Response(null, { status: 303, headers });
  }

  const now = nowSeconds();
  const cookie = cookieValue(request, COOKIE);
  const owner = cookie !== undefined && same(cookie, ownerToken);
  const cookieLink = owner ? null : await parseToken(secret, cookie);
  const activeCookieLink =
    cookieLink !== null && cookieLink.ends > now ? cookieLink : null;
  const signedIn = owner || activeCookieLink !== null;
  const currentScope: Scope | null = owner
    ? 'all'
    : (activeCookieLink?.scope ?? null);

  // making links is the owner's alone
  if (url.pathname === SHARE_PATH) {
    if (!owner) return page(401, loginPage(url.pathname + url.search));
    return shareResponse(request, url, secret, now);
  }

  // A link: sign the visitor in, then load the same address without the
  // key. The browser keeps an older link's hash across the redirect.
  // Someone already signed in only loses the key, right or wrong, unless
  // the new link upgrades their scope or extends the same scope. A link
  // that ended, or one the site didn't make, gets the password page, which
  // says the link no longer works.
  if (url.searchParams.has(SHARE_PARAM)) {
    const token = url.searchParams.get(SHARE_PARAM) ?? '';
    url.searchParams.delete(SHARE_PARAM);
    const linkInfo = owner ? null : await parseToken(secret, token);
    const live = linkInfo !== null && linkInfo.ends > now;
    if (signedIn || live) {
      const adopt =
        !owner && live && shouldAdoptLink(activeCookieLink, linkInfo);
      const effectiveScope: Scope = owner
        ? 'all'
        : adopt
          ? linkInfo.scope
          : (currentScope ?? 'sport');
      const target =
        effectiveScope === 'sport' && isTravelPage(url.pathname)
          ? `/${url.search}`
          : url.pathname + url.search;
      const headers = new Headers({
        Location: target,
        'Cache-Control': 'no-store',
      });
      if (adopt) {
        const maxAge = linkInfo.ends - now + LINK_GRACE;
        setCookies(headers, [
          authCookie(token, maxAge),
          scopeCookie(linkInfo.scope, maxAge),
        ]);
      }
      return new Response(null, { status: 303, headers });
    }
    const target = url.pathname + url.search;
    return page(
      401,
      loginPage(target, 'ended'),
      cookie === undefined ? undefined : clearCookies()
    );
  }

  // signed in: enforce scope boundaries for sport-only visitors
  if (signedIn) {
    if (currentScope === 'sport') {
      if (isTravelAsset(url.pathname)) {
        return new Response(null, {
          status: 404,
          headers: { 'Cache-Control': 'no-store' },
        });
      }
      if (isTravelPage(url.pathname)) {
        return new Response(null, {
          status: 303,
          headers: {
            Location: `/${url.search}`,
            'Cache-Control': 'no-store',
          },
        });
      }
    }
    return;
  }
  // a link's cookie that no longer works: the link ended, or the password
  // changed
  if (cookie !== undefined && TOKEN.test(cookie)) {
    return page(
      401,
      loginPage(url.pathname + url.search, 'ended'),
      clearCookies()
    );
  }
  return page(401, loginPage(url.pathname + url.search));
}
