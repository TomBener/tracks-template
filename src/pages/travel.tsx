import {
  use,
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import { loadFog, loadTravelData } from '@/utils/travel/data';
import Layout from '@/components/Layout';
import YearTabs from '@/components/Panel/YearTabs';
import TravelMap, { type TravelMapHandle } from '@/components/Travel/TravelMap';
import TravelOverview from '@/components/Travel/TravelOverview';
import ModeBreakdown from '@/components/Travel/ModeBreakdown';
import JourneyList, { type Reveal } from '@/components/Travel/JourneyList';
import FogOverview from '@/components/Travel/FogOverview';
import { FOG_UNTIL_EN, FOG_UNTIL_ZH, type FogData } from '@/utils/fogOfWorld';
import { legsOverFog } from '@/utils/travel/fog';
import { t } from '@/utils/const';
import {
  rememberYear,
  rememberedYear,
  showYear,
  yearInAddress,
  yearUrl,
} from '@/utils/rememberYear';
import { pushMapAddress } from '@/utils/utils';
import {
  FOG_PATH,
  isFogPath,
  isTravelPath,
  journeyInAddress,
  legInAddress,
  travelPath,
} from '@/utils/travel/address';
import { journeyTitle, modeName, when } from '@/utils/travel/format';
import { mapInsets, panelRight } from '@/utils/travel/insets';
import { legLines } from '@/utils/travel/lines';
import { shownJourneys, totals, yearsOf } from '@/utils/travel/stats';
import { MODES, type Dataset, type Mode } from '@/utils/travel/types';

// The travel page: every journey between cities, on the map, laid out as
// the map page is. On a wide screen the map fills the window and the panel
// floats over its left side on the glass it shares with the header; on a
// phone the map is pinned to the top and the panel scrolls under it. The
// panel has the years, the numbers, the modes (the key to the lines'
// colours, and a filter), and the journeys, which unfold their legs. An
// open journey is in the address, /travel/<id>, as an open activity is on
// the map page, and a leg picked in it too, /travel/<id>/<n>.

const BASE = import.meta.env.BASE_URL.replace(/\/$/, '');

const buildDerived = (data: Dataset) => {
  const journeyById = new Map(data.journeys.map((j) => [j.id, j]));
  const lines = legLines(data);
  const years = yearsOf(data);
  const yearTabs = years.map(String);
  // the year the page opens on, which the address leaves out: the newest
  const firstYear = String(data.journeys[0]?.year);

  // the journey the address names, if there is one by that name
  const journeyHere = () => {
    const id = journeyInAddress(
      window.location.pathname,
      window.location.hash,
      BASE
    );
    return id !== null && journeyById.has(id) ? id : null;
  };
  // the leg of that journey the address names (data.legs' index), if it has
  // one by that number
  const legHere = (id: string | null) => {
    const n = legInAddress(window.location.pathname, BASE);
    const j = id === null ? undefined : journeyById.get(id);
    return j && n !== null && n <= j.legs.length ? j.legs[n - 1] : null;
  };
  // with no journey open, the address names the year: /travel/2019
  const urlOf = (
    id: string | null,
    leg: number | null,
    year: number | null
  ) => {
    if (id === null)
      return yearUrl(
        '/travel',
        year === null ? 'Total' : String(year),
        firstYear
      );
    const n = leg === null ? 0 : journeyById.get(id)!.legs.indexOf(leg) + 1;
    return `${BASE}${travelPath(id, n > 0 ? n : null)}${window.location.search}`;
  };
  const here = () =>
    window.location.pathname + window.location.search + window.location.hash;
  // the Fog of World footprint's tab: its address, and whether it is the
  // address now
  const fogUrl = () => `${BASE}${FOG_PATH}${window.location.search}`;
  const fogHere = () => HAS_FOG && isFogPath(window.location.pathname, BASE);
  // the address now, in place
  const replaceAddress = (url: string) => {
    if (here() !== url)
      window.history.replaceState(window.history.state, '', url);
  };
  // The address in its own form, in place: a journey that doesn't exist
  // goes, and a leg it doesn't have, and an older link's hash
  // (/travel#2025-xian) becomes the path.
  const tidyAddress = (year: number | null) => {
    if (fogHere()) return replaceAddress(fogUrl());
    const id = journeyHere();
    replaceAddress(urlOf(id, legHere(id), year));
  };
  // a new history entry for a journey or a leg opened or closed, which Back
  // undoes, as the map page writes /activities/<id>
  const writeAddress = (
    id: string | null,
    leg: number | null,
    year: number | null
  ) => {
    const url = urlOf(id, leg, year);
    if (here() !== url) pushMapAddress(url);
  };
  return {
    journeyById,
    lines,
    years,
    yearTabs,
    FIRST_YEAR: firstYear,
    journeyHere,
    legHere,
    tidyAddress,
    writeAddress,
    urlOf,
    fogUrl,
    fogHere,
    replaceAddress,
  };
};

let cachedDerived: {
  data: Dataset;
  value: ReturnType<typeof buildDerived>;
} | null = null;
const getDerived = (data: Dataset) => {
  if (cachedDerived?.data !== data) {
    cachedDerived = { data, value: buildDerived(data) };
  }
  return cachedDerived.value;
};

// how a journey was opened: from its row in the list (a second tap closes
// it), on the map, by the address (a link, Back / Forward), or by find in
// page reaching its legs
type How = 'list' | 'map' | 'address' | 'find';

// The tab after the oldest year: the footprint the Fog of World app kept
// (src/static/fog-of-world), on the map in place of the journeys, with a
// panel of its own. It has no time and no journeys, so no year, list or
// number takes it in, and the address keeps the year it was opened from.
// Without the app's files there is no tab.
const FOG_TAB = 'fog-of-world';
const HAS_FOG = Boolean(import.meta.env.HAS_FOG);

// for whoever reads the page: how to read the lines and the numbers
const NOTES = [
  t(
    '弧线仅连接各段行程的起止地点，并非实际路线；骑行与步行按实际轨迹绘制。',
    'Arcs join only the start and end of each leg and do not show the actual route; rides and walks follow their recorded tracks.'
  ),
  t(
    '里程按两地直线距离计算，骑行与步行按实际距离计算；所示时刻均为当地时间。',
    'Distances are straight-line, except rides and walks, which use the distance travelled; all times are local.'
  ),
];

const Travel = () => {
  const data = use(loadTravelData());
  const {
    journeyById,
    lines,
    years,
    yearTabs,
    FIRST_YEAR,
    journeyHere,
    legHere,
    tidyAddress,
    writeAddress,
    urlOf,
    fogUrl,
    fogHere,
    replaceAddress,
  } = getDerived(data);
  // the journey in the address is open from the first render, and the map
  // opens on it, or on its leg in the address
  const [initial] = useState(journeyHere);
  const [initialLeg] = useState(() => legHere(initial));
  // the open journey's year; else the year in the address (/travel/2019),
  // or the year picked on 地图 or 统计; else, as the map page opens on its
  // newest year, the newest journey's
  const [year, setYear] = useState<number | null>(() => {
    const j = initial === null ? undefined : journeyById.get(initial);
    if (j) return j.year;
    const asked =
      yearInAddress('/travel', yearTabs) ?? rememberedYear(yearTabs);
    if (asked !== null) return asked === 'Total' ? null : Number(asked);
    return data.journeys[0]?.year ?? null;
  });
  const [mode, setMode] = useState<Mode | null>(null);
  const [selected, setSelected] = useState<string | null>(initial);
  const [leg, setLeg] = useState<number | null>(initialLeg);
  // the Fog of World footprint, while its tab is open; its tab while it
  // loads, and after a load that failed; and the legs it could meet
  // drawn over it, or not
  const [fog, setFog] = useState<FogData | null>(null);
  const [fogLoading, setFogLoading] = useState(false);
  const [fogFailed, setFogFailed] = useState(false);
  const [fogLegs, setFogLegs] = useState(false);
  // the latest opening of the tab, which a move since then outdates
  const fogRequest = useRef(0);
  const closeFog = useCallback(() => {
    fogRequest.current++;
    setFog(null);
    setFogLoading(false);
    setFogFailed(false);
  }, []);
  const fogShown = fog !== null || fogLoading;
  const now = useRef({ year, mode, selected, leg, fogShown });
  now.current = { year, mode, selected, leg, fogShown };
  // the year shown, in the address, unless it names an open journey
  useEffect(() => {
    if (selected === null)
      showYear('/travel', year === null ? 'Total' : String(year), FIRST_YEAR);
  }, [year, selected, FIRST_YEAR]);

  const map = useRef<TravelMapHandle>(null);
  const panelRef = useRef<HTMLElement>(null);
  const mapBoxRef = useRef<HTMLElement>(null);

  // What happens once the page has drawn a change: the map moves, the
  // address follows, the focus moves. A render is asked for, so the steps
  // run even when the state stays as it was.
  const afterDraw = useRef<(() => void)[]>([]);
  const [, setDraws] = useState(0);
  const later = useCallback((step: () => void) => {
    afterDraw.current.push(step);
    setDraws((n) => n + 1);
  }, []);
  useLayoutEffect(() => {
    for (const step of afterDraw.current.splice(0)) step();
  });

  // how the list brings the row of a journey opened elsewhere into view,
  // taken once by that row
  const revealRef = useRef<{ id: string; how: Reveal } | null>(
    initial ? { id: initial, how: 'instant' } : null
  );
  const takeReveal = useCallback((id: string) => {
    const asked = revealRef.current;
    if (asked?.id !== id) return null;
    revealRef.current = null;
    return asked.how;
  }, []);
  // and the row of a leg picked by the address (a link, Back), the same way
  const legRevealRef = useRef<number | null>(initialLeg);
  const takeLegReveal = useCallback((i: number) => {
    if (legRevealRef.current !== i) return false;
    legRevealRef.current = null;
    return true;
  }, []);

  // the map's caption and the attribution start at the panel's edge
  useLayoutEffect(() => {
    const mark = () =>
      mapBoxRef.current?.style.setProperty('--map-left', `${panelRight()}px`);
    mark();
    window.addEventListener('resize', mark);
    document.addEventListener('fullscreenchange', mark);
    return () => {
      window.removeEventListener('resize', mark);
      document.removeEventListener('fullscreenchange', mark);
    };
  }, []);

  // a visit starts at the top, and a journey in the link is scrolled to
  // (its row does that); the address takes its own form
  useLayoutEffect(() => {
    if (initial === null) window.scrollTo(0, 0);
    tidyAddress(now.current.year);
  }, [initial, tidyAddress]);

  // the panel back at its top for another year or mode: beside the map it
  // scrolls on its own; on a phone the page scrolls, under the pinned map
  const scrollPanelToTop = useCallback(() => {
    const panel = panelRef.current;
    const box = mapBoxRef.current;
    if (!panel || !box) return;
    if (getComputedStyle(panel).overflowY === 'auto') {
      panel.scrollTo({ top: 0 });
      return;
    }
    const hidden =
      panel.getBoundingClientRect().top - box.getBoundingClientRect().bottom;
    if (hidden < 0) window.scrollBy({ top: hidden, behavior: 'instant' });
  }, []);

  // a journey opened or closed, and the leg of it in the address, if any
  const select = useCallback(
    (id: string | null, how: How, legAt: number | null = null) => {
      const prev = now.current.selected;
      const next = id !== null && how === 'list' && prev === id ? null : id;
      const j = next === null ? undefined : journeyById.get(next);
      // a journey outside the year or mode shown: every year and mode again
      const outside =
        !!j &&
        !shownJourneys(data, now.current.year, now.current.mode).includes(j);
      // the focus in the closing journey's legs, which hide: to its row
      const row = prev
        ? document.querySelector(`[data-journey="${CSS.escape(prev)}"]`)
        : null;
      const focusBack =
        next !== prev && !!row?.contains(document.activeElement);
      const legNext = next === null ? null : legAt;
      // a journey opened over the footprint (by Back / Forward or find in
      // page): back to the journeys
      if (next !== null) closeFog();
      setSelected(next);
      setLeg(legNext);
      if (outside) {
        setYear(null);
        setMode(null);
      }
      if (next !== null && (how === 'map' || how === 'address'))
        revealRef.current = { id: next, how: 'smooth' };
      legRevealRef.current = legNext;
      later(() => {
        // a journey closed moves nothing: the map stays where it is, and
        // the year's tab shows every journey again
        if (next !== null) {
          map.current?.showJourney(next);
          if (legNext !== null) map.current?.showLeg(legNext);
        }
        if (how !== 'address') writeAddress(next, legNext, now.current.year);
        if (focusBack)
          row?.querySelector<HTMLElement>('button')?.focus({
            preventScroll: true,
          });
      });
    },
    [data, journeyById, later, writeAddress, closeFog]
  );

  const onList = useCallback((id: string) => select(id, 'list'), [select]);
  const onPick = useCallback((id: string) => select(id, 'map'), [select]);
  const onClear = useCallback(() => select(null, 'map'), [select]);

  // another year, or another mode: every journey it shows, none open
  const filter = useCallback(
    (next: { year: number | null; mode: Mode | null }) => {
      const open = now.current.selected !== null;
      closeFog();
      setYear(next.year);
      setMode(next.mode);
      setSelected(null);
      setLeg(null);
      scrollPanelToTop();
      later(() => {
        map.current?.showAll();
        if (open) writeAddress(null, null, now.current.year);
        // from the footprint's tab: the year's address, in place, as a
        // year picked after another
        else if (fogHere()) replaceAddress(urlOf(null, null, now.current.year));
      });
    },
    [
      later,
      scrollPanelToTop,
      writeAddress,
      closeFog,
      fogHere,
      replaceAddress,
      urlOf,
    ]
  );
  // The footprint's tab: once its data has loaded (the tab shows it
  // loading meanwhile), the map leaves the journeys for it, fitted whole; a
  // year picked after it wins. A load that fails says so in the caption.
  // Picked on the tabs, its address, /travel/fog, takes the year's place,
  // as another year's would, or is a new entry after an open journey's;
  // opened by the address (a link, Back), it is there already.
  const openFog = useCallback(
    (how: 'tab' | 'address') => {
      const request = ++fogRequest.current;
      setFogLoading(true);
      setFogFailed(false);
      loadFog().then(
        (footprint) => {
          if (request !== fogRequest.current) return;
          const open = now.current.selected !== null;
          setFogLoading(false);
          setFog(footprint);
          setSelected(null);
          setLeg(null);
          scrollPanelToTop();
          later(() => {
            map.current?.showFog(footprint.bounds);
            if (how === 'address') return;
            if (open) pushMapAddress(fogUrl());
            else replaceAddress(fogUrl());
          });
        },
        () => {
          if (request !== fogRequest.current) return;
          setFogLoading(false);
          setFogFailed(true);
        }
      );
    },
    [later, scrollPanelToTop, fogUrl, replaceAddress]
  );
  // the footprint's address as the page opens
  useEffect(() => {
    if (fogHere()) openFog('address');
    // the first address only
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  const toggleFogLegs = useCallback(() => setFogLegs((on) => !on), []);
  // the modes of the legs drawn over the footprint, for its key
  const fogModes = useMemo(() => {
    if (!fog) return [];
    const legs = legsOverFog(
      data,
      fog.provinces.map(([province]) => province)
    );
    return MODES.filter((m) => legs.some((i) => data.legs[i].mode === m));
  }, [data, fog]);
  const pickTab = useCallback(
    (tab: string) => {
      if (tab === FOG_TAB) {
        openFog('tab');
        return;
      }
      rememberYear(tab);
      filter({ year: tab === 'Total' ? null : Number(tab), mode: null });
    },
    [filter, openFog]
  );
  // picking the mode that is already picked shows every mode again
  const pickMode = useCallback(
    (m: Mode) =>
      filter({
        year: now.current.year,
        mode: now.current.mode === m ? null : m,
      }),
    [filter]
  );
  const clearMode = useCallback(
    () => filter({ year: now.current.year, mode: null }),
    [filter]
  );

  // a leg of the open journey, or none: the map goes to it, or back to the
  // whole journey, and the address follows (Back undoes it), unless the
  // change came from the address
  const focusLeg = useCallback(
    (i: number | null, how: 'list' | 'map' | 'address') => {
      setLeg(i);
      // picked elsewhere than in the list: its row comes into view
      if (how !== 'list') legRevealRef.current = i;
      later(() => {
        if (i !== null) map.current?.showLeg(i);
        else if (now.current.selected)
          map.current?.showJourney(now.current.selected);
        if (how !== 'address')
          writeAddress(now.current.selected, i, now.current.year);
      });
    },
    [later, writeAddress]
  );
  // a leg tapped in the list; again, back to the whole journey
  const onLeg = useCallback(
    (i: number) => focusLeg(now.current.leg === i ? null : i, 'list'),
    [focusLeg]
  );
  // the same for one of the open journey's lines tapped on the map
  const onPickLeg = useCallback(
    (i: number) => focusLeg(now.current.leg === i ? null : i, 'map'),
    [focusLeg]
  );

  useEffect(() => {
    // Back / Forward between the page's own addresses; not a move to
    // another page, which the router handles
    const onPop = () => {
      if (!isTravelPath(window.location.pathname, BASE)) return;
      tidyAddress(now.current.year);
      const id = journeyHere();
      const legAt = legHere(id);
      if (id !== now.current.selected) select(id, 'address', legAt);
      else if (legAt !== now.current.leg) focusLeg(legAt, 'address');
      // the footprint's tab, opened or left by Back / Forward (for a
      // journey, select left it)
      if (fogHere()) {
        if (!now.current.fogShown) openFog('address');
      } else if (now.current.fogShown && id === null) {
        closeFog();
        later(() => map.current?.showAll());
      }
    };
    // Escape closes a place's list of journeys, then the open journey
    const onKey = (ev: KeyboardEvent) => {
      if (ev.key !== 'Escape' || map.current?.dismiss()) return;
      if (now.current.selected) select(null, 'map');
    };
    // find in page reached a closed journey's legs: open that journey
    const onMatch = (ev: Event) => {
      const id = (ev.target as Element).closest<HTMLElement>('[data-journey]')
        ?.dataset.journey;
      if (id && id !== now.current.selected) select(id, 'find');
    };
    window.addEventListener('popstate', onPop);
    window.addEventListener('keydown', onKey);
    document.addEventListener('beforematch', onMatch);
    return () => {
      window.removeEventListener('popstate', onPop);
      window.removeEventListener('keydown', onKey);
      document.removeEventListener('beforematch', onMatch);
    };
  }, [
    select,
    focusLeg,
    journeyHere,
    legHere,
    tidyAddress,
    fogHere,
    openFog,
    closeFog,
    later,
  ]);

  const shown = useMemo(
    () => shownJourneys(data, year, mode),
    [data, year, mode]
  );
  const sum = useMemo(() => totals(data, year, mode), [data, year, mode]);
  // the mode rows list every mode of the year, the picked one included
  const byMode = useMemo(() => totals(data, year).byMode, [data, year]);

  const open = selected === null ? undefined : journeyById.get(selected);
  const scope = [year === null ? null : String(year), mode && modeName(mode)]
    .filter(Boolean)
    .join(' · ');
  const caption = fogFailed
    ? t(
        '世界迷雾的足迹没有加载出来，请再点一次',
        'The Fog of World footprint didn’t load, please try again'
      )
    : fog
      ? t(
          `世界迷雾 · 截至 ${FOG_UNTIL_ZH}前后`,
          `Fog of World · to about ${FOG_UNTIL_EN}`
        )
      : open
        ? `${journeyTitle(data, open)} · ${when(open)}`
        : scope
          ? t(`${scope} 旅程`, `${scope} journeys`)
          : t('全部旅程', 'All journeys');

  return (
    <Layout fill>
      {/* as on the map page (pages/index.tsx): on a wide screen the map
          fills the window and the panel floats over its left side, on a
          sheet of glass it shares with the header; on a phone the map is
          pinned to the top and the panel scrolls under it */}
      <div className="flex min-h-0 flex-1 flex-col max-lg:[--map-h:max(45svh,240px)] max-lg:[overflow-anchor:none]">
        <section
          id="map-container"
          ref={mapBoxRef}
          className="sticky top-0 z-20 h-[var(--map-h)] border-line bg-page max-lg:border-b lg:absolute lg:inset-0 lg:z-0 lg:h-auto"
        >
          <TravelMap
            ref={map}
            data={data}
            lines={lines}
            year={year}
            mode={mode}
            selected={selected}
            initial={initial}
            initialLeg={initialLeg}
            focusedLeg={leg}
            caption={caption}
            onClear={open ? onClear : undefined}
            onPick={onPick}
            onPickLeg={onPickLeg}
            insets={mapInsets}
            fog={fog}
            fogLegs={fogLegs}
          />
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
            years={yearTabs}
            year={
              fogLoading || fog
                ? FOG_TAB
                : year === null
                  ? 'Total'
                  : String(year)
            }
            loading={fogLoading}
            extra={
              HAS_FOG
                ? { id: FOG_TAB, label: t('世界迷雾', 'Fog of World') }
                : undefined
            }
            onChange={pickTab}
          />
          {fog ? (
            <FogOverview
              fog={fog}
              legs={fogLegs}
              modes={fogModes}
              onToggleLegs={toggleFogLegs}
            />
          ) : (
            <>
              <TravelOverview
                totals={sum}
                year={year}
                years={years}
                mode={mode}
                onClearMode={clearMode}
              />
              <ModeBreakdown
                byMode={byMode}
                selected={mode}
                onSelect={pickMode}
              />
              <JourneyList
                data={data}
                lines={lines}
                journeys={shown}
                grouped={year === null}
                selected={selected}
                focusedLeg={leg}
                onSelect={onList}
                onLeg={onLeg}
                takeReveal={takeReveal}
                takeLegReveal={takeLegReveal}
              />
              <footer className="space-y-1 px-5 pb-8 text-xs leading-relaxed text-muted">
                {NOTES.map((note) => (
                  <p key={note}>{note}</p>
                ))}
              </footer>
            </>
          )}
        </aside>
      </div>
    </Layout>
  );
};

export default Travel;
