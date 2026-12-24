import React, { lazy, Suspense, use } from 'react';
import ReactDOM from 'react-dom/client';
import { createBrowserRouter, Navigate, useLocation } from 'react-router';
import { RouterProvider } from 'react-router/dom';
import Layout from './components/Layout';
import Index from './pages';
import { openingYear } from './pages/mapView';
import useActivities from './hooks/useActivities';
import { loadRoutes, routesLoaded } from './hooks/useRoutes';
import ErrorPage from './pages/error';
import {
  loadSummary,
  loadTravel,
  loadTravelSummary,
  prefetchSummary,
  prefetchTravel,
  prefetchTravelSummary,
  sparingConnection,
} from './pages/loadPages';
import { useHoldPageFadeWhileLoading } from './utils/holdPageFade';
import { reloadForNewBuild } from './utils/newBuild';
import { isYearPath } from './utils/rememberYear';
import { hasTravelAccess } from './utils/scope';
import { loadTravelLinks } from './utils/travel/data';
import { activityIdFromAddress, isMapPath } from './utils/utils';
import siteMetadata from './static/site-metadata';
import { IS_CHINESE, LOADING_TEXT } from './utils/const';
import '@fontsource-variable/archivo/wdth.css';
import '@/styles/index.css';

// the summary page is the only user of recharts and 404 is rarely seen, so
// load them on demand; the map page stays in the entry chunk
const NotFound = lazy(() => import('./pages/404'));

// The summary page shows at once when its code is already in, downloaded
// ahead of time: use() reads the result the promise has recorded on itself
// (loadPages.ts). React.lazy would show the loading state for a moment all
// the same, and then hold the page back for 0.3 s. The travel page loads
// the same way, when it is opened or its link pointed at.
const SummaryPage = () => {
  const Page = use(loadSummary());
  return <Page />;
};
const TravelSummaryPage = () => {
  const Page = use(loadTravelSummary());
  return <Page />;
};
// the travel page starts afresh on every visit through the router, as the
// map page does (MapPage below): its own addresses (/travel/<id>/<n>) are
// written outside the router and keep the page as it is
const TravelPage = () => {
  const Page = use(loadTravel());
  return <Page key={useLocation().key} />;
};

// while a page's code loads: the header, and under it the spinner from
// index.html, which src/styles/index.css shows while this marker is on the
// page
const PageLoading = () => (
  <Layout>
    <p data-page-loading role="status" className="sr-only">
      {LOADING_TEXT}
    </p>
  </Layout>
);
const notFound = (
  <Suspense fallback={<PageLoading />}>
    <NotFound />
  </Suspense>
);
// the travel page's is laid out as it is, with the map page's floating
// header on its sheet of glass on a wide screen, so the header stays put
// when the page arrives. The cross-fade to it waits for the page's map.
const MapPageLoading = () => {
  useHoldPageFadeWhileLoading();
  return (
    <Layout fill>
      <div
        aria-hidden="true"
        className="map-panel-glass glass pointer-events-none absolute top-3 bottom-3 left-3 z-30 hidden w-[var(--panel-w)] rounded-[20px] lg:block"
      />
      <p data-page-loading role="status" className="sr-only">
        {LOADING_TEXT}
      </p>
    </Layout>
  );
};

// Each page sets its own scroll: the map page starts at the top, or at the
// activity in its link, and the summary page goes back to where it was
// left (src/pages/total.tsx). The browser's own restoring would put a page
// back where its history entry was left, often the top that a link
// scrolled to on its way out.
window.history.scrollRestoration = 'manual';

