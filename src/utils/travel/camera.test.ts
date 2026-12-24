import { describe, expect, it } from 'vitest';
import { cameraFor, fitCamera, globeRadius as radius } from './camera';
import { greatCircle, type LatLon } from './geo';

const BOX = { width: 800, height: 600 };

describe('globeRadius', () => {
  // measured on mapbox-gl 2.15 (map.project, 0.1° of latitude at the centre)
  it("matches mapbox's globe at 45° zoomed out, the centre's latitude closer in", () => {
    const merc = (zoom: number, lat: number) =>
      (512 * 2 ** zoom) / (2 * Math.PI * Math.cos((lat * Math.PI) / 180));
    expect(radius(2, 70) / merc(2, 45)).toBeCloseTo(1, 4);
    expect(radius(1, 0) / merc(1, 45)).toBeCloseTo(1, 4);
    expect(radius(4, 70) / merc(4, 45)).toBeCloseTo(1.5337, 3);
    expect(radius(4, 0) / merc(4, 0)).toBeCloseTo(1.2071, 3);
    expect(radius(4.5, -30) / merc(4.5, -30)).toBeCloseTo(1.0351, 3);
    expect(radius(5, 70) / merc(5, 70)).toBeCloseTo(1, 4);
    expect(radius(8, 40) / merc(8, 40)).toBeCloseTo(1, 4);
  });
});

describe('cameraFor', () => {
  it('goes as close as allowed to a single place', () => {
    const cam = cameraFor([[30.25, 120.2]], BOX, 9);
    expect(cam.center[0]).toBeCloseTo(30.25, 6);
    expect(cam.center[1]).toBeCloseTo(120.2, 6);
    expect(cam.zoom).toBe(9);
  });

  it('fits two places on the equator across the box', () => {
    const cam = cameraFor(
      [
        [0, 10],
        [0, 30],
      ],
      BOX,
      20
    );
    expect(cam.center[0]).toBeCloseTo(0, 6);
    expect(cam.center[1]).toBeCloseTo(20, 6);
    // each place sits sin(10°) of the globe's radius from the middle: half the width
    expect(radius(cam.zoom, 0) * Math.sin(Math.PI / 18)).toBeCloseTo(400, 3);
  });

  it('centres a flight over the pole on its way there, not on the Pacific', () => {
    const boston: LatLon = [42.35883, -71.05783];
    const beijing: LatLon = [39.90278, 116.40114];
    const cam = cameraFor(greatCircle(boston, beijing), BOX, 9);
    expect(cam.center[0]).toBeGreaterThan(70);
    // zoomed out just enough for the whole way to fill the box: each point
    // on the globe as seen from straight above the centre, in pixels
    const r = radius(cam.zoom, cam.center[0]);
    const RAD = Math.PI / 180;
    const [lat0, lon0] = cam.center;
    const xy = greatCircle(boston, beijing).map(([lat, lon]) => ({
      x: r * Math.cos(lat * RAD) * Math.sin((lon - lon0) * RAD),
      y:
        r *
        (Math.cos(lat0 * RAD) * Math.sin(lat * RAD) -
          Math.sin(lat0 * RAD) *
            Math.cos(lat * RAD) *
            Math.cos((lon - lon0) * RAD)),
    }));
    const halfW = Math.max(...xy.map((p) => Math.abs(p.x)));
    const halfH = Math.max(...xy.map((p) => Math.abs(p.y)));
    expect(halfW).toBeLessThan(400.5);
    expect(halfH).toBeLessThan(300.5);
    expect(Math.max(halfW / 400, halfH / 300)).toBeGreaterThan(0.99);
  });

  it('keeps the same view across the 180° meridian', () => {
    const a = cameraFor(
      [
        [-17, 178],
        [-18, -178],
      ],
      BOX,
      20
    );
    const b = cameraFor(
      [
        [-17, 178],
        [-18, 182],
      ],
      BOX,
      20
    );
    expect(Math.abs(Math.abs(a.center[1]) - 180)).toBeLessThan(1);
    expect(a.center[1]).toBeCloseTo(b.center[1], 6);
    expect(a.zoom).toBeCloseTo(b.zoom, 6);
  });

  it('shows the whole globe, turned to most of them, for places all round it', () => {
    const china: LatLon[] = [
      [30, 120],
      [31, 121],
      [30, 104],
      [40, 116],
    ];
    const cam = cameraFor(
      [...china, [42, -71], [-34.6, -58.4], [-33.9, 151.2]],
      BOX,
      6
    );
    expect(radius(cam.zoom, cam.center[0])).toBeCloseTo(300 * 0.92, 3);
    expect(cam.center[1]).toBeGreaterThan(90);
    expect(cam.center[1]).toBeLessThan(150);
  });

  it('fits places on one side of the globe, however far apart', () => {
    // China, Boston and Paris: all on the side that faces the Arctic
    const cam = cameraFor(
      [
        [30, 120],
        [30, 104],
        [42, -71],
        [48.9, 2.4],
      ],
      BOX,
      6
    );
    expect(cam.center[0]).toBeGreaterThan(45);
    expect(radius(cam.zoom, cam.center[0])).toBeGreaterThan(300 * 0.92);
  });
});

const NO_INSETS = { top: 0, right: 0, bottom: 0, left: 0 };

describe('fitCamera', () => {
  it('fits the points in the part the insets leave free, with room round them', () => {
    const points: [number, number][] = [
      [0, -10],
      [0, 10],
    ];
    const wide = fitCamera(points, 9, 800, 600, NO_INSETS);
    const panel = fitCamera(points, 9, 800, 600, { ...NO_INSETS, left: 400 });
    expect(wide.zoom).toBeLessThan(cameraFor(points, BOX, 9).zoom);
    expect(panel.zoom).toBeLessThan(wide.zoom);
    expect(panel.center[1]).toBeCloseTo(0, 6);
  });
});
