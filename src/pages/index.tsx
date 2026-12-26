import {
  useEffect,
  useLayoutEffect,
  useState,
  useMemo,
  useCallback,
  useRef,
  type CSSProperties,
} from 'react';
import type { FeatureCollection, LineString } from 'geojson';
import { Analytics } from '@vercel/analytics/react';
import Layout from '@/components/Layout';
import ActivityMap from '@/components/ActivityMap';
import IndoorCard from '@/components/IndoorCard';
import ActivityFeed from '@/components/Panel/ActivityFeed';
import CalendarHeatmap from '@/components/Panel/CalendarHeatmap';
import Overview from '@/components/Panel/Overview';
import Places from '@/components/Panel/Places';
import SportBreakdown from '@/components/Panel/SportBreakdown';
import YearTabs from '@/components/Panel/YearTabs';
import useActivities from '@/hooks/useActivities';
import { setScrub } from '@/hooks/useScrub';
import { useStreams } from '@/hooks/useStreams';
import { loadRoutes, prefetchRoutes, routesLoaded } from '@/hooks/useRoutes';
import {
  rememberYear,
  rememberedYear,
  showYear,
  yearInAddress,
  yearUrl,
} from '@/utils/rememberYear';
import { t } from '@/utils/const';
import {
  Activity,
  IViewState,
  activityIdFromAddress,
  activityUrl,
  isMapPath,
  pushMapAddress,
  hasRoute,
  isIndoorActivity,
  filterCityActivities,
  startPlace,
  mainCity,
  filterTypeActivities,
  filterYearActivities,
  geoJsonForActivities,
  getBoundsForGeoData,
  getMapFrame,
  MapPadding,
  recolorGeoData,
  sortDateFunc,
  ActivityIds,
} from '@/utils/utils';
import { placesOf, totalsByDay, totalsByType, totalsFor } from '@/utils/stats';
import { sameRoute } from '@/utils/sameRoute';
import { useThemeChangeCounter } from '@/hooks/useTheme';
import {
  ALL,
  Filter,
  MapAction,
  MapView,
  RevealRequest,
  captionForView,
  loadFailedCaption,
  nextReveal,
  nextView,
  openActivityId,
  openingYear,
} from './mapView';

// the activity in the address (/activities/<id>, or an older link's hash)
const activityInAddress = () =>
  activityIdFromAddress(window.location.pathname, window.location.hash);
// drop the activity from the address for the year's (none for this year,
// `first`), keeping ?lang=
const clearActivity = (year: string, first: string) => {
  if (activityInAddress() !== null) {
    pushMapAddress(yearUrl('', year, first));
  }
};

const samePadding = (a: MapPadding | undefined, b: MapPadding) =>
  !!a &&
  a.top === b.top &&
  a.bottom === b.bottom &&
  a.left === b.left &&
  a.right === b.right;

const filterActivities = (
  activities: Activity[],
  { year, type, city }: Filter,
  withType = true
) =>
  activities
    .filter(
      (activity) =>
        (year === 'Total' || filterYearActivities(activity, year)) &&
        (!withType || !type || filterTypeActivities(activity, type)) &&
        (!city || filterCityActivities(activity, city))
    )
    .sort(sortDateFunc);

