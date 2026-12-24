import { useRef } from 'react';
import { t } from '@/utils/const';
import useToolbar from '@/hooks/useToolbar';
import { RouteMetric, formatMetric, metricLabel } from '@/utils/routeMetric';
import styles from './style.module.css';

interface IRouteMetricControlProps {
  // the open activity's sport, for pace or speed
  type: string;
  // what its recording can colour the route by
  metrics: RouteMetric[];
  // the one shown; null draws the route in a single colour
  metric: RouteMetric | null;
  range: [number, number] | null;
  ramp: string[] | null;
  onChange: (_metric: RouteMetric | 'none') => void;
}

/**
 * Under the map's caption while one activity is open: what its route is
 * coloured by, and the scale, slow or low on the left.
 */
const RouteMetricControl = ({
  type,
  metrics,
  metric,
  range,
  ramp,
  onChange,
}: IRouteMetricControlProps) => {
  const tabs = useRef<HTMLDivElement>(null);
  const toolbar = useToolbar(tabs, { selection: true });
  return (
    <div className={`glass ${styles.metricPanel}`}>
      <div
        ref={tabs}
        className={styles.metricTabs}
        role="toolbar"
        aria-label={t('轨迹颜色', 'Route colour')}
        {...toolbar}
      >
        {(['none', ...metrics] as const).map((m) => (
          <button
            key={m}
            type="button"
            aria-pressed={(metric ?? 'none') === m}
            onClick={() => onChange(m)}
          >
            {m === 'none' ? t('单色', 'Plain') : metricLabel(m, type)}
          </button>
        ))}
      </div>
      {metric && range && ramp && (
        <>
          <div
            aria-hidden="true"
            className={styles.metricRamp}
            style={{ background: `linear-gradient(90deg, ${ramp.join(', ')})` }}
          />
          <div className={styles.metricScale}>
            <span>{formatMetric(metric, range[0], type)}</span>
            {metric === 'grade' && <span>0%</span>}
            <span>{formatMetric(metric, range[1], type)}</span>
          </div>
        </>
      )}
    </div>
  );
};

export default RouteMetricControl;
