import { Marker } from 'react-map-gl';
import { ROUTE_END_COLOR, ROUTE_START_COLOR } from '@/utils/const';

// Where the open route starts and ends: a green dot and a red one, ringed
// in white, as its share image (utils/shareImage.ts) and most sports apps
// mark them. The end shows once the route has been drawn: it fades in as
// the drawing's head fades out there (FADE in index.tsx), so a loop isn't
// drawn from a red dot. With reduced motion the route is drawn at once,
// and so is its end. The end is drawn last, so on a loop it sits on the
// start.

interface IRouteMarkerProperties {
  startLon: number;
  startLat: number;
  endLon: number;
  endLat: number;
  // the route's drawing has finished
  drawn: boolean;
}

const Dot = ({ color, shown = true }: { color: string; shown?: boolean }) => (
  <div
    aria-hidden="true"
    className={`size-3 rounded-full border-2 border-white shadow-[0_0_3px_rgb(0_0_0/0.35)] transition-opacity duration-[600ms] motion-reduce:transition-none ${
      shown ? 'opacity-100' : 'opacity-0'
    }`}
    style={{ backgroundColor: color }}
  />
);

const RouteMarker = ({
  startLon,
  startLat,
  endLon,
  endLat,
  drawn,
}: IRouteMarkerProperties) => (
  <>
    <Marker key="start" longitude={startLon} latitude={startLat}>
      <Dot color={ROUTE_START_COLOR} />
    </Marker>
    <Marker key="end" longitude={endLon} latitude={endLat}>
      <Dot color={ROUTE_END_COLOR} shown={drawn} />
    </Marker>
  </>
);

export default RouteMarker;
