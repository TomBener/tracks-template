import type { MouseEvent } from 'react';

// A link from the summary page to an activity: the map page opens at its
// top, and the list goes straight to the activity's row (the map page does
// that for an activity in its address). Not for a click that opens the link
// in a new tab, which leaves this page as it is.
const openOnMap = (event: MouseEvent) => {
  if (
    event.button !== 0 ||
    event.metaKey ||
    event.ctrlKey ||
    event.shiftKey ||
    event.altKey
  ) {
    return;
  }
  window.scrollTo(0, 0);
};

export default openOnMap;
