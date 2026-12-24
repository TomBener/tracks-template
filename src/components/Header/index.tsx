import { memo, type MouseEvent } from 'react';
import { flushSync } from 'react-dom';
import { Link, useLocation } from 'react-router';
import { t } from '@/utils/const';
import useSiteMetadata from '@/hooks/useSiteMetadata';
import { useTheme, setTheme, Theme } from '@/hooks/useTheme';
import {
  prefetchSummary,
  prefetchTravel,
  prefetchTravelSummary,
} from '@/pages/loadPages';
import { forgetYear, isYearPath } from '@/utils/rememberYear';
import { hasTravelAccess } from '@/utils/scope';
import { isMapPath } from '@/utils/utils';
import { isTravelPath } from '@/utils/travel/address';

const MoonIcon = () => (
  <svg viewBox="0 0 24 24" fill="none" aria-hidden="true">
    <path
      d="M21.75 15A9.72 9.72 0 0 1 18 15.75 9.75 9.75 0 0 1 8.25 6c0-1.33.27-2.6.75-3.75A9.75 9.75 0 0 0 12.75 21a9.75 9.75 0 0 0 9-6Z"
      stroke="currentColor"
      strokeWidth="1.5"
      strokeLinecap="round"
      strokeLinejoin="round"
    />
  </svg>
);

const SunIcon = () => (
  <svg viewBox="0 0 24 24" fill="none" aria-hidden="true">
    <path
      d="M12 3v2.25m6.36.39-1.59 1.59M21 12h-2.25m-.39 6.36-1.59-1.59M12 18.75V21m-4.77-4.23-1.59 1.59M5.25 12H3m4.23-4.77L5.64 5.64M15.75 12a3.75 3.75 0 1 1-7.5 0 3.75 3.75 0 0 1 7.5 0Z"
      stroke="currentColor"
      strokeWidth="1.5"
      strokeLinecap="round"
      strokeLinejoin="round"
    />
  </svg>
);

type ViewTransitionDocument = Document & {
  startViewTransition?: (_update: () => void) => {
    ready: Promise<void>;
    finished: Promise<void>;
  };
};

const reducedMotion = () =>
  !!window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;

// The new theme spreads out in a circle from the button, over a still
// picture of the old one (a view transition), where the browser can; at
// once elsewhere, or with reduced motion. The map takes a moment longer to
// redraw its tiles.
const switchTheme = (next: Theme, event: MouseEvent<HTMLButtonElement>) => {
  const doc = document as ViewTransitionDocument;
  if (!doc.startViewTransition || reducedMotion()) {
    setTheme(next);
    return;
  }
  const { left, top, width, height } =
    event.currentTarget.getBoundingClientRect();
  const x = left + width / 2;
  const y = top + height / 2;
  const radius = Math.hypot(
    Math.max(x, window.innerWidth - x),
    Math.max(y, window.innerHeight - y)
  );
  const root = document.documentElement;
  // the page-change fade (index.css) stands aside for the circle
  root.setAttribute('data-theme-switch', '');
  const transition = doc.startViewTransition(() =>
    flushSync(() => setTheme(next))
  );
  transition.ready
    .then(() =>
      root.animate(
        {
          clipPath: [
            `circle(0px at ${x}px ${y}px)`,
            `circle(${radius}px at ${x}px ${y}px)`,
          ],
        },
        {
          duration: 450,
          easing: 'cubic-bezier(0.2, 0, 0, 1)',
          pseudoElement: '::view-transition-new(root)',
        }
      )
    )
    .catch(() => {});
  transition.finished
    .catch(() => {})
    .finally(() => root.removeAttribute('data-theme-switch'));
};

// `floating`: on the map page, on a wide screen, the header is the top row
// of the panel that floats over the map (see pages/index.tsx), on the
// panel's own glass, and on the travel page, laid out the same way.
// Elsewhere, and on a phone, it is a bar across the top.
// the summary and travel pages' code starts loading when their link is
// pointed at, touched or focused, a moment before the click
const PREFETCH: Record<string, () => void> = {
  '/summary': prefetchSummary,
  '/travel': prefetchTravel,
  '/travel/summary': prefetchTravelSummary,
};
const prefetchOf = (url: string) => PREFETCH[url];

const isTravelPart = (part: { url?: string; views?: { url: string }[] }) =>
  part.url?.startsWith('/travel') ||
  part.views?.some((v) => v.url.startsWith('/travel'));

