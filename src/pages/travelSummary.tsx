import {
  use,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import { loadTravelData } from '@/utils/travel/data';
import CountUp from '@/components/CountUp';
import Layout from '@/components/Layout';
import YearTabs from '@/components/Panel/YearTabs';
import Card from '@/components/Summary/Card';
import JourneyCalendar from '@/components/TravelSummary/JourneyCalendar';
import ModeTable from '@/components/TravelSummary/ModeTable';
import PeriodChart from '@/components/TravelSummary/PeriodChart';
import Places from '@/components/TravelSummary/Places';
import Ranked from '@/components/TravelSummary/Ranked';
import TravelRecords from '@/components/TravelSummary/TravelRecords';
import YearStrips from '@/components/TravelSummary/YearStrips';
import { useThemeChangeCounter } from '@/hooks/useTheme';
import { t } from '@/utils/const';
import {
  rememberYear,
  rememberedYear,
  showYear,
  yearInAddress,
} from '@/utils/rememberYear';
import {
  earthText,
  journeyTitle,
  nameIn,
  nf,
  placeName,
  stationName,
} from '@/utils/travel/format';
import { totals, yearsOf } from '@/utils/travel/stats';
import {
  airlines,
  journeyDays,
  periodRows,
  reached,
  records,
  routes,
  stations,
} from '@/utils/travel/summary';
import type { Dataset } from '@/utils/travel/types';

// The travel summary: every year's journeys, or one year's, in numbers, as
// the activities' summary page has them: how far and how, which days, where
// to, the records, and the routes, stations and airlines most used. Its
// numbers are the travel page's panel's (stats.ts).

const LISTED = 8;
const whole = (v: number) => nf.format(Math.round(v));

let cachedDerived: {
  data: Dataset;
  years: number[];
  yearTabs: string[];
  titleOf: (_id: string) => string;
} | null = null;
const getDerived = (data: Dataset) => {
  if (cachedDerived?.data !== data) {
    const years = yearsOf(data);
    const titles = new Map(
      data.journeys.map((j) => [j.id, journeyTitle(data, j)])
    );
    cachedDerived = {
      data,
      years,
      yearTabs: years.map(String),
      titleOf: (id: string) => titles.get(id) ?? id,
    };
  }
  return cachedDerived;
};

// The year picked and how far down the page is, kept in the page's history
// entry, as on the activities' summary (total.tsx): Back to the page, from
// a journey opened here, shows it as it was left.
interface Kept {
  year: string;
  y: number;
}
const readKept = (): Kept | null => {
  const kept = window.history.state?.travelSummary;
  return typeof kept?.year === 'string' && typeof kept?.y === 'number'
    ? kept
    : null;
};
const keep = (kept: Kept) => {
  try {
    window.history.replaceState(
      { ...window.history.state, travelSummary: kept },
      ''
    );
  } catch {
    // Safari allows only so many calls in a few seconds
  }
};

const TravelSummaryPage = () => {
  const data = use(loadTravelData());
  const { years, yearTabs, titleOf } = getDerived(data);
  const themeKey = useThemeChangeCounter();
  const [kept] = useState(readKept);
  // the year in the address (/travel/summary/2019), the one shown as the
  // page was left too; else the year picked on another page
  const [year, setYear] = useState(() => {
    const asked = yearInAddress('/travel/summary', yearTabs);
    if (asked !== null) return asked;
    if (kept) return yearTabs.includes(kept.year) ? kept.year : 'Total';
    return rememberedYear(yearTabs) ?? 'Total';
  });
  useEffect(() => {
    showYear('/travel/summary', year, 'Total');
  }, [year]);
  useLayoutEffect(() => {
    window.scrollTo(0, kept ? kept.y : 0);
  }, [kept]);
  // kept at every click, before its own handler runs (a record opens the
  // travel map), and half a second after a scroll
  const yearRef = useRef(year);
  yearRef.current = year;
  useEffect(() => {
    const save = () => keep({ year: yearRef.current, y: window.scrollY });
    let timer: number | undefined;
    const saveSoon = () => {
      window.clearTimeout(timer);
      timer = window.setTimeout(save, 500);
    };
    window.addEventListener('click', save, true);
    window.addEventListener('scroll', saveSoon, { passive: true });
    return () => {
      window.clearTimeout(timer);
      window.removeEventListener('click', save, true);
      window.removeEventListener('scroll', saveSoon);
    };
  }, []);
  const changeYear = (picked: string) => {
    rememberYear(picked);
    setYear(picked);
    keep({ year: picked, y: window.scrollY });
  };

  const all = year === 'Total';
  const y = all ? null : Number(year);
  const sums = useMemo(() => totals(data, y), [data, y]);
  const rows = useMemo(() => periodRows(data, y), [data, y]);
  const days = useMemo(() => journeyDays(data, y), [data, y]);
  const where = useMemo(() => reached(data, y), [data, y]);
  const best = useMemo(() => records(data, y), [data, y]);
  const ways = useMemo(
    () =>
      routes(data, y)
        .slice(0, LISTED)
        .map((r) => ({
          key: r.between.join(),
          label: `${placeName(data.places[r.ids[0]])} ⇄ ${placeName(data.places[r.ids[1]])}`,
          count: r.count,
          detail: `${whole(r.km / r.count)} km`,
        })),
    [data, y]
  );
  const hubs = useMemo(
    () =>
      stations(data, y)
        .slice(0, LISTED)
        .map((s) => ({
          key: s.name,
          label: stationName(data, s.name),
          count: s.count,
        })),
    [data, y]
  );
  const flown = useMemo(
    () =>
      airlines(data, y)
        .slice(0, LISTED)
        .map((s) => ({
          key: s.name,
          label: nameIn(data, s.name),
          count: s.count,
        })),
    [data, y]
  );
  const times = (n: number) => t(`${n} 次`, `${n}×`);
  const legsOf = (n: number) =>
    t(`${n} 段`, `${n} ${n === 1 ? 'flight' : 'flights'}`);

  const kpis = [
    { label: t('旅程', 'Journeys'), value: sums.journeys },
    { label: t('行程', 'Legs'), value: sums.legs },
    { label: t('旅程天数', 'Days on journeys'), value: days.size },
    // counted from two on: one country says nothing
    ...(sums.countries.length > 1
      ? [{ label: t('国家', 'Countries'), value: sums.countries.length }]
      : []),
    { label: t('地点', 'Places'), value: sums.places },
  ];

  return (
    <Layout>
      <div className="mx-auto w-full max-w-6xl lg:px-4">
        <YearTabs years={yearTabs} year={year} flush onChange={changeYear} />
        <div className="space-y-5 px-4 pt-10 pb-20 lg:space-y-6 lg:px-1 lg:pt-14">
          {/* the distance, as large as the page allows, over a strip of
              the other numbers between two hairlines */}
          <section>
            <p className="eyebrow">
              {all
                ? years.length
                  ? `${years[years.length - 1]} – ${years[0]}`
                  : ''
                : t(`${year} 年`, year)}
            </p>
            <p className="mt-3 flex items-baseline gap-3">
              <span className="text-[clamp(4rem,17vw,8.5rem)] leading-[0.88] font-bold tracking-[-0.035em] [font-stretch:112%]">
                <CountUp value={sums.km} format={whole} />
              </span>
              <span className="text-xl font-medium text-muted lg:text-2xl">
                km
              </span>
            </p>
            <p className="mt-3 text-sm text-muted">{earthText(sums.km)}</p>
            <dl className="mt-8 grid grid-cols-3 gap-y-5 border-y border-line py-5 sm:flex lg:mt-10">
              {kpis.map(({ label, value }) => (
                <div
                  key={label}
                  className="min-w-0 border-line sm:flex-1 sm:border-l sm:px-5 sm:first:border-l-0 sm:first:pl-0"
                >
                  <dt className="truncate text-xs text-muted">{label}</dt>
                  <dd className="mt-1 text-lg font-semibold whitespace-nowrap lg:text-xl">
                    <CountUp value={value} format={whole} />
                  </dd>
                </div>
              ))}
            </dl>
          </section>

          <div className="grid gap-5 lg:grid-cols-5 lg:gap-6">
            <Card
              title={
                all
                  ? t('每年里程', 'Distance by year')
                  : t('每月里程', 'Distance by month')
              }
              className="lg:col-span-3"
            >
              <PeriodChart
                rows={rows}
                byYear={all}
                onPick={changeYear}
                themeKey={themeKey}
              />
            </Card>
            <Card
              title={t('交通方式', 'Ways to travel')}
              className="lg:col-span-2"
            >
              <ModeTable byMode={sums.byMode} />
            </Card>
          </div>

          {/* the days a journey took: a year's calendar, or every year in
              a row of its days */}
          <Card
            title={t('旅程中的日子', 'Days on journeys')}
            note={t(`${days.size} 天`, `${days.size} days`)}
          >
            {y === null ? (
              <YearStrips
                years={years}
                days={days}
                title={titleOf}
                onPick={changeYear}
              />
            ) : (
              <JourneyCalendar year={y} days={days} title={titleOf} />
            )}
          </Card>

          <div className="grid gap-5 lg:grid-cols-5 lg:gap-6">
            <Card
              title={t('到过的地点', 'Places reached')}
              className="lg:col-span-3"
            >
              <Places reached={where} places={data.places} year={y} />
            </Card>
            <Card title={t('之最', 'Records')} className="lg:col-span-2">
              <TravelRecords records={best} data={data} />
            </Card>
          </div>

          <div className="grid gap-5 lg:grid-cols-3 lg:gap-6">
            <Card title={t('常走的路线', 'Routes most taken')}>
              <Ranked items={ways} unit={times} />
            </Card>
            <Card title={t('车站和机场', 'Stations and airports')}>
              <Ranked items={hubs} unit={times} />
            </Card>
            {flown.length > 0 && (
              <Card title={t('航空公司', 'Airlines')}>
                <Ranked items={flown} unit={legsOf} />
              </Card>
            )}
          </div>
        </div>
      </div>
    </Layout>
  );
};

export default TravelSummaryPage;
