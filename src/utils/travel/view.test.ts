import { describe, expect, it } from 'vitest';
import type { Dataset, Journey, Place } from './types';
import { fitCamera } from './camera';
import { openingCamera, openingPlaces } from './view';

const place = (id: string, country: string, lat: number, lon: number) =>
  [id, { id, name: id, nameEn: id, country, lat, lon }] as [string, Place];

const PLACES = Object.fromEntries([
  place('波士顿', 'US', 42.35883, -71.05783),
  place('纽约', 'US', 40.71273, -74.00602),
  place('费城', 'US', 39.95233, -75.16379),
  place('北京', 'CN', 39.90278, 116.40114),
  place('上海', 'CN', 31.2325, 121.469),
  place('杭州', 'CN', 30.24392, 120.20536),
  place('成都', 'CN', 30.57542, 104.0638),
  place('迪拜', 'AE', 25.07446, 55.18874),
]);

const journey = (
  id: string,
  start: string,
  end: string,
  route: string[]
): Journey => ({
  id,
  title: id,
  legs: [],
  start,
  end,
  year: Number(start.slice(0, 4)),
  km: 0,
  route,
  modes: [],
});

// newest first, as buildDataset sorts them
const dataset = (journeys: Journey[]): Dataset => ({
  places: PLACES,
  legs: [],
  journeys,
});

describe('openingPlaces', () => {
  it('opens on the whole country a long flight home ended in', () => {
    const data = dataset([
      journey('back', '2024-08-20', '2024-08-22', [
        '波士顿',
        '北京',
        '上海',
        '杭州',
      ]),
      journey('nyc', '2024-05-04', '2024-05-04', ['纽约', '波士顿']),
      // years before, and far from the rest: still in the country
      journey('old', '2015-01-19', '2015-01-19', ['杭州', '成都']),
    ]);
    expect(openingPlaces(data)).toEqual(['杭州', '北京', '上海', '成都']);
  });

  it('opens on the country of a stay abroad', () => {
    const data = dataset([
      journey('philly', '2024-07-10', '2024-07-12', ['波士顿', '费城']),
      journey('nyc', '2024-05-04', '2024-05-04', ['纽约', '波士顿']),
      journey('fly', '2024-01-15', '2024-01-15', ['杭州', '迪拜', '波士顿']),
    ]);
    expect(openingPlaces(data)).toEqual(['费城', '波士顿', '纽约']);
  });

  it('keeps the one place a journey abroad ended at, alone in its country', () => {
    const data = dataset([
      journey('fly', '2024-01-15', '2024-01-15', ['杭州', '迪拜', '波士顿']),
    ]);
    expect(openingPlaces(data)).toEqual(['波士顿']);
  });

  it('has nothing to open on without journeys', () => {
    expect(openingPlaces(dataset([]))).toEqual([]);
  });
});

describe('openingCamera', () => {
  const insets = { top: 56, right: 60, bottom: 28, left: 400 };

  it('fits the places the map opens on', () => {
    const data = dataset([
      journey('back', '2024-08-20', '2024-08-22', ['波士顿', '北京', '上海']),
      journey('old', '2015-01-19', '2015-01-19', ['杭州', '成都']),
    ]);
    const points = openingPlaces(data).map((id): [number, number] => [
      PLACES[id].lat,
      PLACES[id].lon,
    ]);
    expect(openingCamera(data, 1200, 800, insets)).toEqual(
      fitCamera(points, 7, 1200, 800, insets)
    );
  });

  it('fits every place without journeys', () => {
    const points = Object.values(PLACES).map((p): [number, number] => [
      p.lat,
      p.lon,
    ]);
    expect(openingCamera(dataset([]), 1200, 800, insets)).toEqual(
      fitCamera(points, 7, 1200, 800, insets)
    );
  });
});
