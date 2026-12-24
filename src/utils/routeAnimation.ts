import { Coordinate } from './utils';

// Haversine distance calculation in meters
export const haversine = (a: Coordinate, b: Coordinate): number => {
  const toRad = (x: number) => (x * Math.PI) / 180;
  const R = 6371000; // meters
  const dLat = toRad(b[1] - a[1]);
  const dLon = toRad(b[0] - a[0]);
  const lat1 = toRad(a[1]);
  const lat2 = toRad(b[1]);
  const sinDLat = Math.sin(dLat / 2);
  const sinDLon = Math.sin(dLon / 2);
  const v =
    sinDLat * sinDLat + Math.cos(lat1) * Math.cos(lat2) * sinDLon * sinDLon;
  const c = 2 * Math.atan2(Math.sqrt(v), Math.sqrt(1 - v));
  return R * c;
};

// Calculate segment lengths and cumulative distances
const calculateSegmentLengths = (
  points: Coordinate[]
): {
  segLens: number[];
  total: number;
  cum: number[];
} => {
  const segLens: number[] = [];
  let total = 0;

  for (let i = 1; i < points.length; i++) {
    const d = haversine(points[i - 1], points[i]);
    segLens.push(d);
    total += d;
  }

  const cum: number[] = [0];
  for (let i = 0; i < segLens.length; i++) {
    cum.push(cum[i] + segLens[i]);
  }

  return { segLens, total, cum };
};

// Binary search to find segment index for target distance
const findSegmentIdx = (cum: number[], targetDist: number): number => {
  let left = 0;
  let right = cum.length - 2;

  while (left <= right) {
    const mid = Math.floor((left + right) / 2);
    if (cum[mid] <= targetDist && targetDist < cum[mid + 1]) {
      return mid;
    } else if (cum[mid] > targetDist) {
      right = mid - 1;
    } else {
      left = mid + 1;
    }
  }

  return Math.max(0, Math.min(cum.length - 2, left));
};

// Calculate visible points for current animation progress
const calculateVisiblePoints = (
  points: Coordinate[],
  segLens: number[],
  cum: number[],
  targetDist: number
): Coordinate[] => {
  const upTo = findSegmentIdx(cum, targetDist);
  const segStart = points[upTo];
  const segEnd = points[Math.min(upTo + 1, points.length - 1)];
  const segTotal = segLens[upTo] || 1;
  const segT = Math.max(0, Math.min(1, (targetDist - cum[upTo]) / segTotal));

  const visiblePoints: Coordinate[] = [];
  for (let i = 0; i <= upTo; i++) {
    visiblePoints.push(points[i]);
  }

  if (segT > 0 && segT < 1) {
    const lon = segStart[0] + (segEnd[0] - segStart[0]) * segT;
    const lat = segStart[1] + (segEnd[1] - segStart[1]) * segT;
    visiblePoints.push([lon, lat]);
  }

  return visiblePoints;
};

interface RouteAnimationConfig {
  speedMps?: number;
  minDuration?: number;
  maxDuration?: number;
}

export class RouteAnimator {
  // every point of the route: routes have a few hundred, so the trace
  // follows the line drawn under it exactly instead of cutting corners
  private points: Coordinate[];
  private segLens: number[];
  private total: number;
  private cum: number[];
  private duration: number;
  // the first frame's time, once it has come
  private startTime: number | null = null;
  private config: Required<RouteAnimationConfig>;
  private animationFrameId: number | null = null;

  constructor(
    points: Coordinate[],
    private onUpdate: (points: Coordinate[]) => void,
    private onComplete: () => void,
    config: RouteAnimationConfig = {}
  ) {
    // 4 km of the route a second, in 2.5 s at least and 4 s at most: up to
    // 10 km it takes 2.5 s, from 16 km 4 s. The map fits every route to
    // the screen, so a long ride needn't keep you waiting longer.
    this.config = {
      speedMps: 4000,
      minDuration: 2500,
      maxDuration: 4000,
      ...config,
    };

    this.points = points;

    const { segLens, total, cum } = calculateSegmentLengths(this.points);
    this.segLens = segLens;
    this.total = total;
    this.cum = cum;

    // Calculate animation duration
    const duration = (this.total / this.config.speedMps) * 1000;
    this.duration = Math.max(
      this.config.minDuration,
      Math.min(this.config.maxDuration, duration)
    );
  }

  start(): void {
    if (this.total <= 0) {
      this.onUpdate([]);
      this.onComplete();
      return;
    }

    // Start with first point
    this.onUpdate([this.points[0]]);
    this.animationFrameId = requestAnimationFrame(this.step);
  }

  stop(): void {
    if (this.animationFrameId) {
      cancelAnimationFrame(this.animationFrameId);
      this.animationFrameId = null;
    }
  }

  // One step a frame, at the screen's own rate. It used to skip a frame
  // that came a hair early for 60 a second, and to hold the line back
  // until it had gone 1% further on a long stretch between two points:
  // both drew it in uneven steps.
  private step = (t: number): void => {
    this.startTime ??= t;
    const p = Math.min(1, (t - this.startTime) / this.duration);

    // Animation complete
    if (p >= 1) {
      this.onUpdate(this.points);
      this.animationFrameId = null;
      this.onComplete();
      return;
    }

    this.onUpdate(
      calculateVisiblePoints(
        this.points,
        this.segLens,
        this.cum,
        p * this.total
      )
    );
    this.animationFrameId = requestAnimationFrame(this.step);
  };
}
