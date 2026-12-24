import { t } from '@/utils/const';
import styles from './style.module.css';
import type { RouteFlight } from './useRouteFlight';

/**
 * The flight along the route on the map: play or pause, and its speed.
 * On the open activity's chart in the list, and over the map when the map
 * is full screen and the list hidden.
 */
const FlightButtons = ({ flight }: { flight: RouteFlight }) => {
  const label = flight.flying
    ? t('暂停飞行', 'Pause the flight')
    : t('沿轨迹飞行', 'Fly along the route');
  return (
    <>
      <button
        type="button"
        className={styles.flightPlay}
        onClick={flight.toggle}
        aria-label={label}
        title={label}
      >
        <svg viewBox="0 0 16 16" aria-hidden="true">
          {flight.flying ? (
            <path d="M4 3h3v10H4zM9 3h3v10H9z" />
          ) : (
            <path d="M5 2.5v11l9-5.5z" />
          )}
        </svg>
      </button>
      <button
        type="button"
        className={styles.flightSpeed}
        onClick={flight.nextSpeed}
        aria-label={`${t('飞行速度', 'Flight speed')} ${flight.speed}`}
        title={t('飞行速度', 'Flight speed')}
      >
        {flight.speed}
      </button>
    </>
  );
};

export default FlightButtons;
