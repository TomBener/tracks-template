import { type ReactNode, useRef } from 'react';
import { t } from '@/utils/const';
import useToolbar from '@/hooks/useToolbar';
import styles from './style.module.css';

// drawn inline in currentColor, so they follow the theme like the text does
const Icon = ({ children }: { children: ReactNode }) => (
  <svg
    viewBox="0 0 24 24"
    fill="none"
    stroke="currentColor"
    strokeWidth="1.75"
    strokeLinecap="round"
    strokeLinejoin="round"
    aria-hidden="true"
  >
    {children}
  </svg>
);

const ICONS = {
  expand: (
    <path d="M8 4H6a2 2 0 0 0-2 2v2M16 4h2a2 2 0 0 1 2 2v2M8 20H6a2 2 0 0 1-2-2v-2M16 20h2a2 2 0 0 0 2-2v-2" />
  ),
  shrink: (
    <path d="M4 8h2a2 2 0 0 0 2-2V4M20 8h-2a2 2 0 0 1-2-2V4M4 16h2a2 2 0 0 1 2 2v2M20 16h-2a2 2 0 0 0-2 2v2" />
  ),
  bulb: (
    <>
      <path d="M15 14c.2-1 .7-1.7 1.5-2.5 1-.9 1.5-2.2 1.5-3.5A6 6 0 0 0 6 8c0 1 .2 2.2 1.5 3.5.7.7 1.3 1.5 1.5 2.5" />
      <path d="M9 18h6M10 21.5h4" />
    </>
  ),
  bulbOff: (
    <>
      <path d="M16.8 11.2c.8-.9 1.2-2 1.2-3.2a6 6 0 0 0-9.3-5M3 3l18 18M6.3 6.3a4.67 4.67 0 0 0 1.2 5.2c.7.7 1.3 1.5 1.5 2.5" />
      <path d="M9 18h6M10 21.5h4" />
    </>
  ),
  flame: (
    <path d="M12 3c.5 3-2 4.5-2 7.5a2 2 0 0 0 4 0c0-.8-.3-1.5-.7-2 2.2 1 3.7 3.2 3.7 5.5a5 5 0 0 1-10 0c0-3.5 2.5-6.5 5-11Z" />
  ),
  layers: (
    <>
      <path d="m12 3.5 8.5 4.5-8.5 4.5L3.5 8 12 3.5Z" />
      <path d="m3.5 12.5 8.5 4.5 8.5-4.5M3.5 16.5 12 21l8.5-4.5" />
    </>
  ),
  plus: <path d="M12 5.5v13M5.5 12h13" />,
  minus: <path d="M5.5 12h13" />,
};

interface IMapToolbarProps {
  fullscreen: boolean;
  onToggleFullscreen: () => void;
  // the basemap is shown; without onToggleLights there is no switch for it
  lights: boolean;
  onToggleLights?: () => void;
  // satellite imagery under the basemap's labels; no button without
  // onToggleSatellite
  satellite?: boolean;
  onToggleSatellite?: () => void;
  // several routes are shown: they can all take the heat look
  heat: boolean;
  onToggleHeat?: () => void;
  // one route is shown, which the 3D map can show
  terrain: boolean;
  onToggleTerrain?: () => void;
  // a mouse zooms with buttons; a touch screen pinches
  onZoom?: (_by: 1 | -1) => void;
}

/**
 * The map's buttons, down its right edge: full screen, the basemap, the
 * satellite imagery, and the heat look (several routes) or the 3D map (one
 * route); at the foot, for a mouse, zoom in and out. Each label names what a click does, so no
 * button carries aria-pressed: "Hide the basemap, pressed" would read as
 * the basemap being hidden.
 */
const MapToolbar = ({
  fullscreen,
  onToggleFullscreen,
  lights,
  onToggleLights,
  satellite = false,
  onToggleSatellite,
  heat,
  onToggleHeat,
  terrain,
  onToggleTerrain,
  onZoom,
}: IMapToolbarProps) => {
  const bar = useRef<HTMLDivElement>(null);
  const toolbar = useToolbar(bar, { vertical: true });
  const button = (
    label: string,
    onClick: () => void,
    content: ReactNode,
    on = false
  ) => (
    <button
      type="button"
      onClick={onClick}
      aria-label={label}
      title={label}
      className={on ? styles.on : undefined}
    >
      {content}
    </button>
  );
  return (
    <>
      <div
        ref={bar}
        className={`glass ${styles.toolbar}`}
        role="toolbar"
        aria-label={t('地图', 'Map')}
        {...toolbar}
      >
        {button(
          fullscreen
            ? t('退出全屏', 'Exit full screen')
            : t('全屏', 'Full screen'),
          onToggleFullscreen,
          <Icon>{fullscreen ? ICONS.shrink : ICONS.expand}</Icon>
        )}
        {onToggleLights &&
          button(
            lights
              ? t('隐藏底图', 'Hide the basemap')
              : t('显示底图', 'Show the basemap'),
            onToggleLights,
            <Icon>{lights ? ICONS.bulb : ICONS.bulbOff}</Icon>
          )}
        {onToggleSatellite &&
          button(
            satellite
              ? t('回到普通地图', 'Back to the plain map')
              : t('卫星图', 'Satellite map'),
            onToggleSatellite,
            <Icon>{ICONS.layers}</Icon>,
            satellite
          )}
        {onToggleTerrain
          ? button(
              terrain
                ? t('回到平面地图', 'Back to the flat map')
                : t('查看 3D 地形', 'Show the 3D terrain'),
              onToggleTerrain,
              '3D',
              terrain
            )
          : onToggleHeat &&
            button(
              heat
                ? t('按运动类型着色', 'Colour by sport')
                : t('热力图：常走的路更亮', 'Heatmap: busy roads glow'),
              onToggleHeat,
              <Icon>{ICONS.flame}</Icon>,
              heat
            )}
      </div>
      {onZoom && (
        <div className={`glass ${styles.toolbar} ${styles.zoom}`}>
          {button(
            t('放大', 'Zoom in'),
            () => onZoom(1),
            <Icon>{ICONS.plus}</Icon>
          )}
          {button(
            t('缩小', 'Zoom out'),
            () => onZoom(-1),
            <Icon>{ICONS.minus}</Icon>
          )}
        </div>
      )}
    </>
  );
};

export default MapToolbar;
