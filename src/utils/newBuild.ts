// After a nightly redeploy an open tab asks for files that no longer
// exist: the old build's chunks, or its travel JSON (travel/data.ts). A
// reload picks up the new build. Not when a reload a moment ago didn't
// help: the caller then shows its error page. Nor offline, where a reload
// would only bring up the browser's error page, e.g. when a download ahead
// of time fails on a phone that has just lost its signal. True when the
// page is reloading.
export const reloadForNewBuild = () => {
  if (!navigator.onLine) return false;
  const key = 'reloaded-for-chunk';
  try {
    if (Date.now() - Number(sessionStorage.getItem(key)) < 60_000) return false;
    sessionStorage.setItem(key, String(Date.now()));
  } catch {
    return false;
  }
  location.reload();
  return true;
};
