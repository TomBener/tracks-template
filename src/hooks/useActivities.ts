import {
  locationForActivity,
  standardizeCountryName,
  typeForActivity,
} from '@/utils/utils';
import activities from 'virtual:activities';
// sets the newest year's routes on the activities before anything reads them
import '@/hooks/useRoutes';

// activities are static, so derive everything once for the whole app rather
// than once per component that calls the hook
let processedData: ReturnType<typeof processActivities> | null = null;

function processActivities() {
  const cities: Record<string, number> = {};
  const activityPeriod: Record<string, number> = {};
  const provinces: Set<string> = new Set();
  const countries: Set<string> = new Set();
  const years: Set<string> = new Set();

  activities.forEach((activity) => {
    const location = locationForActivity(activity);

    const periodName = typeForActivity(activity);
    if (periodName) {
      activityPeriod[periodName] = activityPeriod[periodName]
        ? activityPeriod[periodName] + 1
        : 1;
    }

    const { city, province, country } = location;
    // a route through more than one city in China counts in each, with the
    // part of its distance inside it; any other activity where it starts
    const distances =
      activity.city_distances ??
      (city.length > 1 ? { [city]: activity.distance } : {});
    for (const [name, distance] of Object.entries(distances))
      cities[name] = (cities[name] ?? 0) + distance;
    if (province) provinces.add(province);
    if (country) countries.add(standardizeCountryName(country));
    const year = activity.start_date_local.slice(0, 4);
    years.add(year);
  });

  const yearsArray = [...years].sort().reverse();
  const thisYear = yearsArray[0] || '';

  return {
    activities,
    years: yearsArray,
    countries: [...countries],
    provinces: [...provinces],
    cities,
    activityPeriod,
    thisYear,
  };
}

const useActivities = () => {
  processedData ??= processActivities();
  return processedData;
};

export default useActivities;
