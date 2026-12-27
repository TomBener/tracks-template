import { memo, useState } from 'react';
import { IS_CHINESE, t } from '@/utils/const';
import { countryName, nf, placeName } from '@/utils/travel/format';
import type { Reached } from '@/utils/travel/summary';
import type { Dataset } from '@/utils/travel/types';

// places listed before 显示全部
const SHOWN = 10;

const monthFormat = new Intl.DateTimeFormat('en', {
  month: 'short',
  year: 'numeric',
  timeZone: 'UTC',
});
// "2015-07", "Jul 2015"
const monthOf = (date: string) =>
  IS_CHINESE
    ? date.slice(0, 7)
    : monthFormat.format(new Date(`${date}T00:00:00Z`));

const NewMark = () => (
  <span className="relative -top-px ml-1.5 inline-block rounded bg-brand-soft px-1 align-middle text-[0.625rem] leading-4 font-semibold text-brand">
    {t('新', 'new')}
  </span>
);

// a country's or place's name, and its mark when it is new: the mark goes
// with the name's last word (a Chinese name, all of it), so when a long name
// takes two lines the mark ends the second and never has a line of its own
const Name = ({ name, isNew }: { name: string; isNew: boolean }) => {
  const cut = name.lastIndexOf(' ') + 1;
  return (
    <td className="px-1 py-2 font-medium">
      {isNew ? (
        <>
          {name.slice(0, cut)}
          <span className="whitespace-nowrap">
            {name.slice(cut)}
            <NewMark />
          </span>
        </>
      ) : (
        name
      )}
    </td>
  );
};

const Head = ({ name }: { name: string }) => (
  <thead>
    <tr className="text-left text-xs text-muted">
      <th className="px-1 pb-2 font-medium">{name}</th>
      {/* the date and count columns as narrow as they can be, so the name
          has the rest of the row */}
      <th className="w-px pr-1 pb-2 pl-3 text-right font-medium whitespace-nowrap">
        {t('首次记录', 'Since')}
      </th>
      <th className="w-px pr-1 pb-2 pl-3 text-right font-medium whitespace-nowrap">
        {t('次数', 'Trips')}
      </th>
    </tr>
  </thead>
);

/**
 * Where the journeys went: how many countries, provinces and places, and
 * each country and place with the first day on record a journey reached it
 * and how many journeys did. In a year, what was new in it is marked. With
 * one country only, as in a year spent at home, the countries are neither
 * counted nor listed: the one row would say what the page already does. No
 * count of cities: abroad a place is a town or a sight as often as a city,
 * and in China the places already tell more than their cities would.
 */
const Places = ({
  reached,
  places,
  year,
}: {
  reached: Reached;
  places: Dataset['places'];
  year: number | null;
}) => {
  const [all, setAll] = useState(false);
  const isNew = (first: string) =>
    year !== null && first.startsWith(String(year));
  const abroad = reached.countries.length > 1;
  const counts = [
    ...(abroad
      ? [{ label: t('国家', 'Countries'), value: reached.countries.length }]
      : []),
    { label: t('省/州', 'Provinces/states'), value: reached.provinces },
    { label: t('地点', 'Places'), value: reached.places.length },
  ];
  const shown = all ? reached.places : reached.places.slice(0, SHOWN);

  return (
    <>
      <dl className="flex border-y border-line py-3.5">
        {counts.map(({ label, value }) => (
          <div
            key={label}
            className="min-w-0 flex-1 border-l border-line px-3 first:border-l-0 first:pl-0 last:pr-0"
          >
            <dt className="truncate text-xs text-muted">{label}</dt>
            <dd className="tabular mt-1 text-lg font-semibold">
              {nf.format(value)}
            </dd>
          </div>
        ))}
      </dl>

      <div
        className={`mt-6 grid gap-x-8 gap-y-6 ${abroad ? 'sm:grid-cols-2' : ''}`}
      >
        {abroad && (
          <table className="tabular w-full self-start text-sm">
            <Head name={t('国家', 'Country')} />
            <tbody>
              {reached.countries.map((c) => (
                <tr key={c.code} className="border-t border-line">
                  <Name name={countryName(c.code)} isNew={isNew(c.first)} />
                  <td className="px-1 py-2 text-right whitespace-nowrap text-muted">
                    {monthOf(c.first)}
                  </td>
                  <td className="px-1 py-2 text-right">
                    {nf.format(c.journeys)}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
        <div>
          <table className="tabular w-full text-sm">
            <Head name={t('地点', 'Place')} />
            <tbody>
              {shown.map((p) => (
                <tr key={p.name} className="border-t border-line">
                  <Name name={placeName(places[p.id])} isNew={isNew(p.first)} />
                  <td className="px-1 py-2 text-right whitespace-nowrap text-muted">
                    {monthOf(p.first)}
                  </td>
                  <td className="px-1 py-2 text-right">
                    {nf.format(p.journeys)}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
          {reached.places.length > SHOWN && (
            <button
              type="button"
              onClick={() => setAll(!all)}
              className="mt-2 text-xs font-medium text-brand hover:underline"
            >
              {all
                ? t('收起', 'Show fewer')
                : t(
                    `显示全部 ${reached.places.length} 个`,
                    `Show all ${reached.places.length}`
                  )}
            </button>
          )}
        </div>
      </div>
    </>
  );
};

export default memo(Places);
