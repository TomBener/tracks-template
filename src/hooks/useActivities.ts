import { placesOf } from '@/utils/stats';
import { typeForActivity } from '@/utils/utils';
import activities from 'virtual:activities';
// sets the newest year's routes on the activities before anything reads them
import '@/hooks/useRoutes';

// activities are static, so derive everything once for the whole app rather
// than once per component that calls the hook
let processedData: ReturnType<typeof processActivities> | null = null;

function processActivities() {
  const activityPeriod: Record<string, number> = {};
  const years: Set<string> = new Set();

  activities.forEach((activity) => {
    const periodName = typeForActivity(activity);
    if (periodName) {
      activityPeriod[periodName] = activityPeriod[periodName]
        ? activityPeriod[periodName] + 1
        : 1;
    }

    const year = activity.start_date_local.slice(0, 4);
    years.add(year);
  });

  const places = placesOf(activities);
  const yearsArray = [...years].sort().reverse();
  const thisYear = yearsArray[0] || '';

  return {
    activities,
    years: yearsArray,
    // where every year's activities went (足迹): together, and each list
    places,
    ...places,
    activityPeriod,
    thisYear,
  };
}

const useActivities = () => {
  processedData ??= processActivities();
  return processedData;
};

export default useActivities;
