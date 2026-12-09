// Pages pre-built at deploy time (see vite.config.js) carry the data they were built
// from, so the app shows exactly that HTML again instead of reloading it.
// Only used for the page it was built for: after navigating away it's ignored.
export function prerenderedData(path) {
  if (typeof window === 'undefined') return undefined;
  const data = window.__PRERENDERED__;
  return data && data.path === path ? data.data : undefined;
}
