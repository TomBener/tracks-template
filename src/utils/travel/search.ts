import { journeyTitle, modeName, placeName } from '@/utils/travel/format';
import type { Dataset, Journey } from '@/utils/travel/types';

/**
 * What a journey is found by (src/utils/search.ts): its title and dates,
 * the places it reached, by name in both languages and with their city and
 * province, and each leg's mode, number (a flight's or a train's), airline
 * and stations, in Chinese and, where names.csv has them, in English. A
 * point shown as its city (新南门 as 成都, Quincy as Boston) is found by its
 * own name too: the page writes it under the city's (legStations).
 */
export const journeySearchText = (data: Dataset, journey: Journey) => {
  const english = (text: string) => (text && data.names?.[text]) || '';
  const places = journey.route.flatMap((id) => {
    const place = data.places[id];
    if (!place) return [id];
    return [
      placeName(place),
      place.name,
      place.nameEn,
      id,
      english(id),
      place.city,
      place.prefecture,
      place.province,
      place.cityEn,
    ];
  });
  const legs = journey.legs.flatMap((index) => {
    const leg = data.legs[index];
    if (!leg) return [];
    return [
      leg.mode,
      modeName(leg.mode),
      leg.number,
      leg.carrier,
      english(leg.carrier),
      leg.fromStation,
      english(leg.fromStation),
      leg.toStation,
      english(leg.toStation),
    ];
  });
  return [
    journeyTitle(data, journey),
    journey.start,
    journey.end,
    ...places,
    ...legs,
  ]
    .filter(Boolean)
    .join(' ')
    .toLowerCase();
};
