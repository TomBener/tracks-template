import { useEffect, useState } from 'react';

/**
 * Up to 1000 evenly spaced samples of an activity's recording, the highest
 * heart rate always among them, written by sync/strava_web_sync.py to
 * public/streams/<id>.json. Each array has one value per sample; a stream
 * the activity didn't record is left out (no heart rate without a strap, no
 * distance indoors).
 */
export interface Streams {
  // seconds from the start
  time: number[];
  // metres from the start, by the watch: a little off the route's length
  distance?: number[];
  altitude?: (number | null)[];
  // metres per second
  velocity_smooth?: (number | null)[];
  heartrate?: (number | null)[];
  temp?: (number | null)[];
  cadence?: (number | null)[];
  watts?: (number | null)[];
  // 1 while moving, 0 while stopped
  moving?: number[];
}

// one request per activity for the page's lifetime
const loaded = new Map<number, Promise<Streams | null>>();

const loadStreams = (activityId: number) => {
  let streams = loaded.get(activityId);
  if (!streams) {
    streams = fetch(
      `${import.meta.env.BASE_URL}streams/${activityId}.json?v=${import.meta.env.DEPLOY_ID}`
    )
      // a missing file comes back as the page itself (Vercel's rewrite,
      // Vite's fallback), not as a 404
      .then((response) =>
        response.ok && response.headers.get('content-type')?.includes('json')
          ? (response.json() as Promise<Streams>)
          : null
      )
      // a failed request is tried again the next time the activity opens
      .catch(() => {
        loaded.delete(activityId);
        return null;
      });
    loaded.set(activityId, streams);
  }
  return streams;
};

/**
 * The activity's streams: undefined while they load, null when it has none
 * (or no activity is given).
 */
export const useStreams = (
  activityId: number | null
): Streams | null | undefined => {
  const [result, setResult] = useState<{
    activityId: number;
    streams: Streams | null;
  } | null>(null);
  useEffect(() => {
    if (activityId === null) return;
    let current = true;
    loadStreams(activityId).then((streams) => {
      if (current) setResult({ activityId, streams });
    });
    return () => {
      current = false;
    };
  }, [activityId]);
  if (activityId === null) return null;
  return result?.activityId === activityId ? result.streams : undefined;
};
