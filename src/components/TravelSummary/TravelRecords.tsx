import { memo } from 'react';
import { Link, useLocation } from 'react-router';
import openOnMap from '@/components/Summary/openOnMap';
import { t } from '@/utils/const';
import { travelPath } from '@/utils/travel/address';
import {
  fullDate,
  journeyTitle,
  nf,
  placeName,
  when,
} from '@/utils/travel/format';
import type { TravelRecord } from '@/utils/travel/summary';
import type { Dataset } from '@/utils/travel/types';

const LABELS: Record<TravelRecord['kind'], string> = {
  flight: t('最长一段飞行', 'Longest flight'),
  train: t('最长一段火车', 'Longest train ride'),
  road: t('最长一段汽车', 'Longest ride by road'),
  longest: t('最久的一次旅程', 'Longest journey'),
  farthest: t('最远的一次旅程', 'Farthest journey'),
};

/**
 * The longest flight, train ride and ride by road, and the journey that
 * took the most days and the one that went furthest, one to a row; each
 * opens on the travel map, a leg as itself.
 */
const TravelRecords = ({
  records,
  data,
}: {
  records: TravelRecord[];
  data: Dataset;
}) => {
  const { search } = useLocation();
  if (!records.length) return null;
  return (
    <ul className="-my-3 divide-y divide-line">
      {records.map(({ kind, journey, leg: i, value }) => {
        const leg = i === undefined ? null : data.legs[i];
        const n = i === undefined ? null : journey.legs.indexOf(i) + 1;
        const what = leg
          ? `${placeName(data.places[leg.from])} → ${placeName(data.places[leg.to])}`
          : journeyTitle(data, journey);
        return (
          <li key={kind}>
            <Link
              to={{ pathname: travelPath(journey.id, n), search }}
              onClick={openOnMap}
              className="group flex items-center gap-4 py-3"
            >
              <span className="min-w-0 flex-1">
                <span className="block text-xs text-muted">{LABELS[kind]}</span>
                <span className="mt-1 block truncate text-sm font-medium transition-colors group-hover:text-brand">
                  {what}
                </span>
                <span className="tabular block text-xs text-muted">
                  {leg ? fullDate(leg.date) : when(journey)}
                </span>
              </span>
              <span className="tabular shrink-0 text-right text-2xl font-bold tracking-tight">
                {nf.format(Math.round(value))}
                <span className="ml-1 text-sm font-medium text-muted">
                  {kind === 'longest' ? t('天', 'days') : 'km'}
                </span>
              </span>
            </Link>
          </li>
        );
      })}
    </ul>
  );
};

export default memo(TravelRecords);
