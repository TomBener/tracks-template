import { useMemo } from 'react';
import { useRoutesVersion } from '@/hooks/useRoutes';
import { setScrub, useScrub } from '@/hooks/useScrub';
import type { Streams } from '@/hooks/useStreams';
import { t } from '@/utils/const';
import { formatDistance, formatElevation } from '@/utils/stats';
import { streamAxis } from '@/utils/streamAxis';
import {
  type Activity,
  DIST_UNIT,
  ELEV_UNIT,
  isIndoorActivity,
} from '@/utils/utils';
import styles from './style.module.css';
import type { RouteFlight } from './useRouteFlight';

/**
 * The flight's progress over the full-screen map, where the list and its
 * chart are hidden: a bar to drag along the route, as the chart is, and
 * what the watch read at the point (how far, how high, the heart rate).
 * With no recording, only how far, along the route.
 */
const FlightProgress = ({
  activity,
  streams,
  flight,
}: {
  activity: Activity;
  streams: Streams | null;
  flight: RouteFlight;
}) => {
  const fraction = useScrub();
  // the route may arrive after the streams
  const routesVersion = useRoutesVersion();
  const axis = useMemo(
    () => {
      const axis = streams && streamAxis(activity, streams);
      return axis && axis.span > 0 && axis.shownSpan > 0 ? axis : null;
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [activity, streams, routesVersion]
  );

  const share =
    fraction === null ? 0 : axis ? axis.fromScrub(fraction) : fraction;
  const index = axis?.nearest(fraction) ?? null;
  const readings: string[] = [];
  if (axis) {
    readings.push(
      `${axis.figure(index === null ? 0 : axis.shown[index])} / ${axis.label(axis.shownSpan)}`
    );
    const altitude = index === null ? null : streams?.altitude?.[index];
    if (altitude != null && !isIndoorActivity(activity))
      readings.push(`${formatElevation(altitude)} ${ELEV_UNIT}`);
    const heartrate = index === null ? null : streams?.heartrate?.[index];
    if (heartrate != null) readings.push(`${Math.round(heartrate)} bpm`);
  } else {
    readings.push(
      `${formatDistance(share * activity.distance)} / ${formatDistance(activity.distance)} ${DIST_UNIT}`
    );
  }
  const reading = readings.join(' · ');

  return (
    <>
      <input
        type="range"
        className={styles.flightTrack}
        min={0}
        max={1000}
        value={Math.round(share * 1000)}
        onChange={(e) => {
          const c = Number(e.target.value) / 1000;
          const f = axis ? axis.toScrub(c) : c;
          setScrub(f);
          flight.seek(f);
        }}
        aria-label={t('飞行进度', 'Flight progress')}
        aria-valuetext={reading}
      />
      {/* in flight it changes every frame: not read out as it goes */}
      <span className={`tabular ${styles.flightReading}`} aria-hidden="true">
        {reading}
      </span>
    </>
  );
};

export default FlightProgress;