const Index = () => {
  const { activities, years, thisYear, places: allPlaces } = useActivities();
  const themeChangeCounter = useThemeChangeCounter();
  // the year in the address (/2019); else the year picked on 旅程 or 统计,
  // unless the address opens an activity: at once when its routes are here,
  // as main.tsx waits for them, else as soon as they are (below)
  const [carried] = useState(
    () =>
      yearInAddress('', years) ??
      (activityInAddress() === null ? rememberedYear(years) : null)
  );
  // that year, or the year of the activity the address opens, from the
  // first render: not the newest year's numbers first
  const [filter, setFilter] = useState<Filter>(() => {
    const opening = openingYear(years, activities);
    return {
      year: opening !== null && routesLoaded([opening]) ? opening : thisYear,
      type: null,
      city: null,
    };
  });
  const filterRef = useRef(filter);
  filterRef.current = filter;
  // all of the filter's routes, a day, a spot or one activity: every move
  // between them is in ./mapView.ts. The activity open is the one in the
  // list and alone on the map; by id, since the list sorts its own copy.
  const [view, setView] = useState<MapView>(ALL);
  const viewRef = useRef(view);
  viewRef.current = view;
  const openId = openActivityId(view);
  const spotIds = view.kind === 'spot' ? view.ids : null;
  // a year whose routes didn't load: the map's caption says so until the
  // next move
  const [failedYear, setFailedYear] = useState<string | null>(null);
  // how the list brings the row of the activity a move opened into view
  // (see Reveal), taken once by that row. It stays across a move that keeps
  // the activity open, e.g. to its year while the year's routes load, and
  // goes with any other move, so it can't scroll to a row opened later.
  const revealRef = useRef<RevealRequest | null>(null);
  const changeView = useCallback((action: MapAction) => {
    const next = nextView(viewRef.current, action);
    viewRef.current = next;
    setView(next);
    setFailedYear(null);
    revealRef.current = nextReveal(revealRef.current, next, action);
    return next;
  }, []);
  const takeReveal = useCallback((activityId: number) => {
    const asked = revealRef.current;
    if (asked?.activityId !== activityId) return null;
    revealRef.current = null;
    return asked.reveal;
  }, []);
  const activityById = useMemo(() => {
    const byId = new Map(
      activities.map((activity) => [activity.activity_id, activity])
    );
    return (activityId: number) => byId.get(activityId);
  }, [activities]);
  // the year shown, in the address, unless it names an open activity
  useEffect(() => {
    showYear('', filter.year, thisYear);
  }, [filter.year, thisYear]);
  // a new number each time the year's routes are to grow onto the map
  // (ActivityMap's grow); null draws them all at once
  const [grow, setGrow] = useState<number | null>(null);

  // the activity showOnMap last showed, so the effect for an activity
  // opened by the address doesn't show it a second time
  const locatedActivityIdRef = useRef<number | null>(null);

  // a visit starts at the top, Back from the summary page too; an activity
  // in the link is scrolled to once its row opens
  useLayoutEffect(() => {
    window.scrollTo(0, 0);
  }, []);

  // the activity in the address: on the page's first render, and after
  // Back / Forward. One that doesn't exist leaves the address.
  useEffect(() => {
    const fromAddress = (atLoad: boolean) => {
      const activityId = activityInAddress();
      const activity =
        activityId === null ? undefined : activityById(activityId);
      // replace the address, keeping the router's state of the entry
      const replace = (url: string) => {
        const now =
          window.location.pathname +
          window.location.search +
          window.location.hash;
        if (now !== url) {
          window.history.replaceState(window.history.state, '', url);
        }
      };
      if (activityId !== null && !activity) {
        console.warn(`Activity ${activityId} not found`);
        replace(yearUrl('', filterRef.current.year, thisYear));
      }
      // a map address that names no activity (/activities/abc) goes back to
      // the plain map
      if (
        activityId === null &&
        /\/activities\//.test(window.location.pathname)
      ) {
        replace(yearUrl('', filterRef.current.year, thisYear));
      }
      // an older link (#activity_<id>, #run_<id>) takes the current form
      if (activity) replace(activityUrl(activity.activity_id));
      // nothing to close on a page that has only just loaded
      if (atLoad && !activity) return;
      // the list goes to its row: at once for a link, as on a phone it is
      // under the year's numbers and maybe hundreds of rows, far out of
      // view; after Back / Forward the page scrolls there, as for one opened
      // on the map
      changeView({
        type: 'address',
        activityId: activity ? activity.activity_id : null,
        day: activity ? activity.start_date_local.slice(0, 10) : null,
        reveal: atLoad ? 'instant' : 'smooth',
      });
    };
    fromAddress(true);

    // Back / Forward, and a link on the page (goToActivity); not a move to
    // another page, which the router handles
    const handlePopState = () => {
      if (!isMapPath(window.location.pathname)) return;
      fromAddress(false);
      // the year stays as it is, and an entry with another (/2020, left
      // before an activity was opened again) takes it, as on 旅程
      showYear('', filterRef.current.year, thisYear);
    };
    window.addEventListener('popstate', handlePopState);
    return () => {
      window.removeEventListener('popstate', handlePopState);
    };
    // activityById and thisYear never change, so this runs once
  }, [activityById, changeView, thisYear]);

  const filteredActivities = useMemo(
    () => filterActivities(activities, filter),
    [activities, filter]
  );
  // the sport rows list every sport in scope, the picked one included
  const scopeActivities = useMemo(
    () =>
      filter.type
        ? filterActivities(activities, filter, false)
        : filteredActivities,
    [activities, filter, filteredActivities]
  );
  const spotActivities = useMemo(() => {
    if (spotIds === null) return null;
    const ids = new Set(spotIds);
    return filteredActivities.filter((r) => ids.has(r.activity_id));
  }, [filteredActivities, spotIds]);
  // with a city picked, the distances are those inside it
  const totals = useMemo(
    () => totalsFor(filteredActivities, filter.city),
    [filteredActivities, filter.city]
  );
  const typeTotals = useMemo(
    () => totalsByType(scopeActivities, filter.city),
    [scopeActivities, filter.city]
  );
  const dayTotals = useMemo(
    () => totalsByDay(filteredActivities),
    [filteredActivities]
  );
  // 足迹: where the year's activities went, whatever sport or place is
  // picked in it, so the other places stay there to pick
  const places = useMemo(
    () =>
      filter.year === 'Total'
        ? allPlaces
        : placesOf(
            activities.filter((activity) =>
              filterYearActivities(activity, filter.year)
            )
          ),
    [activities, allPlaces, filter.year]
  );

  const routeGeoData = useMemo(() => {
    return geoJsonForActivities(filteredActivities.filter(hasRoute));
  }, [filteredActivities]);

  // a theme switch only recolours the routes; bounds and the year animation
  // key off routeGeoData, so they don't reset the view or replay
  const geoData = useMemo(() => {
    return recolorGeoData(routeGeoData);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [routeGeoData, themeChangeCounter]);

  // a single indoor activity is selected: a stat card covers the map
  const selectedIndoorActivity = useMemo(() => {
    if (openId === null) return null;
    const activity = filteredActivities.find((r) => r.activity_id === openId);
    return activity && isIndoorActivity(activity) ? activity : null;
  }, [filteredActivities, openId]);

  // a single activity with a route is selected: the map can tilt onto its
  // terrain
  const terrainActivity = useMemo(() => {
    if (openId === null) return null;
    const activity = filteredActivities.find((r) => r.activity_id === openId);
    return activity && hasRoute(activity) && !isIndoorActivity(activity)
      ? activity
      : null;
  }, [filteredActivities, openId]);
  // 3D stays on from one route to the next; it goes off when the picked
  // activity has no route to tilt, or when none is picked
  const [showTerrain, setShowTerrain] = useState(false);
  useEffect(() => {
    if (terrainActivity === null) setShowTerrain(false);
  }, [terrainActivity]);
  const toggleTerrain = useCallback(() => setShowTerrain((on) => !on), []);

  // what the watch recorded on the single activity shown, for its charts
  // and the 3D map's highest point; the point picked on them goes with the
  // activity
  const streams = useStreams(openId);
  useEffect(() => setScrub(null), [openId]);

  // The page opens on the place of the newest route; on a year picked here
  // (even the current one again) or on another page, or another filter, on
  // the main place (below).
  const [fitLatest, setFitLatest] = useState(
    () => carried === null || carried === thisYear
  );

  // Views are fitted to the part of the map that shows (getMapFrame): its
  // size, and the room the floating panel takes on its left, which the
  // camera keeps clear. The first render, before the map is laid out,
  // guesses them, and the measurement replaces the guess before anything
  // is painted. The size stays as it was when the page opened; the padding
  // follows the window, and goes while the map is in full screen.
  const [mapSize, setMapSize] = useState(() => getMapFrame().size);
  const [mapPadding, setMapPadding] = useState(() => getMapFrame().padding);
  useLayoutEffect(() => {
    const measure = (sizeToo: boolean) => {
      const frame = getMapFrame();
      if (sizeToo) setMapSize(frame.size);
      setMapPadding((old) =>
        samePadding(old, frame.padding) ? old : frame.padding
      );
    };
    measure(true);
    const remeasure = () => measure(false);
    window.addEventListener('resize', remeasure);
    document.addEventListener('fullscreenchange', remeasure);
    return () => {
      window.removeEventListener('resize', remeasure);
      document.removeEventListener('fullscreenchange', remeasure);
    };
  }, []);

  // for auto zoom, one place's routes, every one whole, as picking it in
  // 足迹 shows them: the place picked, with the routes that only pass
  // through it too; on opening, the place the newest route starts in; on a
  // year or another filter, the main one (mainCity)
  const bounds = useMemo(() => {
    if (filter.city) return getBoundsForGeoData(routeGeoData, mapSize, 'all');
    const routed = filteredActivities.filter(hasRoute);
    const newest = routed.length > 0 ? startPlace(routed[0]) : null;
    const city = fitLatest ? newest : mainCity(routed);
    if (city === null)
      return getBoundsForGeoData(
        routeGeoData,
        mapSize,
        fitLatest ? 'latest' : 'densest'
      );
    const ids = new Set(
      filteredActivities
        .filter((activity) => filterCityActivities(activity, city))
        .map((activity) => activity.activity_id)
    );
    return getBoundsForGeoData(
      {
        ...routeGeoData,
        features: routeGeoData.features.filter((feature) =>
          ids.has(feature.properties?.activity_id)
        ),
      },
      mapSize,
      'all'
    );
  }, [routeGeoData, filteredActivities, mapSize, fitLatest, filter.city]);

  const [viewState, setViewState] = useState<IViewState>(() => ({
    ...bounds,
    padding: mapPadding,
  }));
  // the camera keeps clear of the panel
  useLayoutEffect(() => {
    setViewState((prev) =>
      samePadding(prev.padding, mapPadding)
        ? prev
        : { ...prev, padding: mapPadding }
    );
  }, [mapPadding]);
  // Add state for animated geoData to handle the animation effect
  const [animatedGeoData, setAnimatedGeoData] = useState(geoData);
  const geoDataRef = useRef(geoData);
  geoDataRef.current = geoData;

  // recolour whatever is on the map (year, filter or one activity) on a
  // theme switch
  useEffect(() => {
    if (themeChangeCounter > 0) {
      setAnimatedGeoData((prev) => recolorGeoData(prev));
    }
  }, [themeChangeCounter]);

  // all of the filter's routes on the map; grown onto it when the filter
  // is new, at once otherwise
  const showRoutes = useCallback(
    (data: FeatureCollection<LineString>, growing: boolean) => {
      setAnimatedGeoData(data);
      setGrow((run) => (growing ? (run ?? 0) + 1 : null));
    },
    []
  );

  // the side panel, scrolled back to the top for a new filter: beside the
  // map it scrolls on its own; on a phone the page scrolls, under the map
  // pinned to the top of the screen
  const panelRef = useRef<HTMLElement>(null);
  const scrollPanelToTop = useCallback(() => {
    const panel = panelRef.current;
    const map = document.getElementById('map-container');
    if (!panel || !map) return;
    if (getComputedStyle(panel).overflowY === 'auto') {
      panel.scrollTo({ top: 0 });
      return;
    }
    const hidden =
      panel.getBoundingClientRect().top - map.getBoundingClientRect().bottom;
    if (hidden < 0) window.scrollBy({ top: hidden, behavior: 'instant' });
  }, []);

  // a filter whose year's routes are still loading waits for them, so the
  // map is fitted and animated with every route of it; only the last of
  // several quick picks is applied. Meanwhile the year tab shows that year
  // as picked, and loading; if the routes fail to load, the map's caption
  // says so, and picking the year again tries again.
  const filterRequest = useRef(0);
  const [loadingYear, setLoadingYear] = useState<string | null>(null);
  const whenRoutesLoaded = useCallback((year: string, apply: () => void) => {
    const request = ++filterRequest.current;
    if (routesLoaded([year])) {
      setLoadingYear(null);
      apply();
      return;
    }
    setLoadingYear(year);
    loadRoutes([year]).then(
      () => {
        if (request !== filterRequest.current) return;
        setLoadingYear(null);
        apply();
      },
      () => {
        if (request !== filterRequest.current) return;
        setLoadingYear(null);
        setFailedYear(year);
      }
    );
  }, []);

  // the other years' routes, once the page is up
  useEffect(prefetchRoutes, []);

  const applyNow = useCallback(
    (next: Filter) => {
      scrollPanelToTop();
      setFilter(next);
      changeView({ type: 'newFilter' });
      locatedActivityIdRef.current = null;
      setFitLatest(false);
      setGrow(null);
      clearActivity(filterRef.current.year, thisYear);
    },
    [scrollPanelToTop, changeView, thisYear]
  );
  const applyFilter = useCallback(
    (next: Filter) => whenRoutesLoaded(next.year, () => applyNow(next)),
    [whenRoutesLoaded, applyNow]
  );

  const changeYear = useCallback(
    (year: string) => {
      rememberYear(year);
      applyFilter({ year, type: null, city: null });
    },
    [applyFilter]
  );
  const carriedApplied = useRef(false);
  useEffect(() => {
    if (carriedApplied.current) return;
    carriedApplied.current = true;
    if (carried !== null && carried !== filterRef.current.year)
      changeYear(carried);
  }, [carried, changeYear]);

  // picking the sport that is already picked shows every sport again
  const changeType = useCallback(
    (type: string) =>
      applyFilter({
        ...filterRef.current,
        type: filterRef.current.type === type ? null : type,
      }),
    [applyFilter]
  );

  // a place is shown in the year it was picked in (or in every year), with
  // every sport; picking it again lets it go
  const changeCity = useCallback(
    (city: string) =>
      applyFilter(
        filterRef.current.city === city
          ? { ...filterRef.current, city: null }
          : { year: filterRef.current.year, type: null, city }
      ),
    [applyFilter]
  );

  const clearType = useCallback(
    () => applyFilter({ ...filterRef.current, type: null }),
    [applyFilter]
  );
  const clearCity = useCallback(
    () => applyFilter({ ...filterRef.current, city: null }),
    [applyFilter]
  );

  // The map shows these activities, fitted to their routes, and the address
  // names the one: the side of a move that opens an activity or a day.
  const showOnMap = useCallback(
    (activityIds: ActivityIds) => {
      const ids = new Set(activityIds);
      const selectedActivities = filteredActivities.filter((r) =>
        ids.has(r.activity_id)
      );
      if (!selectedActivities.length) {
        return;
      }
      locatedActivityIdRef.current =
        activityIds.length === 1 ? activityIds[0] : null;

      if (activityIds.length === 1) {
        const url = activityUrl(activityIds[0]);
        if (window.location.pathname + window.location.search !== url) {
          pushMapAddress(url);
        }
      } else {
        clearActivity(filterRef.current.year, thisYear);
      }

      const selectedGeoData = geoJsonForActivities(selectedActivities);

      // Stop any existing animation
      setGrow(null);

      // Update the animated geoData immediately to trigger ActivityMap animation
      setAnimatedGeoData(selectedGeoData);

      // fit the routes; an activity without one leaves the map where it is
      if (selectedGeoData.features.some((f) => f.geometry.coordinates.length)) {
        const fit = getBoundsForGeoData(selectedGeoData, mapSize);
        setViewState((prev) => ({ ...prev, ...fit }));
      }
    },
    [filteredActivities, mapSize, thisYear]
  );

  // no activity open any more: the address drops it
  const forgetOpen = useCallback(() => {
    locatedActivityIdRef.current = null;
    clearActivity(filterRef.current.year, thisYear);
  }, [thisYear]);

  // the map's close button: back to the whole selection, where the effects
  // below refit the map and replay its routes; an activity opened from the
  // routes through a spot goes back to those routes instead
  const clearSelection = useCallback(() => {
    changeView({ type: 'close' });
    forgetOpen();
  }, [changeView, forgetOpen]);

  // a row in the list; a second click on the open activity closes it
  const selectActivity = useCallback(
    (activityId: number) => {
      const next = changeView({ type: 'tapRow', activityId });
      if (openActivityId(next) === activityId) showOnMap([activityId]);
      else forgetOpen();
    },
    [changeView, showOnMap, forgetOpen]
  );

  // a day on the calendar: its one activity, or all of them together; a
  // second pick closes it
  const selectDay = useCallback(
    (day: string) => {
      const ids = filteredActivities
        .filter((r) => r.start_date_local.startsWith(day))
        .map((r) => r.activity_id);
      const before = viewRef.current;
      const next = changeView({ type: 'pickDay', day, activityIds: ids });
      if (next === before) return;
      if (next.kind === 'day') showOnMap(ids);
      else forgetOpen();
    },
    [filteredActivities, changeView, showOnMap, forgetOpen]
  );

  // a click on the routes on the map. One activity under it opens, and so
  // does the newest of one route done several times (its numbers list the
  // others); routes that only share the spot stay on the map and in the
  // list, to pick from there or by another click
  const pickRoutes = useCallback(
    (activityIds: number[]) => {
      const ids = new Set(activityIds);
      // newest first, as filteredActivities is
      const picked = filteredActivities.filter((r) => ids.has(r.activity_id));
      if (!picked.length) return;
      const newest = picked[0];
      const same = new Set(
        sameRoute(newest, activities).map((r) => r.activity_id)
      );
      if (picked.length === 1 || picked.every((r) => same.has(r.activity_id))) {
        // on a phone, scroll the page to its row
        changeView({
          type: 'openRoute',
          activityId: newest.activity_id,
          reveal: 'smooth',
        });
        showOnMap([newest.activity_id]);
        return;
      }
      // stopped here, not in the effect that draws the spot's routes: a
      // tick of the year's animation landing after that effect would draw
      // the year's routes over them
      setGrow(null);
      changeView({
        type: 'pickSpot',
        activityIds: picked.map((r) => r.activity_id),
      });
    },
    [filteredActivities, activities, changeView, showOnMap]
  );

  // an activity opened from a link that the current selection doesn't
  // include: switch to its year (the address only opens activities that
  // exist)
  useEffect(() => {
    if (
      openId === null ||
      filteredActivities.some((r) => r.activity_id === openId)
    )
      return;
    const target = activityById(openId);
    if (!target) return;
    const year = target.start_date_local.slice(0, 4);
    whenRoutesLoaded(year, () => {
      setFilter({ year, type: null, city: null });
      changeView({ type: 'yearOfOpen' });
    });
  }, [openId, activityById, filteredActivities, whenRoutesLoaded, changeView]);

  // an activity opened from a link, or by Back / Forward
  useEffect(() => {
    if (openId === null) {
      locatedActivityIdRef.current = null;
      return;
    }
    if (openId === locatedActivityIdRef.current) return;
    if (
      filteredActivities.some((activity) => activity.activity_id === openId)
    ) {
      showOnMap([openId]);
    }
  }, [filteredActivities, openId, showOnMap]);

  // all of the filter's routes, back from a day, a spot or an activity, or
  // a new filter: fit them; not on a theme switch, which only recolours them
  const showsAll = view.kind === 'all';
  useEffect(() => {
    if (showsAll) {
      setViewState((prev) => ({
        ...prev,
        ...bounds,
      }));
    }
  }, [bounds, showsAll]);

  // and draw them: grown onto the map for a new filter; at once when the
  // page opens, and back from a day, a spot or an activity (even one whose
  // link moved the filter to its year). A city picked, or let go, or any
  // filter while one is picked, draws them at once too: its routes are
  // wanted all together, not in the order they were made.
  const shownRoutesRef = useRef(routeGeoData);
  const shownCityRef = useRef(filter.city);
  useEffect(() => {
    const isNew = routeGeoData !== shownRoutesRef.current;
    const byCity = filter.city !== null || shownCityRef.current !== null;
    shownRoutesRef.current = routeGeoData;
    shownCityRef.current = filter.city;
    if (showsAll) {
      showRoutes(geoDataRef.current, isNew && !byCity);
    }
  }, [routeGeoData, showRoutes, showsAll, filter.city]);

  // the routes through a spot, with no activity open: the map stays where
  // it was clicked, so another click there narrows them down
  useEffect(() => {
    if (spotActivities === null || openId !== null) return;
    setAnimatedGeoData(geoJsonForActivities(spotActivities));
  }, [spotActivities, openId]);

  // and the list of them, brought up under the map on a phone, or to the
  // top of the side panel beside it
  useEffect(() => {
    if (spotIds === null) return;
    document
      .getElementById('activity-feed')
      ?.scrollIntoView({ block: 'start', behavior: 'smooth' });
  }, [spotIds]);

  const title =
    failedYear !== null
      ? loadFailedCaption(failedYear)
      : captionForView(view, filter, activityById);
  const pickedDay = view.kind === 'day' ? view.day : null;

  return (
    <Layout fill>
      {/* On a wide screen the map fills the window, and the panel floats
          over its left side on a sheet of glass that it shares with the
          header (Header's `floating`); the camera keeps clear of it
          (mapPadding), and the map's own caption and buttons start at its
          edge (--map-left). On a phone the map is pinned to the top of the
          screen and the panel scrolls under it, so an activity picked far
          down the list shows without a jump; taller in 3D, which needs
          the room. The browser's own scroll anchoring is off: the list
          keeps its place by hand. The map has the page's background: with
          the basemap hidden its canvas is see-through. */}
      <div
        className={`flex min-h-0 flex-1 flex-col max-lg:[overflow-anchor:none] ${
          showTerrain && terrainActivity !== null
            ? 'max-lg:[--map-h:max(65svh,240px)]'
            : 'max-lg:[--map-h:max(45svh,240px)]'
        }`}
      >
        <section
          id="map-container"
          className="sticky top-0 z-20 h-[var(--map-h)] border-line bg-page max-lg:border-b lg:absolute lg:inset-0 lg:z-0 lg:h-auto"
          style={{ '--map-left': `${mapPadding.left}px` } as CSSProperties}
        >
          <ActivityMap
            title={title}
            viewState={viewState}
            geoData={animatedGeoData}
            grow={grow}
            filtered={showsAll}
            setViewState={setViewState}
            terrainActivity={terrainActivity}
            streams={streams}
            terrain={showTerrain && terrainActivity !== null}
            onToggleTerrain={terrainActivity ? toggleTerrain : undefined}
            onClear={showsAll ? undefined : clearSelection}
            onPickRoutes={pickRoutes}
          />
          {selectedIndoorActivity && (
            <IndoorCard activity={selectedIndoorActivity} />
          )}
        </section>
        {/* the sheet of glass under the header and the panel */}
        <div
          aria-hidden="true"
          className="map-panel-glass glass pointer-events-none absolute top-3 bottom-3 left-3 z-30 hidden w-[var(--panel-w)] rounded-[20px] lg:block"
        />
        <aside
          id="map-panel"
          ref={panelRef}
          className="scroll-thin lg:absolute lg:top-[4.25rem] lg:bottom-[13px] lg:left-[13px] lg:z-30 lg:w-[calc(var(--panel-w)-2px)] lg:overflow-y-auto lg:overscroll-contain lg:rounded-b-[19px]"
        >
          <YearTabs
            years={years}
            year={loadingYear ?? filter.year}
            loading={loadingYear !== null}
            onChange={changeYear}
          />
          <Overview
            totals={totals}
            year={filter.year}
            years={years}
            type={filter.type}
            city={filter.city}
            onClearType={clearType}
            onClearCity={clearCity}
          />
          <SportBreakdown
            types={typeTotals}
            selected={filter.type}
            onSelect={changeType}
            themeKey={themeChangeCounter}
          />
          {filter.year === 'Total' ? (
            <Places places={places} city={filter.city} onSelect={changeCity} />
          ) : (
            <>
              <section className="px-5 pb-5">
                <h2 className="eyebrow pb-2">{t('日历', 'Calendar')}</h2>
                <CalendarHeatmap
                  year={filter.year}
                  days={dayTotals}
                  selected={pickedDay}
                  onSelect={selectDay}
                />
              </section>
              {/* a year spent in one place has nothing to pick from */}
              {Object.keys(places.cities).length > 1 && (
                <Places
                  key={filter.year}
                  places={places}
                  city={filter.city}
                  onSelect={changeCity}
                />
              )}
            </>
          )}
          <ActivityFeed
            activities={spotActivities ?? filteredActivities}
            selectedActivityId={openId}
            selectedDay={pickedDay}
            throughSpot={spotActivities !== null}
            onSelect={selectActivity}
            themeKey={themeChangeCounter}
            terrainActivityId={terrainActivity?.activity_id ?? null}
            terrain={showTerrain && terrainActivity !== null}
            onToggleTerrain={toggleTerrain}
            streams={streams}
            takeReveal={takeReveal}
          />
        </aside>
      </div>
      {/* Enable Audiences in Vercel Analytics: https://vercel.com/docs/concepts/analytics/audiences/quickstart */}
      {import.meta.env.VERCEL && <Analytics />}
    </Layout>
  );
};

export default Index;