const Header = ({ floating = false }: { floating?: boolean }) => {
  const { logo, siteTitle, navLinks: allNavLinks } = useSiteMetadata();
  const navLinks = hasTravelAccess()
    ? allNavLinks
    : allNavLinks.filter((part) => !isTravelPart(part));
  const { theme } = useTheme();
  // keep ?lang= when moving between the pages
  const { pathname, search } = useLocation();
  // each view's own addresses: 地图 an activity's or a year's too, 旅程's
  // 地图 an open journey's, and each 统计 a year's, /summary/2019
  const onView: Record<string, boolean> = {
    '/': isMapPath(pathname, ''),
    '/summary': isYearPath(pathname, '/summary'),
    '/travel': isTravelPath(pathname),
    '/travel/summary': isYearPath(pathname, '/travel/summary'),
  };
  // a part is on when one of its views is
  const partOn = (part: (typeof navLinks)[number]) =>
    part.views
      ? part.views.some((v) => onView[v.url])
      : !!part.url && onView[part.url];

  // the icon always reflects the *actual* theme, so one tap is one switch
  const nextTheme: Theme = theme === 'dark' ? 'light' : 'dark';
  const themeToggleLabel =
    nextTheme === 'dark'
      ? t('切换到深色模式', 'Switch to dark theme')
      : t('切换到浅色模式', 'Switch to light theme');

  return (
    <header
      className={`site-header z-20 flex h-14 shrink-0 items-center gap-5 border-b border-line bg-card/80 px-4 backdrop-blur-md ${
        floating
          ? 'site-header-floating lg:pr-3 lg:pl-5'
          : 'lg:px-[max(1.25rem,calc((100%-72rem)/2+1.25rem))]'
      }`}
    >
      {/* back to the map as it first opens: the map page starts afresh on
          every visit (see main.tsx), on its newest year, the year picked
          forgotten */}
      <Link
        to={{ pathname: '/', search }}
        // the pages cross-fade (index.css)
        viewTransition
        onClick={() => {
          forgetYear();
          window.scrollTo(0, 0);
        }}
        className="flex min-w-0 items-center gap-2.5"
      >
        <img className="h-7 w-7 shrink-0" alt="" src={logo} />
        <span className="truncate text-[0.95rem] font-semibold tracking-tight [font-stretch:112%] max-[24rem]:sr-only">
          {siteTitle}
        </span>
      </Link>
      {/* the site's two parts, as tabs: 运动 and 旅程 (hidden when only one
          part is available to this visitor) */}
      {navLinks.length > 1 && (
        <nav
          aria-label={t('网站', 'Site')}
          className="flex items-stretch gap-4 self-stretch"
        >
          {navLinks.map((part) => {
            const url = part.url ?? part.views![0].url;
            const on = partOn(part);
            return (
              <Link
                key={part.name}
                to={{ pathname: url, search }}
                aria-current={on ? 'page' : undefined}
                viewTransition
                onPointerEnter={prefetchOf(url)}
                onFocus={prefetchOf(url)}
                // a page opens at its top, not as far down as the page left
                onClick={() => window.scrollTo(0, 0)}
                className={`relative flex items-center text-[0.9375rem] font-semibold transition-colors ${
                  on
                    ? 'text-ink after:absolute after:inset-x-0 after:-bottom-px after:h-0.5 after:rounded-full after:bg-brand'
                    : 'text-muted hover:text-ink'
                }`}
              >
                {part.name}
              </Link>
            );
          })}
        </nav>
      )}
      <div className="ml-auto flex items-center gap-2">
        {/* the part's views, a switch as the sort buttons are: 地图 and 统计
            show the same activities, or journeys, two ways */}
        {navLinks
          .filter((part) => part.views && partOn(part))
          .map((part) => (
            <nav
              key={part.name}
              aria-label={t(`${part.name}视图`, `${part.name} views`)}
              className="flex gap-0.5 rounded-lg bg-card-2 p-0.5"
            >
              {part.views!.map((v) => {
                const on = !!onView[v.url];
                return (
                  <Link
                    key={v.url}
                    to={{ pathname: v.url, search }}
                    viewTransition
                    onPointerEnter={prefetchOf(v.url)}
                    onFocus={prefetchOf(v.url)}
                    onClick={() => window.scrollTo(0, 0)}
                    aria-current={on ? 'page' : undefined}
                    className={`rounded-md px-2.5 py-1 text-xs font-medium transition-colors ${
                      on
                        ? 'bg-card text-ink shadow-sm'
                        : 'text-muted hover:text-ink'
                    }`}
                  >
                    {v.name}
                  </Link>
                );
              })}
            </nav>
          ))}
        <button
          type="button"
          onClick={(event) => switchTheme(nextTheme, event)}
          className="flex h-8 w-8 items-center justify-center rounded-lg text-muted transition-colors hover:bg-ink/5 hover:text-ink [&_svg]:h-[18px] [&_svg]:w-[18px]"
          aria-label={themeToggleLabel}
          title={themeToggleLabel}
        >
          {theme === 'dark' ? <MoonIcon /> : <SunIcon />}
        </button>
      </div>
    </header>
  );
};

// the map pages render again at every frame the map moves; the header
// needn't
export default memo(Header);