// The map page starts afresh on every visit through the router (the logo,
// the Map tab), so they open it as it first loads. Picking an activity
// writes /activities/<id> outside the router, in an entry that keeps the
// router's key (pushMapAddress in utils.ts), so Back / Forward between such
// entries keep the page as it is. A year is in the address after the
// page's path, /2019, /travel/all (utils/rememberYear.ts); any other word
// there is not found.
// The map page waits for the routes of the year it opens on (openingYear),
// shown meanwhile as the travel page while its code loads: else it would
// show the newest year's numbers and map first, then the year asked for. It
// waits 3 s at most: routes slower than that, or failing, leave it to open
// on the newest year and switch once they are in, or say in the map's
// caption that they didn't load. An address that opens an activity also
// waits, for a visitor who may see the travel page, for the journeys the
// activities were legs of (a few kilobytes, asked for as the site starts),
// so the activity shows its journey from the first frame (ActivityFeed.tsx).
const ROUTES_WAIT_MS = 3000;
const waiting = new Map<string, Promise<void>>();
const RoutesOfOpeningYear = ({ children }: { children: React.ReactNode }) => {
  const { years, activities } = useActivities();
  const year = openingYear(years, activities);
  const routes = year !== null && !routesLoaded([year]);
  const links =
    hasTravelAccess() &&
    loadTravelLinks.now() === undefined &&
    activityIdFromAddress(window.location.pathname, window.location.hash) !==
      null;
  if (routes || links) {
    const key = `${routes ? year : ''} ${links ? 'links' : ''}`;
    let wait = waiting.get(key);
    if (!wait) {
      wait = Promise.race([
        Promise.all([
          routes && loadRoutes([year]).catch(() => {}),
          links && loadTravelLinks().catch(() => {}),
        ]).then(() => {}),
        new Promise<void>((done) => setTimeout(done, ROUTES_WAIT_MS)),
      ]);
      waiting.set(key, wait);
    }
    use(wait);
  }
  return children;
};
const MapPage = () => {
  const { key, pathname } = useLocation();
  return isMapPath(pathname, '') ? (
    <Suspense fallback={<MapPageLoading />}>
      <RoutesOfOpeningYear>
        <Index key={key} />
      </RoutesOfOpeningYear>
    </Suspense>
  ) : (
    notFound
  );
};
const Summary = () =>
  isYearPath(useLocation().pathname, '/summary') ? (
    <Suspense fallback={<PageLoading />}>
      <SummaryPage />
    </Suspense>
  ) : (
    notFound
  );
const TravelRoute = () => {
  const { search } = useLocation();
  if (!hasTravelAccess())
    return <Navigate to={{ pathname: '/', search }} replace />;
  return (
    <Suspense fallback={<MapPageLoading />}>
      <TravelPage />
    </Suspense>
  );
};
const TravelSummary = () => {
  const { pathname, search } = useLocation();
  if (!hasTravelAccess())
    return <Navigate to={{ pathname: '/', search }} replace />;
  return isYearPath(pathname, '/travel/summary') ? (
    <Suspense fallback={<PageLoading />}>
      <TravelSummaryPage />
    </Suspense>
  ) : (
    notFound
  );
};

// a chunk an open tab asks for after a redeploy: reload for the new build
// (newBuild.ts), or show the error page
window.addEventListener('vite:preloadError', (event) => {
  if (reloadForNewBuild()) event.preventDefault();
});

// the journeys each ride or walk was a leg of, a few kilobytes, asked for
// at once: an activity opened after they come shows its journey from its
// first frame (ActivityFeed.tsx)
if (hasTravelAccess()) loadTravelLinks().catch(() => {});

// once the page has loaded and the browser has a moment, the summary and
// travel pages' code downloads in the background, so opening them doesn't
// wait (on a phone there is no pointing at a link to start it early); not
// on a connection that asks to save data, or a slow one, where a page's
// code comes when it is opened
const prefetchPages = () => {
  if (sparingConnection()) return;
  prefetchSummary();
  if (hasTravelAccess()) {
    prefetchTravel();
    prefetchTravelSummary();
  }
};
window.addEventListener(
  'load',
  () => {
    if ('requestIdleCallback' in window) {
      requestIdleCallback(prefetchPages, { timeout: 5000 });
    } else {
      setTimeout(prefetchPages, 2000);
    }
  },
  { once: true }
);

const routes = createBrowserRouter(
  [
    // one route for the map page's two addresses, so a move between them
    // keeps the page (and its map) as it is
    {
      element: <MapPage />,
      errorElement: <ErrorPage />,
      children: [
        { index: true },
        { path: ':year' },
        { path: 'activities/:activityId' },
      ],
    },
    {
      path: 'summary',
      element: <Summary />,
      errorElement: <ErrorPage />,
      children: [{ index: true }, { path: ':year' }],
    },
    // the travel page's addresses, /travel, /travel/2019, /travel/<journey
    // id> and /travel/<journey id>/<n> for a leg, in one route, as the map
    // page has
    {
      path: 'travel',
      element: <TravelRoute />,
      errorElement: <ErrorPage />,
      children: [
        { index: true },
        { path: ':journeyId' },
        { path: ':journeyId/:leg' },
      ],
    },
    // the travel summary, /travel/summary and a year's, /travel/summary/2019:
    // its own route, which comes before the travel page's journeys
    {
      path: 'travel/summary',
      element: <TravelSummary />,
      errorElement: <ErrorPage />,
      children: [{ index: true }, { path: ':year' }],
    },
    {
      path: '*',
      element: notFound,
      errorElement: <ErrorPage />,
    },
  ],
  { basename: import.meta.env.BASE_URL }
);

// index.html says Chinese; ?lang=en switches to English
document.documentElement.lang = IS_CHINESE ? 'zh-CN' : 'en';
document.title = siteMetadata.siteTitle;

ReactDOM.createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    <RouterProvider router={routes} />
  </React.StrictMode>
);
